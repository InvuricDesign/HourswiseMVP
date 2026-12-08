import { todayIn } from "@/lib/time-zones";
import { type Availability, type LeaveEntry, checkLeave, dueDuringLeave, leaveLabel } from "@/server/domain/availability";
import type { CompanyRecord } from "@/server/domain/company";
import { readHealthSettings } from "@/server/domain/health";
import { PlanGraph, inPlan } from "@/server/domain/plan";
import {
    type DelayView,
    NEEDS_OUTCOME,
    PM_ONLY_STATUSES,
    RATING_ORDER,
    type Rating,
    type RiskItem,
    type RiskStatus,
    type RiskType,
    type Severity,
    type WaitingOn,
    blockerDelay,
    checkRisk,
    isOpenStatus,
    isRed,
    ratingOf,
    registerCsv,
} from "@/server/domain/risk";
import type { AuthUser } from "@/server/domain/user";
import type { AvailabilityRepository, NewRisk, PlanRepository, ProgressRepository, RiskPatch, RiskRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
import type { NotificationSender } from "@/server/services/notification-service";
import { PlanService } from "@/server/services/plan-service";

type Ctx = { user: AuthUser; company: CompanyRecord };
type Notifier = {
    notify(
        from: NotificationSender,
        event: {
            type: string;
            recipients: string[];
            projectId?: string | null;
            title: string;
            body?: string | null;
            link: string;
            reason: string;
            inApp?: boolean;
            email?: boolean;
        },
    ): Promise<unknown>;
};
type History = Pick<ChangeHistoryService, "recordPatch" | "recordEvent">;

const sender = ({ user, company }: Ctx): NotificationSender => ({ companyId: company.id, workspaceName: company.name, replyTo: user.email, actorId: user.id });
const nameOf = (u: AuthUser) => u.fullName ?? u.email;

/* =============================== Register (M10) =============================== */

export type RiskView = RiskItem & { rating: Rating; red: boolean; daysOpen: number; delay: DelayView | null; linked: { id: string; title: string }[] };
export type RegisterView = {
    items: RiskView[];
    canManage: boolean;
    canWork: boolean;
    members: { userId: string; name: string }[];
    /** Client users who can be given a client action (Spec D M14.03); filled by the page. */
    clients?: { userId: string; name: string }[];
    tasks: { id: string; title: string; type: string }[];
    redAfterDays: number;
};

export type RiskInput = {
    type: RiskType;
    title: string;
    description?: string | null;
    ownerId?: string | null;
    likelihood?: "low" | "medium" | "high" | null;
    impact?: "low" | "medium" | "high" | null;
    severity?: Severity | null;
    waitingOn?: WaitingOn | null;
    waitingOnUserId?: string | null;
    waitingOnText?: string | null;
    targetDate?: string | null;
    linkedItemIds?: string[];
    origin?: RiskItem["origin"];
};

/**
 * Risks, issues and blockers (Spec C, M10). Ratings, red blockers and delay are calculated (M10.02, M10.04).
 * Team Members raise and own items; only the PM accepts, closes or deletes (checked again by the database).
 */
export class RiskService {
    constructor(
        private readonly risks: RiskRepository,
        private readonly plans: Pick<PlanRepository, "load" | "ownerChoices" | "canApprove">,
        private readonly notifications: Notifier,
        private readonly history: History,
        private readonly projects: {
            findById(id: string): Promise<{ id: string; name: string; companyId: string; healthSettings: unknown; archivedAt: string | null } | null>;
        },
    ) {}

    /** Rates and measures items against the current plan. */
    static assess(
        items: RiskItem[],
        plan: { items: import("@/server/domain/plan").PlanItem[]; dependencies: import("@/server/domain/plan").PlanDependency[] },
        settings: unknown,
        today: string,
        redAfterDays: number,
    ): RiskView[] {
        const { calendar } = PlanService.calendarFor(settings);
        const work = inPlan(plan);
        const graph = new PlanGraph(work.items, work.dependencies, calendar);
        const critical = graph.analyse().critical;
        const titles = new Map(work.items.map((i) => [i.id, i.title]));
        return items
            .map((r) => ({
                ...r,
                rating: ratingOf(r),
                red: isRed(r, { critical, cal: calendar, today, redAfterDays }),
                daysOpen: blockerDelay(r, graph, critical, calendar, today).daysBlocked,
                delay: r.type === "blocker" ? blockerDelay(r, graph, critical, calendar, today) : null,
                linked: r.linkedItemIds.map((id) => ({ id, title: titles.get(id) ?? "A removed task" })),
            }))
            .sort(
                (a, b) =>
                    Number(isOpenStatus(b.status)) - Number(isOpenStatus(a.status)) ||
                    Number(b.red) - Number(a.red) ||
                    RATING_ORDER[a.rating] - RATING_ORDER[b.rating] ||
                    a.openedAt.localeCompare(b.openedAt),
            );
    }

    async register(company: CompanyRecord, projectId: string): Promise<RegisterView | null> {
        const project = await this.projects.findById(projectId);
        if (!project) return null;
        const [items, plan, owners, canManage] = await Promise.all([
            this.risks.list(projectId),
            this.plans.load(projectId),
            this.plans.ownerChoices(projectId),
            this.plans.canApprove(projectId),
        ]);
        const redAfterDays = redDays(project.healthSettings);
        return {
            items: RiskService.assess(items, plan, company.settings, todayIn(company.timezone ?? null), redAfterDays),
            canManage: canManage && !project.archivedAt,
            canWork: !project.archivedAt && company.role !== "leadership",
            members: owners.map((o) => ({ userId: o.userId, name: o.name })),
            tasks: inPlan(plan)
                .items.filter((i) => i.type !== "phase")
                .map((i) => ({ id: i.id, title: i.title, type: i.type })),
            redAfterDays,
        };
    }

    async raise(ctx: Ctx, projectId: string, input: RiskInput): Promise<Result<{ id: string }>> {
        const problem = checkRisk({ ...input, title: input.title ?? "" });
        if (problem) return fail("invalid", problem);
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const risk: NewRisk = {
            projectId,
            type: input.type,
            title: input.title.trim(),
            description: input.description?.trim() || null,
            ownerId: input.ownerId ?? null,
            likelihood: input.type === "risk" ? (input.likelihood ?? null) : null,
            impact: input.type === "risk" ? (input.impact ?? null) : null,
            severity: input.type === "risk" ? null : (input.severity ?? null),
            waitingOn: input.waitingOn ?? null,
            waitingOnUserId: input.waitingOn === "teammate" ? (input.waitingOnUserId ?? null) : null,
            waitingOnText: input.waitingOnText?.trim() || null,
            targetDate: input.targetDate || null,
            origin: input.origin ?? "manual",
            linkedItemIds: [...new Set(input.linkedItemIds ?? [])],
        };
        const saved = await this.risks.create(ctx.company.id, ctx.user.id, risk);
        if (!saved.ok) return saved;
        await this.history.recordEvent({ companyId: ctx.company.id, projectId, changedBy: ctx.user.id }, "risk", saved.data.id, "created", risk.title);
        // The owner and the PM are notified (M10.01), never the person who raised it.
        const pms = await this.risks.projectPms(projectId);
        const recipients = [...new Set([...(risk.ownerId ? [risk.ownerId] : []), ...pms])].filter((u) => u !== ctx.user.id);
        if (recipients.length)
            await this.notifications.notify(sender(ctx), {
                type: `${risk.type}_raised`,
                recipients,
                projectId,
                title: `${nameOf(ctx.user)} raised a ${risk.type}: ${risk.title}`,
                body: risk.waitingOn === "client" ? "It is waiting on the client." : null,
                link: `/projects/${projectId}/risks?item=${saved.data.id}`,
                reason: "you own it or lead this project",
                inApp: true,
                email: risk.type === "blocker",
            });
        return saved;
    }

    async update(ctx: Ctx, riskId: string, patch: RiskPatch): Promise<Result<null>> {
        const before = await this.risks.find(riskId);
        if (!before) return fail("not_found", "We couldn't find that item.");
        const next = { ...before, ...patch } as RiskItem;
        const problem = checkRisk(next);
        if (problem) return fail("invalid", problem);
        if (patch.status && PM_ONLY_STATUSES.has(patch.status) && !(await this.plans.canApprove(before.projectId)))
            return fail("pm_only", "Only the project's PM or an Admin can accept or close an item.");
        const saved = await this.risks.update(riskId, patch);
        if (!saved.ok) return saved;
        const { linkedItemIds: _l, ...rest } = patch;
        await this.history.recordPatch(
            { companyId: ctx.company.id, projectId: before.projectId, changedBy: ctx.user.id },
            "risk",
            riskId,
            before as unknown as Record<string, unknown>,
            rest,
        );
        if (patch.ownerId && patch.ownerId !== before.ownerId && patch.ownerId !== ctx.user.id)
            await this.notifications.notify(sender(ctx), {
                type: "risk_assigned",
                recipients: [patch.ownerId],
                projectId: before.projectId,
                title: `${nameOf(ctx.user)} made you the owner of: ${before.title}`,
                link: `/projects/${before.projectId}/risks?item=${riskId}`,
                reason: "you own it",
                inApp: true,
            });
        return ok(null);
    }

    /** Resolve, accept, close, reopen. Resolve and accept need an outcome (M10.03). */
    setStatus(ctx: Ctx, riskId: string, status: RiskStatus, outcome?: string | null) {
        if (NEEDS_OUTCOME.has(status) && !outcome?.trim())
            return Promise.resolve(fail("invalid", status === "resolved" ? "Say how it was resolved." : "Say why it is accepted."));
        return this.update(ctx, riskId, { status, outcome: NEEDS_OUTCOME.has(status) ? outcome!.trim() : status === "open" ? null : undefined });
    }

    async remove(ctx: Ctx, riskId: string): Promise<Result<null>> {
        const before = await this.risks.find(riskId);
        if (!before) return fail("not_found", "We couldn't find that item.");
        const r = await this.risks.remove(riskId);
        if (r.ok)
            await this.history.recordEvent(
                { companyId: ctx.company.id, projectId: before.projectId, changedBy: ctx.user.id },
                "risk",
                riskId,
                "deleted",
                before.title,
            );
        return r;
    }

    /** A risk that happened becomes an issue, keeping its history (M10.03). */
    async convertToIssue(ctx: Ctx, riskId: string, severity: Severity): Promise<Result<{ id: string }>> {
        const r = await this.risks.find(riskId);
        if (!r || r.type !== "risk") return fail("invalid", "Only a risk can become an issue.");
        const created = await this.risks.create(ctx.company.id, ctx.user.id, {
            ...r,
            type: "issue",
            severity,
            likelihood: null,
            impact: null,
            convertedFrom: r.id,
            origin: r.origin,
        });
        if (!created.ok) return created;
        await this.risks.update(riskId, { status: "closed", outcome: "It happened: now tracked as an issue." });
        await this.history.recordEvent(
            { companyId: ctx.company.id, projectId: r.projectId, changedBy: ctx.user.id },
            "risk",
            riskId,
            "became_issue",
            created.data.id,
        );
        return created;
    }

    async csv(company: CompanyRecord, projectId: string): Promise<string | null> {
        const view = await this.register(company, projectId);
        if (!view) return null;
        const names = new Map(view.members.map((m) => [m.userId, m.name]));
        return registerCsv(
            view.items.map((i) => ({ ...i, ownerName: i.ownerId ? (names.get(i.ownerId) ?? null) : null, linkedTitles: i.linked.map((l) => l.title) })),
        );
    }

    /** Red blockers per project for health and Home (M10.02). */
    async redBlockers(
        projects: { id: string; healthSettings?: unknown }[],
        plans: Map<string, { items: import("@/server/domain/plan").PlanItem[]; dependencies: import("@/server/domain/plan").PlanDependency[] }>,
        company: CompanyRecord,
    ): Promise<Map<string, RiskView[]>> {
        const open = await this.risks.openBlockers(projects.map((p) => p.id));
        const today = todayIn(company.timezone ?? null);
        const out = new Map<string, RiskView[]>();
        for (const p of projects) {
            const items = open.get(p.id) ?? [];
            if (!items.length) continue;
            out.set(p.id, RiskService.assess(items, plans.get(p.id) ?? { items: [], dependencies: [] }, company.settings, today, redDays(p.healthSettings)));
        }
        return out;
    }
}

/** Project setting: a blocker turns red after this many working days open (M10.02, default 2). */
export function redDays(healthSettings: unknown): number {
    return readHealthSettings(healthSettings).redBlockerDays;
}

/* =============================== Progress (M08.01) =============================== */

export type BlockedInput = { reason: string; waitingOn: WaitingOn; waitingOnText?: string | null; waitingOnUserId?: string | null; severity?: Severity };

const PROGRESS_REASONS: Record<string, string> = {
    not_owner: "Only the task's owner or the project's PM can update its progress.",
    read_only: "This project is read only.",
    not_found: "We couldn't find that task.",
    invalid: "That update isn't possible for this item.",
    needs_evidence: "This needs evidence before it can be Done. Add a file, link, test run or demo in Quality or on the item first.",
};

/**
 * Status plus optional percent (M08.01). Blocked asks for a reason and raises a blocker linked to the task.
 * When someone other than the owner changes it, the owner is told (the newer update wins; both stay in history).
 */
export class ProgressService {
    constructor(
        private readonly progress: ProgressRepository,
        private readonly risks: RiskService,
        private readonly notifications: Notifier,
    ) {}

    async update(
        ctx: Ctx,
        itemId: string,
        input: { status: string; percent?: number | null; source: "task" | "my_work" | "check_in" | "pm"; note?: string | null; blocked?: BlockedInput },
    ): Promise<Result<{ blockerId: string | null }>> {
        if (input.status === "blocked" && !input.blocked?.reason.trim()) return fail("invalid", "Say what is blocking it.");
        const percent = input.percent === undefined || input.percent === null ? null : Math.round(Math.min(100, Math.max(0, input.percent)) / 10) * 10;
        const r = await this.progress.update(itemId, input.status, percent, input.source, input.note?.trim() || null);
        if (!r.ok) return fail(r.reason, PROGRESS_REASONS[r.reason] ?? "We couldn't save that. Try again.");

        let blockerId: string | null = null;
        if (input.status === "blocked" && input.blocked) {
            const b = input.blocked;
            const raised = await this.risks.raise(ctx, r.projectId, {
                type: "blocker",
                title: b.reason.trim().slice(0, 200),
                severity: b.severity ?? "medium",
                waitingOn: b.waitingOn,
                waitingOnText: b.waitingOnText ?? null,
                waitingOnUserId: b.waitingOnUserId ?? null,
                ownerId: r.ownerId,
                linkedItemIds: [itemId],
                origin: input.source === "check_in" ? "check_in" : "task",
            });
            if (raised.ok) blockerId = raised.data.id;
            else return fail(raised.error.code, `The task is marked Blocked, but the blocker wasn't saved: ${raised.error.message}`);
        }
        if (r.ownerId && r.ownerId !== ctx.user.id)
            await this.notifications.notify(sender(ctx), {
                type: "task_progress_changed",
                recipients: [r.ownerId],
                projectId: r.projectId,
                title: `${nameOf(ctx.user)} set ${r.title} to ${STATUS_WORDS[input.status] ?? input.status}`,
                link: `/projects/${r.projectId}/plan?item=${itemId}`,
                reason: "you own this task",
                inApp: true,
            });
        return ok({ blockerId });
    }

    updates(projectId: string, opts?: { since?: string; itemId?: string; limit?: number }) {
        return this.progress.updates(projectId, opts);
    }
}

const STATUS_WORDS: Record<string, string> = {
    not_started: "Not started",
    in_progress: "In progress",
    done: "Done",
    blocked: "Blocked",
    cancelled: "Cancelled",
};

/* =============================== Availability and leave (M12.01) =============================== */

export type AvailabilityView = {
    person: { userId: string; name: string };
    availability: Availability;
    leave: LeaveEntry[];
    canEdit: boolean;
    /** Admins and PMs choose whose leave to manage. */
    people: { userId: string; name: string }[];
    workspaceHours: { start: string; end: string };
};

export class AvailabilityService {
    constructor(
        private readonly repo: AvailabilityRepository,
        private readonly plans: Pick<PlanRepository, "loadMany">,
        private readonly notifications: Notifier,
    ) {}

    /** A person's own working pattern, or null when they haven't set one (their time zone for the Communication Window). */
    async mine(company: { id: string }, userId: string): Promise<Availability | null> {
        return (await this.repo.availability(company.id, [userId]))[0] ?? null;
    }

    async save(ctx: Ctx, a: Availability): Promise<Result<null>> {
        if (a.hoursPerDay !== null && (a.hoursPerDay <= 0 || a.hoursPerDay > 24)) return fail("invalid", "Hours per day must be between 1 and 24.");
        if (a.workingDays && a.workingDays.length === 0) return fail("invalid", "Choose at least one working day.");
        if (a.roleTitle && a.roleTitle.trim().length > 80) return fail("invalid", "Keep the role title under 80 characters.");
        return this.repo.saveAvailability(ctx.company.id, a);
    }

    async addLeave(ctx: Ctx, entry: Omit<LeaveEntry, "id" | "createdBy">): Promise<Result<{ id: string; dueTasks: number }>> {
        const problem = checkLeave(entry);
        if (problem) return fail("invalid", problem);
        if (entry.halfDay && entry.fromDate !== entry.toDate) return fail("invalid", "A half day is a single day.");
        const saved = await this.repo.addLeave(ctx.company.id, ctx.user.id, entry);
        if (!saved.ok) return saved;
        const full = { ...entry, id: saved.data.id, createdBy: ctx.user.id };
        // Added for someone else: they are told (M12.01).
        if (entry.userId !== ctx.user.id)
            await this.notifications.notify(sender(ctx), {
                type: "leave_added",
                recipients: [entry.userId],
                title: `${nameOf(ctx.user)} added ${entry.kind === "training" ? "training" : "leave"} for you: ${leaveLabel(entry)}`,
                link: "/my-availability",
                reason: "it is your availability",
                inApp: true,
            });
        // Due work during the leave goes to each project's PMs, naming the tasks (M12.01).
        const projects = await this.repo.projectsOf(ctx.company.id, entry.userId);
        const plans = await this.plans.loadMany(projects.map((p) => p.id));
        let dueTasks = 0;
        for (const p of projects) {
            const due = dueDuringLeave(full, plans.get(p.id)?.items ?? []);
            if (!due.length) continue;
            dueTasks += due.length;
            const recipients = p.pmIds.filter((u) => u !== ctx.user.id && u !== entry.userId);
            if (recipients.length)
                await this.notifications.notify(sender(ctx), {
                    type: "leave_over_due_work",
                    recipients,
                    projectId: p.id,
                    title: `Someone on ${p.name} is away ${leaveLabel(entry)}; ${due.length} task${due.length > 1 ? "s are" : " is"} due then`,
                    body: due.map((d) => d.title).join(", "),
                    link: `/projects/${p.id}/plan?item=${due[0].id}`,
                    reason: "you lead this project",
                    inApp: true,
                    email: true,
                });
        }
        return ok({ id: saved.data.id, dueTasks });
    }

    removeLeave(leaveId: string) {
        return this.repo.removeLeave(leaveId);
    }

    canManagePerson(companyId: string, userId: string) {
        return this.repo.canManagePerson(companyId, userId);
    }

    availability(companyId: string, userIds?: string[]) {
        return this.repo.availability(companyId, userIds);
    }

    leave(companyId: string, opts?: { userIds?: string[]; from?: string; to?: string }) {
        return this.repo.leave(companyId, opts);
    }
}

export { readHealthSettings };
