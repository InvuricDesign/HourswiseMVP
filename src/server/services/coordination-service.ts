import { todayIn } from "@/lib/time-zones";
import {
    type ClientKind,
    HAND_KINDS,
    type Question,
    type SubjectType,
    questionsFromGaps,
    withBackups,
    workingDaysOverdue,
} from "@/server/domain/client-action";
import type { CompanyRecord } from "@/server/domain/company";
import {
    type ActionItem,
    type Attendee,
    type BoardCard,
    type BoardColumn,
    type Gap,
    type LogEntry,
    type SuggestedAction,
    type SuggestedDecision,
    arrangeBoard,
    boardOrder,
    checkEntry,
    checkExtraction,
    coordinationGaps,
    extractionSchema,
    matchesSearch,
    placementsForDrop,
} from "@/server/domain/coordination";
import { escalationPrompt } from "@/server/domain/governance";
import type { AttentionItem } from "@/server/domain/home";
import type { Team } from "@/server/domain/people";
import { PlanGraph, WorkCalendar, inPlan } from "@/server/domain/plan";
import type { AuthUser } from "@/server/domain/user";
import { weekStarts } from "@/server/domain/workload";
import type {
    AIDocument,
    CheckInRepository,
    CoordinationRepository,
    DocumentRepository,
    NewActionItem,
    NewLogEntry,
    PlanRepository,
    PortalRepository,
    RiskPatch,
} from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
import type { NotificationEvent, NotificationSender } from "@/server/services/notification-service";
import { PlanService } from "@/server/services/plan-service";

type Ctx = { user: AuthUser; company: CompanyRecord };
type Notifier = { notify(from: NotificationSender, event: NotificationEvent): Promise<unknown> };
type Person = { userId: string; name: string; role: "pm" | "member" | "client"; active: boolean };

const sender = ({ user, company }: Ctx): NotificationSender => ({ companyId: company.id, workspaceName: company.name, replyTo: user.email, actorId: user.id });
const nameOf = (u: AuthUser) => u.fullName ?? u.email;
const iso = /^\d{4}-\d{2}-\d{2}$/;
const addDaysIso = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const EXTRACT_SYSTEM = [
    "You read meeting notes for a project manager and pull out action items and decisions.",
    "An action item is something a person agreed to do. Give a short title in plain words, the owner's name exactly as written in the notes (or null),",
    'and a due date as YYYY-MM-DD when one is mentioned (work out weekdays like "by Friday" from the meeting date), else null.',
    "A decision is something agreed or settled. Give it in one short sentence.",
    "For every item, quote the exact line or phrase from the notes it came from. Never invent anything that isn't in the notes. No dashes.",
].join("\n");

export type ActionDraft = Omit<NewActionItem, "projectId" | "planItemId" | "riskId"> & Partial<Pick<NewActionItem, "planItemId" | "riskId">>;

export type MeetingInput = {
    title: string;
    occurredOn: string;
    attendees: Attendee[];
    notes: string | null;
    clientVisible: boolean;
    decisions: SuggestedDecision[];
    actions: SuggestedAction[];
};

export type LogView = {
    entries: (LogEntry & { authorName: string | null })[];
    canManage: boolean;
    canWork: boolean;
    people: { userId: string; name: string }[];
};
export type ActionView = {
    items: (ActionItem & { ownerLabel: string | null; overdue: boolean })[];
    canManage: boolean;
    canWork: boolean;
    people: Person[];
    me: string;
};
export type BoardView = { columns: Record<BoardColumn, BoardCard[]>; canReorder: boolean };

/**
 * Team coordination (Spec C M09.01, M09.02, M09.04, M09.05). The log, action items (AI extracts them from meeting
 * notes for the PM to check), the Priority Board, and rule based coordination gaps.
 */
export class CoordinationService {
    constructor(
        private readonly repo: CoordinationRepository,
        private readonly plans: Pick<PlanRepository, "load" | "canApprove" | "canEdit" | "latestBaseline">,
        private readonly planService: Pick<PlanService, "addItem">,
        private readonly teams: { team(projectId: string): Promise<Team | null> },
        private readonly checkIns: Pick<CheckInRepository, "questions" | "names">,
        private readonly load: {
            rows(
                company: CompanyRecord,
                people: { userId: string; name: string }[],
                weeks: string[],
            ): Promise<{ person: { userId: string }; cells: { percent: number | null }[] }[]>;
        },
        private readonly ai: Pick<AIService, "askJSON" | "status">,
        private readonly notifications: Notifier,
        private readonly history: Pick<ChangeHistoryService, "recordPatch" | "recordEvent">,
        /** Spec D M14: client users of the project (Client Executives aren't on the team) and backup approvers. */
        private readonly portal: Pick<PortalRepository, "people" | "backups"> | null = null,
        /** Resolving a blocker when its client action is confirmed (M10.01). */
        private readonly riskUpdates: { update(riskId: string, patch: RiskPatch): Promise<Result<null>> } | null = null,
        /** Marking requirement gaps as asked when their questions go to the client (M06.06). */
        private readonly gapUpdates: Pick<DocumentRepository, "updateGap" | "gaps"> | null = null,
        /** Governance per project (Spec D M13.01): escalation threshold and who to escalate to, and the client's holidays. */
        private readonly rules: {
            forProjects(
                company: CompanyRecord,
                projectIds: string[],
            ): Promise<
                Map<string, { threshold: number; holidays: string[]; escalateTo: { mode: "executives" | "chosen"; userIds: string[] }; onlyBlocking: boolean }>
            >;
        } | null = null,
    ) {}

    /** Working days for counting a client's overdue days: the workspace calendar plus the client's holidays (M03.03, M13.03). */
    private clientCalendar(company: CompanyRecord, holidays: string[] = []) {
        const { calendar, workingDays, holidays: own } = PlanService.calendarFor(company.settings);
        return holidays.length ? new WorkCalendar(workingDays, [...own, ...holidays]) : calendar;
    }

    private async people(projectId: string): Promise<Person[]> {
        const [team, clients] = await Promise.all([this.teams.team(projectId), this.portal ? this.portal.people(projectId) : Promise.resolve([])]);
        const members: Person[] = (team?.members ?? []).map((m) => ({ userId: m.userId, name: m.name ?? m.email, role: m.role, active: m.active }));
        const known = new Set(members.map((m) => m.userId));
        // Client Executives see every project of their organisation without being on its team.
        for (const c of clients) if (!known.has(c.userId)) members.push({ userId: c.userId, name: c.name, role: "client", active: true });
        return members;
    }

    /* ------------------------------ Client actions (Spec D M14) ------------------------------ */

    /** Open client actions per project (Clients list, M03.03 with Spec D). */
    async pendingClientActions(projectIds: string[]): Promise<Map<string, number>> {
        const out = new Map<string, number>();
        if (!projectIds.length) return out;
        for (const a of await this.repo.clientActions(projectIds))
            if (a.status === "open" || a.status === "waiting") out.set(a.projectId, (out.get(a.projectId) ?? 0) + 1);
        return out;
    }

    /** Client users who can see this project: team client users and the client's executives. */
    async clientUsers(projectId: string): Promise<{ userId: string; name: string; approver: boolean }[]> {
        const [people, portal] = await Promise.all([this.people(projectId), this.portal ? this.portal.people(projectId) : Promise.resolve([])]);
        const approvers = new Set(portal.filter((p) => p.approver).map((p) => p.userId));
        return people.filter((p) => p.role === "client" && p.active).map((p) => ({ userId: p.userId, name: p.name, approver: approvers.has(p.userId) }));
    }

    /**
     * Gives a client user something to do, upload or answer (Product Definition 3). Requests to acknowledge or
     * approve go through `requestResponse`, which knows what they are about.
     */
    async addClientAction(
        ctx: Ctx,
        projectId: string,
        input: {
            title: string;
            ownerId: string;
            kind: ClientKind;
            details: string | null;
            dueDate: string | null;
            questions?: Question[];
            riskId?: string | null;
            source?: NewActionItem["source"];
        },
    ): Promise<Result<{ id: string }>> {
        if (!HAND_KINDS.includes(input.kind)) return fail("invalid", "Pick what the client needs to do.");
        const people = await this.people(projectId);
        if (!people.some((p) => p.userId === input.ownerId && p.role === "client" && p.active))
            return fail("invalid", "Pick a client user who can see this project.");
        if (input.kind === "information" && !input.questions?.some((q) => q.text.trim())) return fail("invalid", "Add at least one question.");
        const saved = await this.addActions(ctx, projectId, [
            {
                title: input.title,
                ownerId: input.ownerId,
                ownerName: null,
                dueDate: input.dueDate,
                source: input.source ?? (input.riskId ? "risk" : "manual"),
                logEntryId: null,
                sourceQuote: null,
                riskId: input.riskId ?? null,
                kind: input.kind,
                details: input.details?.trim() || null,
                questions: (input.questions ?? []).filter((q) => q.text.trim()).slice(0, 40),
            },
        ]);
        if (!saved.ok) return saved as Result<never>;
        return ok({ id: saved.data.ids[0] });
    }

    /** "Create client action" on a blocker that waits on the client (M10.01): the blocker becomes client visible and follows it. */
    async clientActionFromBlocker(
        ctx: Ctx,
        projectId: string,
        riskId: string,
        input: { title: string; ownerId: string; kind: ClientKind; details: string | null; dueDate: string | null },
    ): Promise<Result<{ id: string }>> {
        const r = await this.addClientAction(ctx, projectId, { ...input, riskId, source: "risk" });
        if (!r.ok) return r;
        await this.riskUpdates?.update(riskId, { clientVisible: true, waitingOn: "client" });
        return r;
    }

    /** Send requirement gap questions to a client user as one client action (M06.06); the gaps are marked asked. */
    async sendQuestions(ctx: Ctx, projectId: string, input: { ownerId: string; dueDate: string | null; questions: { gapId: string; question: string }[] }) {
        const gaps = this.gapUpdates ? await this.gapUpdates.gaps(projectId) : [];
        const chosen = input.questions
            .map((q) => ({ id: q.gapId, question: q.question, text: gaps.find((g) => g.id === q.gapId)?.text ?? q.question }))
            .filter((q) => gaps.some((g) => g.id === q.id));
        if (!chosen.length) return fail("invalid", "Pick at least one question.");
        const r = await this.addClientAction(ctx, projectId, {
            title: `Answer ${chosen.length} question${chosen.length === 1 ? "" : "s"} about the scope`,
            ownerId: input.ownerId,
            kind: "information",
            details: "Your answers help us close gaps in the requirements before we plan the work.",
            dueDate: input.dueDate,
            questions: questionsFromGaps(chosen),
            source: "gaps",
        });
        if (!r.ok) return r;
        for (const q of chosen)
            await this.gapUpdates?.updateGap(q.id, {
                question: q.question.trim().slice(0, 1000),
                askedAt: new Date().toISOString(),
                askedHow: "client_action",
            });
        return r;
    }

    /**
     * Ask client users to acknowledge or approve an exact version of something (Product Definition 3, M14.05).
     * Each person gets their own request; an Approver who is away also sends it to their backup. The first answer
     * closes the others.
     */
    async requestResponse(
        ctx: Ctx,
        projectId: string,
        input: {
            kind: "acknowledge" | "approve";
            subjectType: SubjectType;
            subjectId: string;
            version: number;
            title: string;
            summary: string;
            recipients: string[];
            dueDate: string | null;
        },
    ): Promise<Result<{ sent: number }>> {
        const people = (await this.people(projectId)).filter((p) => p.role === "client" && p.active);
        if (!input.recipients.length || !input.recipients.every((r) => people.some((p) => p.userId === r)))
            return fail("invalid", "Pick client users on this project.");
        const today = todayIn(ctx.company.timezone ?? null);
        const away = input.kind === "approve" && this.portal ? await this.portal.backups(projectId, input.recipients, today) : [];
        const to = withBackups(input.recipients, away);
        const saved = await this.repo.addActions(
            ctx.company.id,
            ctx.user.id,
            to.map((ownerId) => ({
                projectId,
                title: input.title.trim().slice(0, 300),
                ownerId,
                ownerName: null,
                dueDate: input.dueDate,
                source: input.subjectType,
                logEntryId: null,
                planItemId: null,
                riskId: null,
                sourceQuote: null,
                kind: input.kind,
                subjectType: input.subjectType,
                subjectId: input.subjectId,
                subjectVersion: input.version,
                summary: input.summary.trim().slice(0, 5000),
            })),
        );
        if (!saved.ok) return saved as Result<never>;
        await this.notifications.notify(sender(ctx), {
            type: "client_request",
            recipients: to,
            projectId,
            title: `${input.kind === "approve" ? "Please approve" : "Please acknowledge"}: ${input.title}`,
            body: input.summary.slice(0, 1500),
            link: "/portal",
            actionLabel: input.kind === "approve" ? "Review and approve" : "Review",
            reason: "you are a client contact on this project",
            inApp: true,
            email: true,
        });
        return ok({ sent: to.length });
    }

    /** Send an approved plan version to the client (M14.05): only the PM, only the latest baseline, approve needs Approvers. */
    async sendBaseline(
        ctx: Ctx,
        projectId: string,
        input: { version: number; kind: "acknowledge" | "approve"; summary: string; recipients: string[]; dueDate: string | null },
    ): Promise<Result<{ sent: number }>> {
        if (!(await this.plans.canApprove(projectId))) return fail("not_pm", "Only the project's PM sends the plan to the client.");
        const latest = await this.plans.latestBaseline(projectId);
        if (!latest || latest.version !== input.version) return fail("stale", "A newer version of the plan exists. Send that one instead.");
        if (input.kind === "approve") {
            const approvers = this.portal ? (await this.portal.people(projectId)).filter((p) => p.approver).map((p) => p.userId) : [];
            if (!input.recipients.every((r) => approvers.includes(r)))
                return fail("not_approver", "Only client users with Approver can approve. Pick an approver, or send it to acknowledge.");
        }
        return this.requestResponse(ctx, projectId, {
            kind: input.kind,
            subjectType: "baseline",
            // Baselines are found by project and version; the project stands in as the subject.
            subjectId: projectId,
            version: latest.version,
            title: `Plan version ${latest.version}`,
            summary: input.summary,
            recipients: input.recipients,
            dueDate: input.dueDate,
        });
    }

    /** Confirm received (M14.04): completes the action and resolves the blocker it was holding up. */
    async confirmReceived(ctx: Ctx, actionId: string): Promise<Result<null>> {
        const a = await this.repo.action(actionId);
        if (!a) return fail("not_found", "We couldn't find that action.");
        if (!(await this.plans.canApprove(a.projectId))) return fail("not_pm", "Only the project's PM confirms what the client shared.");
        const r = await this.repo.confirm(actionId, ctx.user.id);
        if (!r.ok) return r;
        if (a.riskId)
            await this.riskUpdates
                ?.update(a.riskId, { status: "resolved", outcome: `The client provided it: ${a.title}`.slice(0, 2000) })
                .catch(() => undefined);
        await this.history.recordEvent({ companyId: ctx.company.id, projectId: a.projectId, changedBy: ctx.user.id }, "action_item", actionId, "confirmed", {
            title: a.title,
        });
        if (a.ownerId)
            await this.notifications.notify(sender(ctx), {
                type: "client_action_confirmed",
                recipients: [a.ownerId],
                projectId: a.projectId,
                title: `Received, thank you: ${a.title}`,
                link: "/portal",
                reason: "you shared this with the team",
                inApp: true,
                email: false,
            });
        return ok(null);
    }

    /** Requests I'm chasing (M04.04, PM version): client actions on projects I lead that wait on the client or on me. */
    async chasing(company: CompanyRecord, led: { id: string; name: string }[]) {
        const today = todayIn(company.timezone ?? null);
        const { calendar } = PlanService.calendarFor(company.settings);
        const names = new Map(led.map((p) => [p.id, p.name]));
        const items = await this.repo.clientActions(led.map((p) => p.id));
        const owners = new Map<string, string>();
        for (const p of led.slice(0, 30)) for (const person of await this.people(p.id)) owners.set(person.userId, person.name);
        return items
            .map((a) => ({
                ...a,
                projectName: names.get(a.projectId) ?? "",
                ownerLabel: a.ownerId ? (owners.get(a.ownerId) ?? "Client") : a.ownerName,
                daysOverdue: a.status === "open" ? workingDaysOverdue(a.dueDate, today, calendar) : 0,
            }))
            .sort(
                (a, b) =>
                    Number(b.status === "waiting") - Number(a.status === "waiting") ||
                    b.daysOverdue - a.daysOverdue ||
                    (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9"),
            );
    }

    /* ------------------------------ Decision and Meeting Log (M09.01) ------------------------------ */

    async log(
        projectId: string,
        filter: { q?: string | null; kind?: "meeting" | "decision" | null; personId?: string | null; from?: string | null; to?: string | null } = {},
    ): Promise<LogView> {
        const [entries, canManage, canWork, people] = await Promise.all([
            this.repo.entries(projectId),
            this.plans.canApprove(projectId),
            this.plans.canEdit(projectId),
            this.people(projectId),
        ]);
        const names = await this.checkIns.names(entries.map((e) => e.createdBy).filter((x): x is string => !!x));
        const shown = entries.filter(
            (e) =>
                (!filter.q || matchesSearch(e, filter.q)) &&
                (!filter.kind || e.kind === filter.kind) &&
                (!filter.personId ||
                    e.createdBy === filter.personId ||
                    e.decidedByUserId === filter.personId ||
                    e.attendees.some((a) => a.userId === filter.personId)) &&
                (!filter.from || e.occurredOn >= filter.from) &&
                (!filter.to || e.occurredOn <= filter.to),
        );
        return {
            entries: shown.map((e) => ({ ...e, authorName: e.createdBy ? (names.get(e.createdBy) ?? null) : null })),
            canManage,
            canWork: canWork || canManage || people.some((p) => p.active && p.role !== "client"),
            people: people.filter((p) => p.role !== "client").map(({ userId, name }) => ({ userId, name })),
        };
    }

    async addEntry(ctx: Ctx, projectId: string, input: Omit<NewLogEntry, "projectId" | "origin">): Promise<Result<{ id: string }>> {
        const problem = checkEntry(input);
        if (problem) return fail("invalid", problem);
        const saved = await this.repo.addEntry(ctx.company.id, ctx.user.id, { ...input, projectId, origin: "manual" });
        if (saved.ok)
            await this.history.recordEvent({ companyId: ctx.company.id, projectId, changedBy: ctx.user.id }, `log_${input.kind}`, saved.data.id, "created", {
                title: input.title,
            });
        return saved;
    }

    async updateEntry(ctx: Ctx, entryId: string, patch: Partial<NewLogEntry>): Promise<Result<null>> {
        const before = await this.repo.entry(entryId);
        if (!before) return fail("not_found", "We couldn't find that entry.");
        const merged = { ...before, ...patch };
        const problem = checkEntry(merged);
        if (problem) return fail("invalid", problem);
        const saved = await this.repo.updateEntry(entryId, patch);
        if (saved.ok)
            await this.history.recordPatch(
                { companyId: ctx.company.id, projectId: before.projectId, changedBy: ctx.user.id },
                `log_${before.kind}`,
                entryId,
                before as unknown as Record<string, unknown>,
                patch as Record<string, unknown>,
            );
        return saved;
    }

    async removeEntry(ctx: Ctx, entryId: string): Promise<Result<null>> {
        const before = await this.repo.entry(entryId);
        if (!before) return fail("not_found", "We couldn't find that entry.");
        const r = await this.repo.removeEntry(entryId);
        if (r.ok)
            await this.history.recordEvent(
                { companyId: ctx.company.id, projectId: before.projectId, changedBy: ctx.user.id },
                `log_${before.kind}`,
                entryId,
                "deleted",
                { title: before.title },
            );
        return r;
    }

    /** Apply now (Spec B M07.07.S2) also records a Decision (M09.01). */
    async recordAppliedChange(
        ctx: Ctx,
        projectId: string,
        d: {
            changes: string[];
            reason: string;
            agreedBy: string | null;
            agreedHow: string | null;
            agreedOn: string;
            version: number;
            /** Set when a change request was applied (M11.05): the entry names and links it. */
            changeRequest?: { id: string; code: string; title: string; agreed: string };
        },
    ) {
        const cr = d.changeRequest;
        await this.repo.addEntry(ctx.company.id, ctx.user.id, {
            projectId,
            kind: "decision",
            meetingId: null,
            title: (cr ? `${cr.code} applied: ${cr.title}` : `Plan changed: ${d.changes.join("; ")}`).slice(0, 200),
            occurredOn: d.agreedOn,
            attendees: [],
            notes: null,
            decidedBy: d.agreedBy,
            decidedByUserId: null,
            context: (cr
                ? `${cr.agreed}. ${d.changes.length ? `${d.changes.join("; ")}. ` : ""}Saved as baseline v${d.version}.`
                : `${d.reason}${d.agreedHow ? ` Agreed by ${d.agreedHow}.` : ""} Saved as baseline v${d.version}.`
            ).slice(0, 4000),
            sourceDocumentId: null,
            sourceLink: cr ? `/projects/${projectId}/changes/${cr.id}` : `/projects/${projectId}/plan/baselines`,
            clientVisible: false,
            origin: "apply_now",
            ...(cr ? { links: { planItemIds: [], riskIds: [], documentIds: [], changeRequestIds: [cr.id] } } : {}),
        });
    }

    /* ------------------------------ Meeting notes (M09.02) ------------------------------ */

    /** Extract actions (AI): suggestions for the PM to keep, edit or remove. Unavailable: the notes stay for manual entry. */
    async extract(
        ctx: Ctx,
        projectId: string,
        input: { notes: string | null; file: AIDocument | null; meetingDate: string },
    ): Promise<Result<{ actions: SuggestedAction[]; decisions: SuggestedDecision[]; dropped: number; notesText: string | null }>> {
        const notes = input.notes?.trim() || (input.file?.kind === "text" ? input.file.text : null);
        if (!notes && !input.file) return fail("invalid", "Paste the notes or upload a file first.");
        const people = (await this.people(projectId)).filter((p) => p.active);
        const res = await this.ai.askJSON(
            {
                companyId: ctx.company.id,
                userId: ctx.user.id,
                feature: "meeting_actions",
                inputRef: `${projectId}:${(notes ?? input.file?.name ?? "").length}:${input.meetingDate}`,
                projectId,
            },
            {
                system: EXTRACT_SYSTEM,
                prompt: [
                    `Meeting date: ${input.meetingDate} (${new Date(`${input.meetingDate}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })}).`,
                    `People on the project: ${people.map((p) => p.name).join(", ") || "none listed"}.`,
                    notes ? `Notes:\n${notes.slice(0, 60000)}` : "The notes are in the attached file.",
                ].join("\n"),
                documents: notes ? undefined : [input.file!],
                schema: extractionSchema,
                maxTokens: 2500,
            },
        );
        if (!res.ok) return fail(res.reason, res.message);
        // Quotes are checked against the notes' text; a PDF has none here, so its items are kept for the PM to check.
        const checked = notes
            ? checkExtraction(res.data, notes, people)
            : checkExtraction(
                  res.data,
                  res.data.actions
                      .map((a) => a.quote)
                      .concat(res.data.decisions.map((d) => d.quote))
                      .join("\n"),
                  people,
              );
        return ok({ ...checked, notesText: notes });
    }

    /** Saves the meeting with the decisions and actions the PM kept. Owners are told. */
    async saveMeeting(ctx: Ctx, projectId: string, m: MeetingInput): Promise<Result<{ id: string; actions: number; decisions: number }>> {
        const problem = checkEntry({ kind: "meeting", title: m.title, occurredOn: m.occurredOn, notes: m.notes });
        if (problem) return fail("invalid", problem);
        if (m.actions.some((a) => !a.title.trim())) return fail("invalid", "Give every action a title, or remove it.");
        if (m.decisions.some((d) => !d.text.trim())) return fail("invalid", "Write every decision, or remove it.");
        const meeting = await this.repo.addEntry(ctx.company.id, ctx.user.id, {
            projectId,
            kind: "meeting",
            meetingId: null,
            title: m.title,
            occurredOn: m.occurredOn,
            attendees: m.attendees.slice(0, 100),
            notes: m.notes,
            decidedBy: null,
            decidedByUserId: null,
            context: null,
            sourceDocumentId: null,
            sourceLink: null,
            clientVisible: m.clientVisible,
            origin: m.decisions.length || m.actions.length ? "meeting_notes" : "manual",
        });
        if (!meeting.ok) return meeting;
        for (const d of m.decisions) {
            const r = await this.repo.addEntry(ctx.company.id, ctx.user.id, {
                projectId,
                kind: "decision",
                meetingId: meeting.data.id,
                title: d.text.trim().slice(0, 200),
                occurredOn: m.occurredOn,
                attendees: [],
                notes: null,
                decidedBy: m.title,
                decidedByUserId: null,
                context: d.quote ? `From the notes: "${d.quote.slice(0, 900)}"` : null,
                sourceDocumentId: null,
                sourceLink: null,
                clientVisible: m.clientVisible,
                origin: "meeting_notes",
            });
            if (!r.ok) return fail(r.error.code, `The meeting is saved, but a decision wasn't: ${r.error.message}`);
        }
        const saved = await this.addActions(
            ctx,
            projectId,
            m.actions.map((a) => ({
                title: a.title,
                ownerId: a.ownerId,
                ownerName: a.ownerId ? null : a.ownerName,
                dueDate: a.dueDate,
                source: "meeting" as const,
                logEntryId: meeting.data.id,
                sourceQuote: a.quote || null,
            })),
        );
        if (!saved.ok) return fail(saved.error.code, `The meeting is saved, but the actions aren't: ${saved.error.message}`);
        await this.history.recordEvent({ companyId: ctx.company.id, projectId, changedBy: ctx.user.id }, "log_meeting", meeting.data.id, "created", {
            title: m.title,
            actions: m.actions.length,
            decisions: m.decisions.length,
        });
        return ok({ id: meeting.data.id, actions: m.actions.length, decisions: m.decisions.length });
    }

    /* ------------------------------ Action items (M09.02) ------------------------------ */

    async actions(company: CompanyRecord, projectId: string, me: string): Promise<ActionView> {
        const [items, canManage, canEdit, people] = await Promise.all([
            this.repo.actions(projectId),
            this.plans.canApprove(projectId),
            this.plans.canEdit(projectId),
            this.people(projectId),
        ]);
        const today = todayIn(company.timezone ?? null);
        const names = new Map(people.map((p) => [p.userId, p.name]));
        return {
            items: items.map((a) => ({
                ...a,
                ownerLabel: a.ownerId ? (names.get(a.ownerId) ?? "Someone") : a.ownerName,
                overdue: a.status === "open" && !!a.dueDate && a.dueDate < today,
            })),
            canManage,
            canWork: canEdit || canManage || people.some((p) => p.userId === me && p.active && p.role !== "client"),
            people: people.filter((p) => p.active),
            me,
        };
    }

    async addActions(ctx: Ctx, projectId: string, items: ActionDraft[]): Promise<Result<{ ids: string[] }>> {
        for (const a of items) {
            if (!a.title?.trim()) return fail("invalid", "Give the action a title.");
            if (a.dueDate && !iso.test(a.dueDate)) return fail("invalid", "Pick a real due date.");
        }
        const saved = await this.repo.addActions(
            ctx.company.id,
            ctx.user.id,
            items.map((a) => ({
                projectId,
                planItemId: null,
                riskId: null,
                ...a,
                title: a.title.trim().slice(0, 300),
                ownerName: a.ownerId ? null : a.ownerName?.trim() || null,
            })),
        );
        if (!saved.ok) return saved;
        const to = new Map<string, string[]>();
        items.forEach((a) => a.ownerId && a.ownerId !== ctx.user.id && (to.get(a.ownerId) ?? to.set(a.ownerId, []).get(a.ownerId)!).push(a.title.trim()));
        // Client users find theirs in the portal (Spec D M14.03).
        const clients = to.size ? new Set((await this.people(projectId)).filter((p) => p.role === "client").map((p) => p.userId)) : new Set<string>();
        for (const [ownerId, titles] of to)
            await this.notifications.notify(sender(ctx), {
                type: "action_assigned",
                recipients: [ownerId],
                projectId,
                title: titles.length === 1 ? `${nameOf(ctx.user)} gave you an action: ${titles[0]}` : `${nameOf(ctx.user)} gave you ${titles.length} actions`,
                body: titles.length > 1 ? titles.join(", ") : null,
                link: clients.has(ownerId) ? "/portal" : "/my-work",
                reason: "you own this action",
                inApp: true,
                email: true,
            });
        return saved;
    }

    async updateAction(
        ctx: Ctx,
        actionId: string,
        patch: Partial<Pick<NewActionItem, "title" | "ownerId" | "ownerName" | "dueDate" | "status">>,
    ): Promise<Result<null>> {
        const before = await this.repo.action(actionId);
        if (!before) return fail("not_found", "We couldn't find that action.");
        if (patch.title !== undefined && !patch.title.trim()) return fail("invalid", "Give the action a title.");
        if (patch.dueDate && !iso.test(patch.dueDate)) return fail("invalid", "Pick a real due date.");
        const clean = { ...patch, ...(patch.ownerId ? { ownerName: null } : {}) };
        const saved = await this.repo.updateAction(actionId, clean);
        if (!saved.ok) return saved;
        await this.history.recordPatch(
            { companyId: ctx.company.id, projectId: before.projectId, changedBy: ctx.user.id },
            "action_item",
            actionId,
            before as unknown as Record<string, unknown>,
            clean as Record<string, unknown>,
        );
        if (patch.ownerId && patch.ownerId !== before.ownerId && patch.ownerId !== ctx.user.id)
            await this.notifications.notify(sender(ctx), {
                type: "action_assigned",
                recipients: [patch.ownerId],
                projectId: before.projectId,
                title: `${nameOf(ctx.user)} gave you an action: ${patch.title ?? before.title}`,
                link: "/my-work",
                reason: "you own this action",
                inApp: true,
                email: true,
            });
        if (patch.status === "done" && before.status !== "done" && before.createdBy && before.createdBy !== ctx.user.id)
            await this.notifications.notify(sender(ctx), {
                type: "action_done",
                recipients: [before.createdBy],
                projectId: before.projectId,
                title: `${nameOf(ctx.user)} finished: ${before.title}`,
                link: `/projects/${before.projectId}/team/actions`,
                reason: "you created this action",
                inApp: true,
                email: false,
            });
        return ok(null);
    }

    async removeAction(ctx: Ctx, actionId: string): Promise<Result<null>> {
        const before = await this.repo.action(actionId);
        if (!before) return fail("not_found", "We couldn't find that action.");
        const r = await this.repo.removeAction(actionId);
        if (r.ok)
            await this.history.recordEvent(
                { companyId: ctx.company.id, projectId: before.projectId, changedBy: ctx.user.id },
                "action_item",
                actionId,
                "deleted",
                { title: before.title },
            );
        return r;
    }

    /** Add to plan (M09.02): the action becomes a task in the phase chosen, and is marked done with a link to it. */
    async actionToTask(ctx: Ctx, actionId: string, phaseId: string): Promise<Result<{ taskId: string }>> {
        const a = await this.repo.action(actionId);
        if (!a) return fail("not_found", "We couldn't find that action.");
        if (a.planItemId) return fail("invalid", "This action is already in the plan.");
        const people = await this.people(a.projectId);
        const internalOwner = a.ownerId && people.some((p) => p.userId === a.ownerId && p.role !== "client") ? a.ownerId : null;
        const added = await this.planService.addItem(ctx, a.projectId, {
            type: "task",
            parentId: phaseId,
            title: a.title.slice(0, 200),
            description: a.sourceQuote ? `From an action item: "${a.sourceQuote}"` : null,
            ownerId: internalOwner,
            startDate: null,
            endDate: a.dueDate,
            status: "not_started",
            priority: "normal",
            effortHours: null,
            checklist: [],
            requirementIds: [],
        } as never);
        if (!added.ok) return added;
        if (!added.data.saved || !added.data.id) return fail("needs_decision", "Adding this changes the agreed plan. Add it from the plan instead.");
        await this.repo.updateAction(actionId, { planItemId: added.data.id, status: "done" });
        return ok({ taskId: added.data.id });
    }

    /* ------------------------------ Priority Board (M09.04) ------------------------------ */

    async board(company: CompanyRecord, projectId: string): Promise<BoardView> {
        const [raw, actions, placements, canReorder, people] = await Promise.all([
            this.plans.load(projectId),
            this.repo.actions(projectId),
            this.repo.placements([projectId]),
            this.plans.canApprove(projectId),
            this.people(projectId),
        ]);
        return { columns: this.arrange(company, projectId, raw, actions, placements.get(projectId) ?? [], people), canReorder };
    }

    private arrange(
        company: CompanyRecord,
        projectId: string,
        raw: Awaited<ReturnType<PlanRepository["load"]>>,
        actions: ActionItem[],
        placements: import("@/server/domain/coordination").Placement[],
        people: Person[],
    ) {
        const plan = inPlan(raw);
        const { calendar } = PlanService.calendarFor(company.settings);
        const critical = new PlanGraph(plan.items, plan.dependencies, calendar).analyse().critical;
        return arrangeBoard({
            tasks: plan.items,
            dependencies: plan.dependencies,
            critical,
            actions,
            placements,
            names: new Map(people.map((p) => [p.userId, p.name])),
            projectId,
            today: todayIn(company.timezone ?? null),
            cal: calendar,
        });
    }

    /** Only the PM reorders (Ankit, 7 Dec 2026). A dragged card stays where the PM put it. */
    async move(ctx: Ctx, projectId: string, card: { kind: "task" | "action"; id: string }, column: BoardColumn, index: number): Promise<Result<null>> {
        if (!(await this.plans.canApprove(projectId))) return fail("not_allowed", "Only the project's PM reorders the board.");
        const view = await this.board(ctx.company, projectId);
        const all = [...view.columns.now, ...view.columns.next, ...view.columns.later];
        if (!all.some((c) => c.kind === card.kind && c.id === card.id)) return fail("not_found", "That card isn't on the board any more. Refresh.");
        return this.repo.place(projectId, ctx.company.id, ctx.user.id, placementsForDrop(view.columns[column], card, column, index));
    }

    /** The PM's order across a person's projects, for My work (Ankit, 8 Dec 2026: the PM's order wins over overdue first). */
    async orderFor(company: CompanyRecord, projectIds: string[]): Promise<Map<string, number>> {
        const ids = [...new Set(projectIds)];
        if (!ids.length) return new Map();
        const [placements, ...data] = await Promise.all([
            this.repo.placements(ids),
            ...ids.map((id) => Promise.all([this.plans.load(id), this.repo.actions(id)])),
        ]);
        const order = new Map<string, number>();
        ids.forEach((id, n) => {
            const [raw, actions] = data[n];
            const board = this.arrange(company, id, raw, actions, placements.get(id) ?? [], []);
            for (const [k, v] of boardOrder(board)) order.set(k, v);
        });
        return order;
    }

    async myActions(company: CompanyRecord, userId: string) {
        return this.repo.actionsOwnedBy(company.id, userId);
    }

    /* ------------------------------ Coordination gaps (M09.05) ------------------------------ */

    async gaps(company: CompanyRecord, projectId: string, opts: { includeDismissed?: boolean } = {}): Promise<{ gaps: Gap[]; canManage: boolean }> {
        const today = todayIn(company.timezone ?? null);
        const [raw, actions, entries, people, questions, dismissed, canManage] = await Promise.all([
            this.plans.load(projectId),
            this.repo.actions(projectId),
            this.repo.entries(projectId),
            this.people(projectId),
            this.checkIns.questions([projectId], new Date(Date.now() - 30 * 86_400_000).toISOString()),
            this.repo.dismissed(projectId),
            this.plans.canApprove(projectId),
        ]);
        const plan = inPlan(raw);
        const { calendar } = PlanService.calendarFor(company.settings);
        const doneIds = [...new Set(plan.dependencies.map((d) => d.predecessorId))].filter((id) => plan.items.find((i) => i.id === id)?.status === "done");
        const owners = [...new Set(plan.items.map((i) => i.ownerId).filter((x): x is string => !!x))];
        const [doneAt, rows] = await Promise.all([
            this.repo.doneAt(doneIds),
            this.load
                .rows(
                    company,
                    owners.map((userId) => ({ userId, name: people.find((p) => p.userId === userId)?.name ?? "" })),
                    weekStarts(today, 1),
                )
                .catch(() => []),
        ]);
        const actionsByEntry = new Map<string, number>();
        for (const a of actions) if (a.logEntryId && a.status !== "cancelled") actionsByEntry.set(a.logEntryId, (actionsByEntry.get(a.logEntryId) ?? 0) + 1);
        const all = coordinationGaps({
            today,
            cal: calendar,
            items: plan.items,
            dependencies: plan.dependencies,
            doneAt,
            actions,
            members: people,
            questions: questions.map((q) => ({ checkInId: q.checkInId, userId: q.userId, askPm: q.askPm, askPmAt: q.askPmAt, replied: !!q.repliedAt })),
            decisions: entries.filter((e) => e.kind === "decision"),
            actionsByEntry,
            loadThisWeek: new Map(rows.map((r) => [r.person.userId, r.cells[0]?.percent ?? null])),
        });
        return { gaps: opts.includeDismissed ? all : all.filter((g) => !dismissed.has(g.key)), canManage };
    }

    dismiss(ctx: Ctx, projectId: string, key: string) {
        return this.repo.dismiss(projectId, ctx.company.id, key, ctx.user.id);
    }

    /** Reply to a question asked in a check-in; the person is told (M08.03, M09.05). */
    async reply(ctx: Ctx, checkInId: string, projectId: string, text: string): Promise<Result<null>> {
        const r = await this.repo.reply(checkInId, projectId, text);
        if (!r.ok) return r;
        await this.notifications.notify(sender(ctx), {
            type: "check_in_reply",
            recipients: [r.data.userId],
            projectId,
            title: `${nameOf(ctx.user)} answered your question`,
            body: `You asked: "${r.data.question.slice(0, 200)}" ${text.trim().slice(0, 600)}`,
            link: "/check-in",
            reason: "you asked your PM in a check-in",
            inApp: true,
            email: true,
        });
        return ok(null);
    }

    /**
     * Needs your attention for a PM (M09.02, M09.05): overdue action items, and the gaps not already shown by other
     * items (owners gone, stalled handoffs, decisions without action). No owner, overloads and questions come from Parts 2 and 3.
     */
    async attentionFor(company: CompanyRecord, led: { id: string; name: string }[]): Promise<AttentionItem[]> {
        const out: AttentionItem[] = [];
        const today = todayIn(company.timezone ?? null);
        type Rule = { threshold: number; holidays: string[]; escalateTo: { mode: "executives" | "chosen"; userIds: string[] }; onlyBlocking: boolean };
        const rules: Map<string, Rule> = this.rules
            ? await this.rules
                  .forProjects(
                      company,
                      led.slice(0, 20).map((p) => p.id),
                  )
                  .catch(() => new Map<string, Rule>())
            : new Map<string, Rule>();
        for (const p of led.slice(0, 20)) {
            const [{ gaps }, actions] = await Promise.all([this.gaps(company, p.id), this.repo.actions(p.id)]);
            for (const g of gaps.filter((x) => x.kind === "owner_gone" || x.kind === "stalled_handoff" || x.kind === "decision_without_action"))
                out.push({
                    key: `gap:${g.key}`,
                    type: "coordination_gap",
                    title: g.text,
                    detail: g.detail,
                    projectId: p.id,
                    projectName: p.name,
                    since: g.since,
                    action: { label: "See gaps", href: `/projects/${p.id}/team/gaps` },
                    level: 1,
                });
            // Spec D M14: what the client shared, waiting for the PM to confirm receipt (M14.04 AC).
            for (const a of actions.filter((x) => x.forClient && x.status === "waiting"))
                out.push({
                    key: `client_waiting:${a.id}`,
                    type: "client_waiting",
                    title: `Confirm you received: ${a.title}`,
                    detail:
                        a.sharedLink ??
                        (a.documentIds?.length ? `${a.documentIds.length} file${a.documentIds.length > 1 ? "s" : ""} uploaded` : (a.clientNote ?? null)),
                    projectId: p.id,
                    projectName: p.name,
                    since: a.submittedAt ?? a.createdAt,
                    action: { label: "Confirm received", href: `/projects/${p.id}/team/actions?action=${a.id}` },
                    level: 1,
                });
            // Overdue client actions (M04.03 type 4). At the threshold the PM is prompted to escalate (M13.03, type 1).
            const rule = rules.get(p.id) ?? { threshold: 3, holidays: [], escalateTo: { mode: "executives" as const, userIds: [] }, onlyBlocking: true };
            const cal = this.clientCalendar(company, rule.holidays);
            const clientOverdue = actions.filter(
                (a) => a.forClient && a.status === "open" && a.dueDate && a.dueDate < today && !(a.kind === "acknowledge" || a.kind === "approve"),
            );
            const people = clientOverdue.length ? await this.people(p.id) : [];
            const execs = clientOverdue.length && this.portal ? (await this.portal.people(p.id)).filter((x) => x.role === "executive") : [];
            const names = new Map(people.map((x) => [x.userId, x.name]));
            for (const a of clientOverdue) {
                // Only items holding up work prompt an escalation, unless the project says every overdue item does (Ankit, 8 Dec 2026).
                const prompt =
                    (!rule.onlyBlocking || !!a.riskId) &&
                    escalationPrompt(
                        { id: a.id, dueDate: a.dueDate, status: a.status, escalatedAt: a.escalatedAt ?? null, round: a.escalationRound ?? 0 },
                        today,
                        cal,
                        rule.threshold,
                    );
                if (prompt) {
                    const to =
                        rule.escalateTo.mode === "chosen" ? rule.escalateTo.userIds.map((id) => names.get(id)).filter(Boolean) : execs.map((x) => x.name);
                    const owner = a.ownerId ? (names.get(a.ownerId) ?? "The client") : (a.ownerName ?? "The client");
                    const blocks = a.riskId ? ` and blocking work` : "";
                    out.push({
                        key: prompt.key,
                        type: "escalation",
                        title: `"${a.title}" (${owner}) is ${prompt.daysOverdue} working day${prompt.daysOverdue === 1 ? "" : "s"} overdue${blocks}. ${prompt.round > 1 ? "Escalate again" : "Escalate"}${to.length ? ` to ${to.join(" and ")}` : ""}?`,
                        detail: prompt.round > 1 ? "Escalated before, still overdue." : null,
                        projectId: p.id,
                        projectName: p.name,
                        since: a.dueDate!,
                        action: { label: "Escalate", href: `/projects/${p.id}/team/actions?action=${a.id}&escalate=1` },
                        level: prompt.round + 1,
                    });
                    continue;
                }
                out.push({
                    key: `client_overdue:${a.id}`,
                    type: "client_action_overdue",
                    title: `Waiting on the client: ${a.title}`,
                    detail: `Due ${a.dueDate}`,
                    projectId: p.id,
                    projectName: p.name,
                    since: a.dueDate!,
                    action: { label: "Open", href: `/projects/${p.id}/team/actions?action=${a.id}` },
                    level: 1,
                });
            }
            // A request the client rejected (M04.03 type 3).
            for (const a of actions.filter((x) => x.response === "rejected" && x.respondedAt && x.respondedAt.slice(0, 10) >= addDaysIso(today, -14)))
                out.push({
                    key: `request_rejected:${a.id}`,
                    type: "request_rejected",
                    title: `Rejected by the client: ${a.title}`,
                    detail: a.responseReason ?? null,
                    projectId: p.id,
                    projectName: p.name,
                    since: a.respondedAt!,
                    action: {
                        label: "Open",
                        href:
                            a.subjectType === "change_request" && a.subjectId ? `/projects/${p.id}/changes/${a.subjectId}` : `/projects/${p.id}/plan/baselines`,
                    },
                    level: 1,
                });
            const overdue = actions.filter((a) => !a.forClient && a.status === "open" && a.dueDate && a.dueDate < today);
            if (overdue.length)
                out.push({
                    key: `actions_overdue:${p.id}`,
                    type: "action_overdue",
                    title: `${overdue.length} action item${overdue.length > 1 ? "s are" : " is"} overdue`,
                    detail:
                        overdue
                            .slice(0, 3)
                            .map((a) => a.title)
                            .join(", ") + (overdue.length > 3 ? ` and ${overdue.length - 3} more` : ""),
                    projectId: p.id,
                    projectName: p.name,
                    since: overdue.map((a) => a.dueDate!).sort()[0],
                    action: { label: "See actions", href: `/projects/${p.id}/team/actions` },
                    level: overdue.length,
                });
        }
        return out;
    }
}
