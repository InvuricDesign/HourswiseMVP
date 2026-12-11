import { z } from "zod";
import { todayIn } from "@/lib/time-zones";
import { crCode } from "@/server/domain/change";
import { localClock } from "@/server/domain/check-in";
import { CLIENT_LEVEL_LABELS, type ClientLevel, clientLevel, workingDaysOverdue } from "@/server/domain/client-action";
import { type CompanyRecord, DIGEST_AUDIENCES, type DigestAudience, WorkspaceConfig } from "@/server/domain/company";
import { WEEKDAYS } from "@/server/domain/company";
import {
    type Digest,
    type DigestProject,
    type GovernanceOverride,
    type MeetingSlot,
    type ProjectGovernance,
    type SlotAttendee,
    calendarInvite,
    clientDigest,
    communicationWindow,
    escalationMessage,
    executiveDigest,
    governanceChanges,
    governanceOverrideSchema,
    leadershipDigest,
    meetingSlots,
    resolveGovernance,
    teamDigest,
} from "@/server/domain/governance";
import { plainText } from "@/server/domain/grounding";
import type { HealthView } from "@/server/domain/health";
import type { Team } from "@/server/domain/people";
import { WorkCalendar, inPlan } from "@/server/domain/plan";
import type { AuthUser } from "@/server/domain/user";
import type {
    CoordinationRepository,
    EmailSender,
    GovernanceRepository,
    PlanRepository,
    PortalRepository,
    ProjectMessage,
    RiskRepository,
    Stakeholder,
} from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
import { renderDigest, renderEmailSection, wrapEmail } from "@/server/services/email-template";
import type { NotificationEvent, NotificationSender } from "@/server/services/notification-service";
import { PlanService } from "@/server/services/plan-service";

type Ctx = { user: AuthUser; company: CompanyRecord };
type Notifier = { notify(from: NotificationSender, event: NotificationEvent): Promise<unknown> };
const sender = ({ user, company }: Ctx): NotificationSender => ({ companyId: company.id, workspaceName: company.name, replyTo: user.email, actorId: user.id });
const nameOf = (u: AuthUser) => u.fullName ?? u.email;
const PM_ONLY = "Only the project's PM can do this.";
const NOT_FOUND = "We couldn't find that project.";
const WEEK_MS = 7 * 86_400_000;

/* ======================================= Digest facts ======================================= */

export type FactsDeps = {
    plans: Pick<PlanRepository, "loadMany">;
    health: {
        forProjects(
            projects: { id: string; startDate: string | null; endDate: string | null; healthSettings?: unknown }[],
            company: { settings: unknown; timezone?: string | null },
        ): Promise<Map<string, HealthView>>;
    };
    risks: Pick<RiskRepository, "openBlockers">;
    actions: Pick<CoordinationRepository, "clientActions">;
    repo: Pick<GovernanceRepository, "changeFacts" | "escalations" | "clientStatuses" | "daySummaries" | "names" | "clientHolidays">;
};

/**
 * Everything digests say about each project (M13.02), loaded in bulk once. Used by the digest job (privileged) and by
 * Preview digest (the PM's own access), so the preview shows exactly what would be sent.
 */
export async function loadDigestFacts(
    deps: FactsDeps,
    company: { settings: unknown; timezone: string | null },
    projects: {
        id: string;
        name: string;
        kind: "client" | "internal";
        clientOrgId: string | null;
        startDate: string | null;
        endDate: string | null;
        healthSettings?: unknown;
        statusHidden: boolean;
        escalation?: { days: number; onlyBlocking: boolean };
    }[],
    now: number,
): Promise<DigestProject[]> {
    if (!projects.length) return [];
    const ids = projects.map((p) => p.id);
    const today = todayIn(company.timezone, now);
    const since = new Date(now - WEEK_MS).toISOString();
    const yesterday = new Date(now - 86_400_000).toISOString().slice(0, 10);
    const [plans, health, blockers, actions, changes, escalations, statuses, summaries, holidays] = await Promise.all([
        deps.plans.loadMany(ids),
        deps.health.forProjects(projects, company),
        deps.risks.openBlockers(ids),
        deps.actions.clientActions(ids),
        deps.repo.changeFacts(ids, since),
        deps.repo.escalations(ids, since),
        deps.repo.clientStatuses(ids),
        deps.repo.daySummaries(ids, yesterday),
        deps.repo.clientHolidays(ids),
    ]);
    const names = await deps.repo.names([...actions.map((a) => a.ownerId ?? ""), ...escalations.flatMap((e) => e.recipients)]);
    const { workingDays, holidays: own } = PlanService.calendarFor(company.settings);
    return projects.map((p) => {
        const plan = inPlan(plans.get(p.id) ?? { items: [], dependencies: [] });
        const h = health.get(p.id);
        const snap = statuses.get(p.id);
        const cal = new WorkCalendar(workingDays, [...own, ...(holidays.get(p.id) ?? [])]);
        const label = p.statusHidden
            ? null
            : snap
              ? CLIENT_LEVEL_LABELS[(snap.level as ClientLevel) in CLIENT_LEVEL_LABELS ? (snap.level as ClientLevel) : "planning"]
              : CLIENT_LEVEL_LABELS[clientLevel(h?.level ?? "no_data", h?.progress.planned != null)];
        return {
            id: p.id,
            name: p.name,
            kind: p.kind,
            clientOrgId: p.clientOrgId,
            health: { level: h?.level ?? "no_data", reasons: (h?.reasons ?? []).map((r) => r.text) },
            client: p.statusHidden
                ? null
                : { label, planned: snap?.planned ?? h?.progress.planned ?? null, actual: snap?.actual ?? h?.progress.actual ?? null },
            milestones: plan.items
                .filter((i) => i.type === "milestone" && i.startDate && i.status !== "done" && i.status !== "cancelled")
                .sort((a, b) => a.startDate!.localeCompare(b.startDate!))
                .map((i) => ({ id: i.id, title: i.title, date: i.startDate! })),
            tasks: plan.items.map((i) => ({ id: i.id, title: i.title, ownerId: i.ownerId, endDate: i.endDate, status: i.status, type: i.type })),
            blockers: (blockers.get(p.id) ?? []).map((b) => ({ id: b.id, title: b.title, linkedItemIds: b.linkedItemIds, red: false })),
            clientActions: actions
                .filter((a) => a.projectId === p.id && (a.status === "open" || a.status === "waiting"))
                .map((a) => ({
                    id: a.id,
                    title: a.title,
                    ownerId: a.ownerId,
                    ownerName: a.ownerId ? (names.get(a.ownerId)?.name ?? null) : a.ownerName,
                    dueDate: a.dueDate,
                    status: a.status,
                    daysOverdue: a.status === "open" ? workingDaysOverdue(a.dueDate, today, cal) : 0,
                    blocking: !!a.riskId,
                })),
            escalation: p.escalation ?? { days: 3, onlyBlocking: true },
            changes: changes
                .filter((c) => c.projectId === p.id)
                .map((c) => ({
                    id: c.id,
                    code: crCode(c.number),
                    title: c.title,
                    status: c.status,
                    clientVisible: c.clientVisible,
                    at: c.at,
                    itemIds: c.itemIds,
                })),
            escalations: escalations
                .filter((e) => e.projectId === p.id)
                .map((e) => ({
                    title: e.message.split("\n").find((l) => l && !l.startsWith("Hi")) ?? "Escalation",
                    at: e.sentAt,
                    to: e.recipients.map((r) => names.get(r)?.name ?? "someone").join(" and "),
                })),
            daySummary: summaries.get(p.id) ?? null,
        };
    });
}

/* ======================================= Views ======================================= */

export type Person = { userId: string; name: string; email: string | null; side: "team" | "client"; role: string; executive: boolean; approver: boolean };

export type GovernanceView = {
    governance: ProjectGovernance;
    /** The workspace defaults, so the screen can mark overrides and offer the default (M02.04). */
    defaults: {
        digests: ProjectGovernance["digests"];
        escalationDays: number;
        escalateOnlyBlocking: boolean;
        reminders: ProjectGovernance["reminders"];
        planChanges: ProjectGovernance["planChanges"];
    };
    planChangesOverride: ProjectGovernance["planChanges"] | null;
    canManage: boolean;
    kind: "client" | "internal";
    clientExecutives: { userId: string; name: string }[];
    clientUsers: { userId: string; name: string }[];
    /** Who Preview digest can show, per audience. */
    previewAs: { audience: DigestAudience; userId: string; name: string }[];
};

export type StakeholdersView = {
    canManage: boolean;
    people: (Person & { note: string | null })[];
    contacts: Stakeholder[];
};

export type EscalationDraft = {
    kind: "client" | "internal";
    title: string;
    ownerName: string;
    daysOverdue: number;
    round: number;
    choices: { userId: string; name: string }[];
    preselected: string[];
    message: string;
    blocks: string | null;
};

export const PURPOSES = ["status_update", "request", "reminder", "delay_notice", "other"] as const;
export const PURPOSE_LABELS: Record<(typeof PURPOSES)[number], string> = {
    status_update: "Status update",
    request: "Request",
    reminder: "Reminder",
    delay_notice: "Delay notice",
    other: "Other",
};

const recipientSchema = z.object({
    userId: z.string().uuid().nullable(),
    stakeholderId: z.string().uuid().nullable(),
    name: z.string().max(160),
    email: z.string().email().nullable(),
});
const messageSchema = z.object({
    purpose: z.enum(PURPOSES),
    subject: z.string().trim().min(1, "Add a subject.").max(200),
    body: z.string().trim().min(1, "Write the message.").max(20000),
    recipients: z.array(recipientSchema).max(50),
    channel: z.enum(["email", "outside"]),
    occurredOn: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .nullable()
        .default(null),
    aiDrafted: z.boolean().default(false),
});
const stakeholderSchema = z.object({
    name: z.string().trim().min(1, "Add a name.").max(160),
    email: z.string().trim().email("Use a real email address.").max(254).nullable(),
    organisation: z.string().trim().max(160).nullable(),
    role: z.string().trim().max(120).nullable(),
    note: z.string().trim().max(500).nullable(),
    timezone: z.string().trim().max(64).nullable(),
});

const DRAFT_SYSTEM =
    "You draft short project emails for a project manager. Use only the facts given; never invent dates, numbers or names. Plain words, no dashes, no headings, no Markdown. Return only the email body.";

/**
 * Governance and communication (Spec D M13): project governance rules, digests' preview, escalation, stakeholders,
 * drafted and logged messages, meeting slots and invites, and the Communication Window.
 */
export class GovernanceService {
    constructor(
        private readonly repo: GovernanceRepository,
        private readonly facts: FactsDeps,
        private readonly projects: {
            findById(id: string): Promise<{
                id: string;
                name: string;
                companyId: string;
                kind: "client" | "internal";
                clientOrgId: string | null;
                clientTimezone: string | null;
                startDate: string | null;
                endDate: string | null;
                healthSettings: unknown;
                clientStatusHidden: boolean;
                archivedAt: string | null;
                planChanges: "pm_decides" | "change_request" | "inform_only" | null;
            } | null>;
        },
        private readonly plans: Pick<PlanRepository, "canApprove">,
        private readonly actions: Pick<CoordinationRepository, "action">,
        private readonly risks: {
            find(
                riskId: string,
            ): Promise<{ id: string; projectId: string; title: string; ownerId: string | null; openedAt: string; status: string; type: string } | null>;
        },
        private readonly teams: { team(projectId: string): Promise<Team | null> },
        private readonly portal: Pick<PortalRepository, "people"> | null,
        private readonly notifications: Notifier,
        private readonly history: Pick<ChangeHistoryService, "recordPatch" | "recordEvent">,
        private readonly mailer: EmailSender,
        private readonly ai: Pick<AIService, "askText" | "status">,
        private readonly logMeeting: {
            addEntry(ctx: Ctx, projectId: string, e: Record<string, unknown>): Promise<Result<{ id: string }>>;
        } | null,
        private readonly now: () => number = Date.now,
    ) {}

    private async project(projectId: string) {
        return this.projects.findById(projectId);
    }

    /** Team members and client users of the project, with their contact details. */
    async people(projectId: string): Promise<Person[]> {
        const [team, portal] = await Promise.all([this.teams.team(projectId), this.portal ? this.portal.people(projectId) : Promise.resolve([])]);
        const out: Person[] = [];
        const seen = new Set<string>();
        for (const m of team?.members ?? []) {
            if (!m.active) continue;
            seen.add(m.userId);
            const p = portal.find((x) => x.userId === m.userId);
            out.push({
                userId: m.userId,
                name: m.name ?? m.email,
                email: m.email,
                side: m.role === "client" ? "client" : "team",
                role: m.role === "pm" ? "PM" : m.role === "client" ? (p?.role === "executive" ? "Client Executive" : "Client") : "Team Member",
                executive: p?.role === "executive",
                approver: m.approver || !!p?.approver,
            });
        }
        const missing = portal.filter((p) => !seen.has(p.userId));
        if (missing.length) {
            const names = await this.repo.names(missing.map((p) => p.userId));
            for (const p of missing)
                out.push({
                    userId: p.userId,
                    name: p.name,
                    email: names.get(p.userId)?.email ?? null,
                    side: "client",
                    role: p.role === "executive" ? "Client Executive" : "Client",
                    executive: p.role === "executive",
                    approver: p.approver,
                });
        }
        return out;
    }

    /* ------------------------------ M13.01 Project governance ------------------------------ */

    /** The rules for several projects (Needs your attention and the overdue counts use them). */
    async rulesFor(company: CompanyRecord, projectIds: string[]) {
        const defaults = WorkspaceConfig.fromStored(company.settings).governance;
        const [holidays, stored] = await Promise.all([this.repo.clientHolidays(projectIds), Promise.all(projectIds.map((id) => this.repo.governance(id)))]);
        const out = new Map<string, { threshold: number; holidays: string[]; escalateTo: ProjectGovernance["escalateTo"]; onlyBlocking: boolean }>();
        projectIds.forEach((id, i) => {
            const g = resolveGovernance(stored[i]?.stored ?? {}, defaults, stored[i]?.planChanges ?? null);
            out.set(id, { threshold: g.escalationDays, holidays: holidays.get(id) ?? [], escalateTo: g.escalateTo, onlyBlocking: g.escalateOnlyBlocking });
        });
        return out;
    }

    async view(company: CompanyRecord, projectId: string): Promise<GovernanceView | null> {
        const [project, stored, canManage, people] = await Promise.all([
            this.project(projectId),
            this.repo.governance(projectId),
            this.plans.canApprove(projectId),
            this.people(projectId),
        ]);
        if (!project || !stored) return null;
        const defaults = WorkspaceConfig.fromStored(company.settings).governance;
        const governance = resolveGovernance(stored.stored, defaults, stored.planChanges);
        const leaders = await this.repo.leadership(company.id).catch(() => []);
        const previewAs: GovernanceView["previewAs"] = [
            ...people.filter((p) => p.side === "team").map((p) => ({ audience: "teamMembers" as const, userId: p.userId, name: p.name })),
            ...people
                .filter((p) => p.side === "client" && !p.executive)
                .map((p) => ({ audience: "clientProjectMembers" as const, userId: p.userId, name: p.name })),
            ...people.filter((p) => p.executive).map((p) => ({ audience: "clientExecutives" as const, userId: p.userId, name: p.name })),
            ...leaders.map((l) => ({ audience: "leadership" as const, userId: l.userId, name: l.name })),
        ];
        return {
            governance,
            defaults: {
                digests: defaults.digests,
                escalationDays: defaults.escalationDays,
                escalateOnlyBlocking: defaults.escalateOnlyBlocking ?? true,
                reminders: defaults.reminders ?? { beforeDays: 1, onDue: true, overdue: true },
                planChanges: defaults.planChanges,
            },
            planChangesOverride: stored.planChanges,
            canManage: canManage && !project.archivedAt,
            kind: project.kind,
            clientExecutives: people.filter((p) => p.executive).map((p) => ({ userId: p.userId, name: p.name })),
            clientUsers: people.filter((p) => p.side === "client").map((p) => ({ userId: p.userId, name: p.name })),
            previewAs,
        };
    }

    /** Save the project's overrides; plan changes keep their own column. Written to change history (M13.01 rule). */
    async save(
        ctx: Ctx,
        projectId: string,
        raw: unknown,
        planChanges: "pm_decides" | "change_request" | "inform_only" | null | undefined,
    ): Promise<Result<null>> {
        const parsed = governanceOverrideSchema.safeParse(raw);
        if (!parsed.success) return fail("invalid", parsed.error.issues[0]?.message ?? "Check the settings.");
        if (!(await this.plans.canApprove(projectId))) return fail("not_pm", PM_ONLY);
        const stored = await this.repo.governance(projectId);
        if (!stored) return fail("not_found", NOT_FOUND);
        const defaults = WorkspaceConfig.fromStored(ctx.company.settings).governance;
        const before = resolveGovernance(stored.stored, defaults, stored.planChanges);
        const value = pruneOverride(parsed.data);
        const saved = await this.repo.setGovernance(projectId, value);
        if (!saved.ok) return saved;
        const after = resolveGovernance(value, defaults, planChanges === undefined ? stored.planChanges : planChanges);
        const changes = governanceChanges(before, after);
        if (changes.length)
            await this.history.recordPatch(
                { companyId: ctx.company.id, projectId, changedBy: ctx.user.id },
                "project",
                projectId,
                { governance: stored.stored },
                { governance: value },
            );
        return ok(null);
    }

    /** Preview digest as any recipient (M13.01 rule): this project only, exactly as it would be built. */
    async preview(company: CompanyRecord, projectId: string, audience: DigestAudience, userId: string): Promise<Result<{ digest: Digest; html: string }>> {
        const project = await this.project(projectId);
        if (!project) return fail("not_found", NOT_FOUND);
        if (!(await this.plans.canApprove(projectId))) return fail("not_pm", PM_ONLY);
        const stored = await this.repo.governance(projectId);
        const g = resolveGovernance(stored?.stored ?? {}, WorkspaceConfig.fromStored(company.settings).governance, stored?.planChanges ?? null);
        const [facts] = await loadDigestFacts(
            this.facts,
            { settings: company.settings, timezone: company.timezone ?? null },
            [{ ...project, statusHidden: project.clientStatusHidden, escalation: { days: g.escalationDays, onlyBlocking: g.escalateOnlyBlocking } }],
            this.now(),
        );
        const today = todayIn(company.timezone ?? null, this.now());
        const digest = buildFor(audience, userId, [facts], today, company.name, false);
        const body = renderDigest(digest, { siteUrl: "", unsubscribeUrl: "#", reason: "you are on this project" });
        return ok({ digest, html: wrapEmail(company.name, body.html) });
    }

    /* ------------------------------ M13.03 Escalation ------------------------------ */

    /** The Escalate dialog, filled in: who (preselected per governance) and the template message. */
    async escalationDraft(ctx: Ctx, target: { actionId?: string; riskId?: string }): Promise<Result<EscalationDraft>> {
        const today = todayIn(ctx.company.timezone ?? null, this.now());
        const pm = nameOf(ctx.user);
        if (target.actionId) {
            const a = await this.actions.action(target.actionId);
            if (!a) return fail("not_found", "We couldn't find that action.");
            if (!(await this.plans.canApprove(a.projectId))) return fail("not_pm", PM_ONLY);
            const [project, rules, people] = await Promise.all([
                this.project(a.projectId),
                this.rulesFor(ctx.company, [a.projectId]),
                this.people(a.projectId),
            ]);
            const rule = rules.get(a.projectId)!;
            const { workingDays, holidays } = PlanService.calendarFor(ctx.company.settings);
            const days = workingDaysOverdue(a.dueDate, today, new WorkCalendar(workingDays, [...holidays, ...rule.holidays]));
            const clients = people.filter((p) => p.side === "client" && p.userId !== a.ownerId);
            const preselected =
                rule.escalateTo.mode === "chosen"
                    ? rule.escalateTo.userIds.filter((id) => clients.some((c) => c.userId === id))
                    : clients.filter((c) => c.executive).map((c) => c.userId);
            const blocks = a.riskId ? ((await this.risks.find(a.riskId))?.title ?? null) : null;
            const ownerName = people.find((p) => p.userId === a.ownerId)?.name ?? a.ownerName ?? "The client";
            const round = (a.escalationRound ?? 0) + 1;
            return ok({
                kind: "client",
                title: a.title,
                ownerName,
                daysOverdue: days,
                round,
                choices: clients.map((c) => ({ userId: c.userId, name: c.name })),
                preselected,
                blocks,
                message: escalationMessage({
                    kind: "client",
                    to: clients.filter((c) => preselected.includes(c.userId)).map((c) => c.name.split(" ")[0]),
                    ownerName,
                    title: a.title,
                    daysOverdue: days,
                    blocks,
                    projectName: project?.name ?? "the project",
                    pmName: pm,
                    round,
                }),
            });
        }
        if (target.riskId) {
            const r = await this.risks.find(target.riskId);
            if (!r) return fail("not_found", "We couldn't find that blocker.");
            if (!(await this.plans.canApprove(r.projectId))) return fail("not_pm", PM_ONLY);
            const [project, leaders, people, previous] = await Promise.all([
                this.project(r.projectId),
                this.repo.leadership(ctx.company.id),
                this.people(r.projectId),
                this.repo.escalations([r.projectId]),
            ]);
            if (!leaders.length)
                return fail("no_leadership", "No one in this workspace has the Internal Leadership role. An Admin can give it on the People page.");
            const { calendar } = PlanService.calendarFor(ctx.company.settings);
            const days = calendar.workingDaysBetween(
                Number(new Date(`${r.openedAt.slice(0, 10)}T00:00:00Z`).getTime() / 86_400_000) + 1,
                Math.floor(Date.parse(`${today}T00:00:00Z`) / 86_400_000),
            );
            const round = previous.filter((e) => e.riskId === r.id).length + 1;
            const ownerName = people.find((p) => p.userId === r.ownerId)?.name ?? "no owner";
            return ok({
                kind: "internal",
                title: r.title,
                ownerName,
                daysOverdue: days,
                round,
                choices: leaders.map((l) => ({ userId: l.userId, name: l.name })),
                preselected: leaders.map((l) => l.userId),
                blocks: null,
                message: escalationMessage({
                    kind: "internal",
                    to: leaders.map((l) => l.name.split(" ")[0]),
                    ownerName,
                    title: r.title,
                    daysOverdue: days,
                    blocks: null,
                    projectName: project?.name ?? "the project",
                    pmName: pm,
                    round,
                }),
            });
        }
        return fail("invalid", "Pick what to escalate.");
    }

    /**
     * Send an escalation (M13.03): an email and a portal item for clients (an in app notification for leadership),
     * recorded on the client action. The PM may edit the template; Hourswise never sends one on its own.
     */
    async escalate(
        ctx: Ctx,
        input: { actionId?: string | null; riskId?: string | null; recipients: string[]; message: string },
    ): Promise<Result<{ id: string }>> {
        const message = input.message.trim();
        if (!message) return fail("invalid", "Write the message.");
        if (!input.recipients.length) return fail("invalid", "Pick who to escalate to.");
        const draft = await this.escalationDraft(ctx, { actionId: input.actionId ?? undefined, riskId: input.riskId ?? undefined });
        if (!draft.ok) return draft as Result<never>;
        const allowed = new Set(draft.data.choices.map((c) => c.userId));
        if (!input.recipients.every((r) => allowed.has(r)))
            return fail("invalid", draft.data.kind === "client" ? "Pick client users of this project." : "Pick people with the Internal Leadership role.");
        const projectId = input.actionId ? (await this.actions.action(input.actionId))!.projectId : (await this.risks.find(input.riskId!))!.projectId;
        const saved = await this.repo.addEscalation(ctx.company.id, {
            projectId,
            kind: draft.data.kind,
            actionItemId: input.actionId ?? null,
            riskId: input.riskId ?? null,
            recipients: input.recipients,
            message: message.slice(0, 4000),
            round: draft.data.round,
            daysOverdue: draft.data.daysOverdue,
            sentBy: ctx.user.id,
        });
        if (!saved.ok) return saved;
        const project = await this.project(projectId);
        await this.notifications.notify(sender(ctx), {
            type: "escalation",
            recipients: input.recipients,
            projectId,
            title: `${draft.data.round > 1 ? "Second escalation" : "Escalation"}: ${draft.data.title}`,
            body: message,
            link: draft.data.kind === "client" ? `/portal/projects/${projectId}?tab=actions` : `/projects/${projectId}/risks?item=${input.riskId}`,
            actionLabel: draft.data.kind === "client" ? "Open in the portal" : "Open the blocker",
            reason:
                draft.data.kind === "client"
                    ? `${nameOf(ctx.user)} escalated an overdue item on ${project?.name ?? "a project"} to you`
                    : "you are Internal Leadership",
            inApp: true,
            email: true,
        });
        await this.history.recordEvent(
            { companyId: ctx.company.id, projectId, changedBy: ctx.user.id },
            input.actionId ? "action_item" : "risk",
            (input.actionId ?? input.riskId)!,
            "escalated",
            {
                round: draft.data.round,
                recipients: input.recipients,
            },
        );
        return ok({ id: saved.data.id });
    }

    /* ------------------------------ M13.04 Stakeholders ------------------------------ */

    async stakeholders(projectId: string): Promise<StakeholdersView> {
        const [people, contacts, notes, canManage] = await Promise.all([
            this.people(projectId),
            this.repo.stakeholders(projectId),
            this.repo.notes(projectId),
            this.plans.canApprove(projectId),
        ]);
        return { canManage, people: people.map((p) => ({ ...p, note: notes.get(p.userId) ?? null })), contacts };
    }

    async saveStakeholder(ctx: Ctx, projectId: string, raw: unknown, id: string | null): Promise<Result<{ id: string }>> {
        const parsed = stakeholderSchema.safeParse(raw);
        if (!parsed.success) return fail("invalid", parsed.error.issues[0]?.message ?? "Check the details.");
        const s = {
            ...parsed.data,
            email: parsed.data.email?.toLowerCase() || null,
            organisation: parsed.data.organisation || null,
            role: parsed.data.role || null,
            note: parsed.data.note || null,
            timezone: parsed.data.timezone || null,
        };
        if (id) {
            const r = await this.repo.updateStakeholder(id, s);
            return r.ok ? ok({ id }) : (r as Result<never>);
        }
        return this.repo.addStakeholder(ctx.company.id, ctx.user.id, { projectId, ...s });
    }

    removeStakeholder(id: string) {
        return this.repo.removeStakeholder(id);
    }

    async setNote(ctx: Ctx, projectId: string, userId: string, note: string | null) {
        if (note && note.length > 500) return fail("invalid", "Keep the note under 500 characters.");
        return this.repo.setNote(projectId, ctx.company.id, userId, note);
    }

    /* ------------------------------ M13.05 Messages ------------------------------ */

    messages(projectId: string) {
        return this.repo.messages(projectId);
    }

    /**
     * Draft a message from project data (M13.05). The rule draft needs no AI; with AI on and asked for, AI rewrites it
     * in the chosen tone from the same facts. Messages to clients use client visible facts only.
     */
    async draft(
        ctx: Ctx,
        projectId: string,
        input: { purpose: (typeof PURPOSES)[number]; tone: "formal" | "friendly"; toClient: boolean; useAi: boolean },
    ): Promise<Result<{ subject: string; body: string; ai: boolean; note?: string }>> {
        const project = await this.project(projectId);
        if (!project) return fail("not_found", NOT_FOUND);
        const [facts] = await loadDigestFacts(
            this.facts,
            { settings: ctx.company.settings, timezone: ctx.company.timezone ?? null },
            [{ ...project, statusHidden: project.clientStatusHidden }],
            this.now(),
        );
        const today = todayIn(ctx.company.timezone ?? null, this.now());
        const rule = ruleDraft(facts, input.purpose, input.tone, input.toClient, nameOf(ctx.user), today);
        if (!input.useAi) return ok({ ...rule, ai: false });
        const res = await this.ai.askText(
            {
                companyId: ctx.company.id,
                userId: ctx.user.id,
                feature: "message_draft",
                inputRef: `${projectId}:${input.purpose}:${input.tone}:${input.toClient}`,
                projectId,
            },
            {
                system: DRAFT_SYSTEM,
                prompt: `Purpose: ${input.purpose}. Tone: ${input.tone}. Audience: ${input.toClient ? "the client" : "the team"}.\nRewrite this draft into a clear email body using only its facts:\n\n${rule.body}`,
                maxTokens: 700,
            },
        );
        if (!res.ok) return ok({ ...rule, ai: false, note: `${res.message} This draft was written without AI.` });
        return ok({ subject: rule.subject, body: plainText(res.data).slice(0, 20000), ai: true });
    }

    /**
     * Send by email from Hourswise (replies go to the PM's inbox) or log one sent elsewhere (M13.05). Either way it is
     * kept in the project's communication log.
     */
    async send(ctx: Ctx, projectId: string, raw: unknown): Promise<Result<{ id: string; delivery: ProjectMessage["delivery"] }>> {
        const parsed = messageSchema.safeParse(raw);
        if (!parsed.success) return fail("invalid", parsed.error.issues[0]?.message ?? "Check the message.");
        const m = parsed.data;
        if (!(await this.plans.canApprove(projectId))) return fail("not_pm", PM_ONLY);
        if (m.channel === "email" && !m.recipients.some((r) => r.email)) return fail("invalid", "Pick at least one person with an email address.");
        const recipients: ProjectMessage["recipients"] = [];
        let failed = 0;
        if (m.channel === "email") {
            const section = renderEmailSection({
                workspaceName: ctx.company.name,
                title: m.subject,
                body: m.body,
                actionUrl: "",
                reason: `${nameOf(ctx.user)} sent you this about a project`,
            });
            const html = wrapEmail(ctx.company.name, section.html.replace(/<a href=""[^>]*>[^<]*<\/a>/, ""));
            for (const r of m.recipients) {
                if (!r.email) {
                    recipients.push({ ...r, delivered: false });
                    continue;
                }
                const sent = await this.mailer.send({
                    to: r.email,
                    fromName: `${nameOf(ctx.user)} (${ctx.company.name})`,
                    replyTo: ctx.user.email,
                    subject: m.subject,
                    html,
                    text: m.body,
                });
                if (!sent.ok) failed++;
                recipients.push({ ...r, delivered: sent.ok });
            }
        } else recipients.push(...m.recipients.map((r) => ({ ...r })));
        const delivery: ProjectMessage["delivery"] =
            m.channel === "outside"
                ? "recorded"
                : failed === 0
                  ? this.mailer.kind === "log"
                      ? "logged"
                      : "sent"
                  : failed === recipients.length
                    ? "failed"
                    : "partly_failed";
        const saved = await this.repo.addMessage(ctx.company.id, {
            projectId,
            kind: "message",
            purpose: m.purpose,
            subject: m.subject,
            body: m.body,
            recipients,
            channel: m.channel,
            delivery,
            occurredOn: m.occurredOn ?? todayIn(ctx.company.timezone ?? null, this.now()),
            aiDrafted: m.aiDrafted,
            logEntryId: null,
            createdBy: ctx.user.id,
        });
        if (!saved.ok) return saved as Result<never>;
        if (delivery === "failed") return fail("send_failed", "The message couldn't be sent. It is saved in the log; try again or copy it to send elsewhere.");
        return ok({ id: saved.data.id, delivery });
    }

    /* ------------------------------ M13.06 Meetings ------------------------------ */

    /** Who can be invited, with what's needed to find a time for them. */
    private async attendees(
        company: CompanyRecord,
        projectId: string,
        people: Person[],
        contacts: Stakeholder[],
        picked: { userIds: string[]; stakeholderIds: string[] },
        today: string,
    ) {
        const project = await this.project(projectId);
        const config = WorkspaceConfig.fromStored(company.settings);
        const { workingDays, holidays } = PlanService.calendarFor(company.settings);
        const clientHolidays = (await this.repo.clientHolidays([projectId])).get(projectId) ?? [];
        const zones = await this.zones(company, picked.userIds);
        const away = await this.away(company, picked.userIds, today);
        const hours = config.workTime.workingHours;
        const out: (SlotAttendee & { email: string | null })[] = [];
        for (const id of picked.userIds) {
            const p = people.find((x) => x.userId === id);
            if (!p) continue;
            const client = p.side === "client";
            out.push({
                id,
                name: p.name,
                email: p.email,
                zone: client ? (project?.clientTimezone ?? company.timezone ?? null) : (zones.get(id)?.zone ?? company.timezone ?? null),
                workingDays: client ? workingDays : (zones.get(id)?.workingDays ?? workingDays),
                hours,
                holidays: client ? clientHolidays : holidays,
                away: away.get(id) ?? new Set(),
            });
        }
        for (const id of picked.stakeholderIds) {
            const c = contacts.find((x) => x.id === id);
            if (!c) continue;
            out.push({
                id,
                name: c.name,
                email: c.email,
                zone: c.timezone ?? project?.clientTimezone ?? company.timezone ?? null,
                workingDays,
                hours,
                holidays: clientHolidays,
                away: new Set(),
            });
        }
        return out;
    }

    /** Time zones and working days of team members (their availability, else the workspace). */
    private zoneLookup: ((company: CompanyRecord, userIds: string[]) => Promise<Map<string, { zone: string | null; workingDays: number[] | null }>>) | null =
        null;
    private awayLookup: ((company: CompanyRecord, userIds: string[], from: string) => Promise<Map<string, Set<string>>>) | null = null;
    withPeopleLookups(zones: NonNullable<GovernanceService["zoneLookup"]>, away: NonNullable<GovernanceService["awayLookup"]>) {
        this.zoneLookup = zones;
        this.awayLookup = away;
        return this;
    }
    private zones(company: CompanyRecord, ids: string[]) {
        return this.zoneLookup
            ? this.zoneLookup(company, ids).catch(() => new Map())
            : Promise.resolve(new Map<string, { zone: string | null; workingDays: number[] | null }>());
    }
    private away(company: CompanyRecord, ids: string[], from: string) {
        return this.awayLookup ? this.awayLookup(company, ids, from).catch(() => new Map()) : Promise.resolve(new Map<string, Set<string>>());
    }

    /** Up to 5 times that fit everyone's working hours, leave and holidays, best overlap first (M13.06). */
    async slots(
        ctx: Ctx,
        projectId: string,
        input: { userIds: string[]; stakeholderIds: string[]; minutes: number; from: string; to: string },
    ): Promise<Result<{ slots: MeetingSlot[]; names: string[] }>> {
        if (!input.userIds.length && !input.stakeholderIds.length) return fail("invalid", "Pick who should attend.");
        if (input.to < input.from) return fail("invalid", "The end of the range is before its start.");
        const today = todayIn(ctx.company.timezone ?? null, this.now());
        const [people, contacts] = await Promise.all([this.people(projectId), this.repo.stakeholders(projectId)]);
        const attendees = await this.attendees(ctx.company, projectId, people, contacts, input, today);
        const slots = meetingSlots({ attendees, minutes: input.minutes, from: input.from, to: input.to, now: this.now() });
        return ok({ slots, names: attendees.map((a) => a.name) });
    }

    /** Email a calendar invite to everyone and log the meeting (M13.06, M09.01). */
    async invite(
        ctx: Ctx,
        projectId: string,
        input: { userIds: string[]; stakeholderIds: string[]; start: number; minutes: number; title: string; agenda: string },
    ): Promise<Result<{ logEntryId: string | null; sent: number; failed: number }>> {
        if (!(await this.plans.canApprove(projectId))) return fail("not_pm", PM_ONLY);
        if (!input.title.trim()) return fail("invalid", "Give the meeting a title.");
        const today = todayIn(ctx.company.timezone ?? null, this.now());
        const [people, contacts, project] = await Promise.all([this.people(projectId), this.repo.stakeholders(projectId), this.project(projectId)]);
        const attendees = await this.attendees(ctx.company, projectId, people, contacts, input, today);
        const end = input.start + input.minutes * 60_000;
        const ics = calendarInvite({
            uid: `${projectId}-${input.start}`,
            start: input.start,
            end,
            title: input.title.trim(),
            description: input.agenda.trim(),
            organizer: { name: nameOf(ctx.user), email: ctx.user.email },
            attendees: attendees.filter((a) => a.email).map((a) => ({ name: a.name, email: a.email! })),
            now: this.now(),
        });
        let sent = 0;
        let failed = 0;
        const recipients: ProjectMessage["recipients"] = [];
        for (const a of attendees) {
            if (!a.email) continue;
            const local = localClock(input.start, a.zone);
            const when = `${local.day} at ${String(Math.floor(local.minutes / 60)).padStart(2, "0")}:${String(local.minutes % 60).padStart(2, "0")} (${a.zone ?? "UTC"})`;
            const body = `${input.title.trim()}\n${when}, ${input.minutes} minutes.${input.agenda.trim() ? `\n\n${input.agenda.trim()}` : ""}`;
            const section = renderEmailSection({
                workspaceName: ctx.company.name,
                title: `Invitation: ${input.title.trim()}`,
                body,
                actionUrl: "",
                reason: `${nameOf(ctx.user)} invited you to a meeting about ${project?.name ?? "a project"}`,
            });
            const r = await this.mailer.send({
                to: a.email,
                fromName: `${nameOf(ctx.user)} (${ctx.company.name})`,
                replyTo: ctx.user.email,
                subject: `Invitation: ${input.title.trim()}`,
                html: wrapEmail(ctx.company.name, section.html.replace(/<a href=""[^>]*>[^<]*<\/a>/, "")),
                text: body,
                attachments: [{ filename: "invite.ics", content: ics, contentType: "text/calendar; method=REQUEST" }],
            });
            if (r.ok) sent++;
            else failed++;
            const p = people.find((x) => x.userId === a.id);
            recipients.push({ userId: p ? a.id : null, stakeholderId: p ? null : a.id, name: a.name, email: a.email, delivered: r.ok });
        }
        const day = localClock(input.start, ctx.company.timezone ?? null).day;
        const entry = this.logMeeting
            ? await this.logMeeting.addEntry(ctx, projectId, {
                  kind: "meeting",
                  title: input.title.trim().slice(0, 200),
                  occurredOn: day,
                  attendees: attendees.map((a) => ({ userId: people.some((p) => p.userId === a.id) ? a.id : null, name: a.name })),
                  notes: input.agenda.trim() || null,
                  decidedBy: null,
                  decidedByUserId: null,
                  context: null,
                  sourceDocumentId: null,
                  sourceLink: null,
                  clientVisible: false,
                  meetingId: null,
              })
            : null;
        await this.repo.addMessage(ctx.company.id, {
            projectId,
            kind: "meeting_invite",
            purpose: "meeting",
            subject: input.title.trim().slice(0, 200),
            body: `${new Date(input.start).toISOString()} for ${input.minutes} minutes.${input.agenda.trim() ? `\n\n${input.agenda.trim()}` : ""}`,
            recipients,
            channel: "email",
            delivery: failed === 0 ? (this.mailer.kind === "log" ? "logged" : "sent") : sent === 0 ? "failed" : "partly_failed",
            occurredOn: day,
            aiDrafted: false,
            logEntryId: entry && entry.ok ? entry.data.id : null,
            createdBy: ctx.user.id,
        });
        return ok({ logEntryId: entry && entry.ok ? entry.data.id : null, sent, failed });
    }

    /* ------------------------------ M13.07 Communication Window ------------------------------ */

    async window(company: CompanyRecord, projectId: string, viewerZone: string | null) {
        const project = await this.project(projectId);
        if (!project || project.kind !== "client") return null;
        const config = WorkspaceConfig.fromStored(company.settings);
        const { workingDays } = PlanService.calendarFor(company.settings);
        const team = { zone: company.timezone ?? null, hours: config.workTime.workingHours, workingDays };
        const client = { zone: project.clientTimezone ?? company.timezone ?? null, hours: config.workTime.workingHours, workingDays };
        return {
            teamZone: team.zone,
            clientZone: client.zone,
            viewerZone,
            hours: config.workTime.workingHours,
            days: communicationWindow({ today: todayIn(viewerZone ?? company.timezone ?? null, this.now()), viewerZone, team, client }),
        };
    }
}

/* ======================================= Helpers ======================================= */

/** Drop empty parts so "follow the workspace" is stored as nothing. */
function pruneOverride(o: GovernanceOverride): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (o.digests && Object.keys(o.digests).length) out.digests = o.digests;
    if (o.escalationDays !== undefined) out.escalationDays = o.escalationDays;
    if (o.escalateTo) out.escalateTo = o.escalateTo;
    if (o.paused !== undefined) out.paused = o.paused;
    if (o.escalateOnlyBlocking !== undefined) out.escalateOnlyBlocking = o.escalateOnlyBlocking;
    if (o.reminders) out.reminders = o.reminders;
    return out;
}

/** The digest an audience gets. Leadership and client executives get one line per project; the rest per person. */
export function buildFor(
    audience: DigestAudience,
    userId: string,
    projects: DigestProject[],
    today: string,
    workspaceName: string,
    checkInToday: boolean,
): Digest {
    if (audience === "teamMembers") return teamDigest({ userId, today, projects, checkInToday, workspaceName });
    if (audience === "clientProjectMembers") return clientDigest({ userId, today, project: projects[0], vendorName: workspaceName });
    if (audience === "leadership") return leadershipDigest({ today, projects, workspaceName });
    return executiveDigest({ today, projects, vendorName: workspaceName });
}

const shortDay = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

/** The draft without AI (M13.05): the same facts in a fixed shape, so the PM always has a starting point. */
export function ruleDraft(
    p: DigestProject,
    purpose: (typeof PURPOSES)[number],
    tone: "formal" | "friendly",
    toClient: boolean,
    pmName: string,
    today: string,
): { subject: string; body: string } {
    const hello = tone === "friendly" ? "Hi all," : "Hello,";
    const bye = tone === "friendly" ? `Thanks,\n${pmName}` : `Kind regards,\n${pmName}`;
    const status = toClient
        ? (p.client?.label ?? null)
        : { on_track: "On track", at_risk: "At risk", off_track: "Off track", no_data: "Not planned yet" }[p.health.level];
    const next = p.milestones.filter((m) => m.date >= today).slice(0, 3);
    const overdue = p.clientActions.filter((a) => a.status === "open" && a.daysOverdue > 0);
    const lines: string[] = [];
    if (purpose === "status_update") {
        if (status) lines.push(`${p.name} is ${status.toLowerCase()}.`);
        if (p.client?.actual != null && p.client.planned != null) lines.push(`We are ${p.client.actual}% done against ${p.client.planned}% planned by now.`);
        if (!toClient) for (const r of p.health.reasons.slice(0, 3)) lines.push(`${r}.`);
        if (next.length) lines.push(`Coming up: ${next.map((m) => `${m.title} on ${shortDay(m.date)}`).join(", ")}.`);
        if (overdue.length) lines.push(`Waiting on: ${overdue.map((a) => `${a.title}${a.ownerName ? ` (${a.ownerName})` : ""}`).join(", ")}.`);
    } else if (purpose === "request" || purpose === "reminder") {
        const open = p.clientActions.filter((a) => a.status === "open");
        lines.push(purpose === "reminder" ? "A quick reminder about what we still need:" : "To keep the project moving we need:");
        for (const a of open.slice(0, 6)) lines.push(`- ${a.title}${a.dueDate ? `, due ${shortDay(a.dueDate)}` : ""}${a.ownerName ? ` (${a.ownerName})` : ""}`);
        if (!open.length) lines.push("- (add what you need here)");
    } else if (purpose === "delay_notice") {
        const moved = p.changes.filter((c) => c.status === "applied");
        lines.push(`I want to let you know about a change to the ${p.name} timeline.`);
        for (const c of moved) lines.push(`${c.code} ${c.title} was applied to the plan.`);
        if (next.length) lines.push(`The next milestone is ${next[0].title} on ${shortDay(next[0].date)}.`);
        lines.push("(add the reason and what it means here)");
    } else lines.push("(write your message here)");
    const subjects: Record<(typeof PURPOSES)[number], string> = {
        status_update: `${p.name}: status update`,
        request: `${p.name}: what we need from you`,
        reminder: `${p.name}: a quick reminder`,
        delay_notice: `${p.name}: timeline update`,
        other: p.name,
    };
    return { subject: subjects[purpose], body: `${hello}\n\n${lines.join("\n")}\n\n${bye}` };
}

export const DIGEST_AUDIENCE_LIST = DIGEST_AUDIENCES;
export const WEEKDAY_LIST = WEEKDAYS;
