import { todayIn } from "@/lib/time-zones";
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
import type { AttentionItem } from "@/server/domain/home";
import type { Team } from "@/server/domain/people";
import { PlanGraph, inPlan } from "@/server/domain/plan";
import type { AuthUser } from "@/server/domain/user";
import { weekStarts } from "@/server/domain/workload";
import type { AIDocument, CheckInRepository, CoordinationRepository, NewActionItem, NewLogEntry, PlanRepository } from "@/server/ports";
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
        private readonly plans: Pick<PlanRepository, "load" | "canApprove" | "canEdit">,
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
    ) {}

    private async people(projectId: string): Promise<Person[]> {
        const team = await this.teams.team(projectId);
        return (team?.members ?? []).map((m) => ({ userId: m.userId, name: m.name ?? m.email, role: m.role, active: m.active }));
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
        for (const [ownerId, titles] of to)
            await this.notifications.notify(sender(ctx), {
                type: "action_assigned",
                recipients: [ownerId],
                projectId,
                title: titles.length === 1 ? `${nameOf(ctx.user)} gave you an action: ${titles[0]}` : `${nameOf(ctx.user)} gave you ${titles.length} actions`,
                body: titles.length > 1 ? titles.join(", ") : null,
                link: "/my-work",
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
            const overdue = actions.filter((a) => a.status === "open" && a.dueDate && a.dueDate < today);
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
