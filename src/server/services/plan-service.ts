import { z } from "zod";
import { type ChangeOp, diffToOps, isNewId, newId, previewChange } from "@/server/domain/change";
import { type CompanyRecord, type PlanChangePolicy, WEEKDAYS, WorkspaceConfig, WorkspaceSettings } from "@/server/domain/company";
import type { PartValue, SummaryPartView } from "@/server/domain/documents";
import {
    type ApprovalCheck,
    type BaselineRecord,
    type PlanComparison,
    type PlanDependency,
    PlanGraph,
    type PlanItem,
    type PlanItemType,
    type PlanSnapshot,
    WorkCalendar,
    baselineChanges,
    comparePlans,
    fromDay,
    inPlan,
    isScheduled,
    samePlan,
    toDay,
} from "@/server/domain/plan";
import type { ProjectRecord } from "@/server/domain/project";
import type { AuthUser } from "@/server/domain/user";
import type { BaselineSummary, NewPlanItem, OwnerChoice, PlanDraft, PlanRepository, PlanRequirement, ProjectRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import { parseAIPlan } from "@/server/services/ai-plan-parser";
import type { AIService } from "@/server/services/ai-service";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
import type { NotificationEvent, NotificationSender } from "@/server/services/notification-service";

/* ----------------------------------- Inputs ----------------------------------- */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.");

export const planItemInputSchema = z.object({
    type: z.enum(["phase", "milestone", "deliverable", "task"]),
    parentId: z.string().uuid().nullable().default(null),
    title: z.string().trim().min(1, "Give it a name.").max(200, "Use 200 characters or fewer."),
    description: z.string().trim().max(4000).nullable().default(null),
    ownerId: z.string().uuid().nullable().default(null),
    startDate: isoDate.nullable().default(null),
    endDate: isoDate.nullable().default(null),
    status: z.enum(["not_started", "in_progress", "done", "blocked", "cancelled"]).default("not_started"),
    priority: z.enum(["high", "normal", "low"]).default("normal"),
    effortHours: z.number().min(0, "Use 0 or more hours.").max(10000, "Use 10,000 hours or fewer.").nullable().default(null),
    clientVisible: z.boolean().optional(),
    checklist: z
        .array(z.object({ text: z.string().trim().min(1).max(200), done: z.boolean() }))
        .max(50)
        .default([]),
    requirementIds: z.array(z.string().uuid()).max(100).default([]),
    /** Place it right after this item (inline add keeps the typing order). */
    afterId: z.string().uuid().nullable().optional(),
});
export type PlanItemInput = z.infer<typeof planItemInputSchema>;
export const planItemPatchSchema = planItemInputSchema.omit({ type: true, afterId: true }).partial();
export type PlanItemPatch = z.infer<typeof planItemPatchSchema>;

/** How the PM answered "this changes the agreed plan" (M07.07.S2). Undo is simply not saving. */
export const decisionSchema = z.discriminatedUnion("kind", [
    z.object({
        kind: z.literal("apply_now"),
        reason: z.string().trim().min(1, "Say why the plan changed.").max(2000),
        agreedByUser: z.string().uuid().nullable().default(null),
        agreedByName: z.string().trim().max(160).nullable().default(null),
        agreedHow: z.enum(["email", "call", "meeting", "other"], { message: "Pick how it was agreed." }),
        agreedOn: isoDate,
        attachmentPath: z.string().max(500).nullable().default(null),
    }),
    z.object({ kind: z.literal("change_request") }),
]);
export type BaselineDecision = z.infer<typeof decisionSchema>;

export const draftRequestSchema = z.object({
    documentIds: z.array(z.string().uuid()).max(50).nullable(),
    startDate: isoDate,
    detail: z.enum(["milestones", "tasks"]),
    mode: z.enum(["add", "replace"]),
});
export type DraftRequest = z.infer<typeof draftRequestSchema>;

/** What a plan change needs from the PM before it is saved. */
export type ChangeOutcome =
    | { saved: true; flagged: number; message?: string; version?: number }
    | { saved: false; changes: string[]; policy: PlanChangePolicy }
    /** Raise a change request: nothing saved; the request holds the edit (Spec C M11.01). */
    | { saved: false; changeRequestId: string; number: number };

/** Change control (Spec C M11): a plan edit raised as a change request. */
export interface PlanChangeCapture {
    captureFromPlan(ctx: Ctx, project: ProjectRecord, ops: ChangeOp[], lines: string[]): Promise<Result<{ id: string; number: number }>>;
}

/** How an applied change request was agreed, for its baseline (M11.05). */
export type ChangeApplyRecord = {
    changeRequestId: string;
    reason: string;
    agreedByUser: string | null;
    agreedByName: string | null;
    agreedHow: "email" | "call" | "meeting" | "other" | null;
    agreedOn: string | null;
    attachmentPath: string | null;
};

/** The project summary for chosen documents (DocumentService.summaryFor). */
export interface PlanSources {
    summaryFor(
        projectId: string,
        documentIds: readonly string[] | null,
    ): Promise<{
        parts: SummaryPartView[];
        documents: { id: string; title: string; outcome: string | null }[];
        chosenNotProject: boolean;
        readings: unknown[];
    }>;
}

/** Who gets told about a plan change: client users on the project (DocumentRepository.audience). */
export interface PlanAudience {
    audience(projectId: string): Promise<string[]>;
}

export interface PlanNotifier {
    notify(from: NotificationSender, event: NotificationEvent): Promise<unknown>;
}

/* ------------------------------------ View ------------------------------------ */

export type PlanView = {
    project: Pick<ProjectRecord, "id" | "name" | "startDate" | "endDate" | "status" | "kind">;
    /** Plan items and, while a draft is open, draft items (review "pending"). */
    items: PlanItem[];
    dependencies: { id: string; predecessorId: string; successorId: string; lagDays: number }[];
    phaseSpans: Record<string, { startDate: string | null; endDate: string | null }>;
    critical: string[];
    slack: Record<string, number>;
    flagged: string[];
    violations: { predecessorId: string; successorId: string }[];
    span: { start: string | null; end: string | null };
    workingDays: number[];
    holidays: string[];
    check: ApprovalCheck;
    baseline: (BaselineSummary & { bars: Record<string, { startDate: string; endDate: string }> }) | null;
    baselineCount: number;
    draft: (PlanDraft & { pending: number }) | null;
    changedSinceBaseline: boolean;
    planChanges: PlanChangePolicy;
    owners: OwnerChoice[];
    requirements: PlanRequirement[];
    sources: { id: string; title: string; outcome: string | null }[];
    canEdit: boolean;
    /** PMs and Admins approve and change the baseline; a Team Member with edit permission doesn't. */
    canApprove: boolean;
    aiAvailable: boolean;
    aiOffReason: string | null;
};

const DEFAULT_DURATION: Record<Exclude<PlanItemType, "phase">, number> = { task: 4, deliverable: 4, milestone: 0 };
const NOT_FOUND = "That item no longer exists. Refresh to see the latest plan.";
const CR_ONLY = "This project sends every baseline change through a change request. Choose Raise a change request, or Undo.";

type Ctx = { user: AuthUser; company: CompanyRecord };

/** Project planning (Spec B M07): build, dependencies, AI draft and review, approve, baselines and change control. */
export class PlanService {
    constructor(
        private readonly plans: PlanRepository,
        private readonly projects: Pick<ProjectRepository, "findById" | "setStatus">,
        private readonly sources: PlanSources,
        private readonly ai: AIService,
        private readonly history: ChangeHistoryService,
        private readonly notifications: PlanNotifier,
        private readonly audience: PlanAudience,
        /** Apply now also records a Decision in the log (Spec C M09.01). */
        private readonly decisions: {
            recordAppliedChange(
                ctx: Ctx,
                projectId: string,
                d: { changes: string[]; reason: string; agreedBy: string | null; agreedHow: string | null; agreedOn: string; version: number },
            ): Promise<void>;
        } | null = null,
        private readonly changeCapture: PlanChangeCapture | null = null,
    ) {}

    /** Working days from the workspace settings, as 0 (Mon) to 6 (Sun), and the company's holidays (M02.02). */
    static calendarFor(settings: unknown) {
        const days = WorkspaceSettings.fromStored(settings)
            .toJSON()
            .workingDays.map((d) => WEEKDAYS.indexOf(d));
        const holidays = (settings as { holidays?: unknown } | null)?.holidays;
        const list = Array.isArray(holidays) ? holidays.filter((h): h is string => typeof h === "string") : [];
        return { calendar: new WorkCalendar(days, list), workingDays: days, holidays: list };
    }

    static policy(project: ProjectRecord, settings: unknown): PlanChangePolicy {
        return project.planChanges ?? WorkspaceConfig.fromStored(settings).governance.planChanges ?? "pm_decides";
    }

    private sender({ user, company }: Ctx): NotificationSender {
        return { companyId: company.id, workspaceName: company.name, replyTo: user.email, actorId: user.id };
    }

    async view(projectId: string, company: CompanyRecord): Promise<PlanView | null> {
        const [project, canEdit, canApprove] = await Promise.all([
            this.projects.findById(projectId),
            this.plans.canEdit(projectId),
            this.plans.canApprove(projectId),
        ]);
        if (!project) return null;
        const [snapshot, baseline, baselines, draft, ai, owners, requirements, summary] = await Promise.all([
            this.plans.load(projectId),
            this.plans.latestBaseline(projectId),
            this.plans.baselines(projectId),
            canEdit ? this.plans.findDraft(projectId) : Promise.resolve(null),
            this.ai.status(project.companyId),
            this.plans.ownerChoices(projectId),
            this.plans.requirements(projectId),
            canEdit ? this.sources.summaryFor(projectId, null) : Promise.resolve(null),
        ]);
        const { calendar, workingDays, holidays } = PlanService.calendarFor(company.settings);
        const plan = inPlan(snapshot);
        const graph = new PlanGraph(plan.items, plan.dependencies, calendar);
        const analysis = graph.analyse();
        const phaseSpans: PlanView["phaseSpans"] = {};
        snapshot.items.filter((i) => i.type === "phase").forEach((p) => (phaseSpans[p.id] = new PlanGraph(snapshot.items, [], calendar).phaseSpan(p.id)));
        const pending = snapshot.items.filter((i) => i.review === "pending" && i.type !== "phase").length;
        const visible = canEdit ? snapshot : plan;
        const bars: Record<string, { startDate: string; endDate: string }> = {};
        baseline?.snapshot.items.forEach((i) => isScheduled(i) && (bars[i.id] = { startDate: i.startDate, endDate: i.endDate }));
        return {
            project: { id: project.id, name: project.name, startDate: project.startDate, endDate: project.endDate, status: project.status, kind: project.kind },
            items: visible.items,
            dependencies: visible.dependencies.map((d) => ({ id: d.id, predecessorId: d.predecessorId, successorId: d.successorId, lagDays: d.lagDays ?? 0 })),
            phaseSpans,
            critical: [...analysis.critical],
            slack: Object.fromEntries(analysis.slack),
            flagged: graph.flagged(),
            violations: analysis.violations.map((v) => ({ predecessorId: v.predecessorId, successorId: v.successorId })),
            span: { start: analysis.start, end: analysis.end },
            workingDays,
            holidays,
            check: graph.approvalCheck(project, requirements, pending),
            baseline: baseline ? ({ ...baseline, snapshot: undefined, bars } as PlanView["baseline"]) : null,
            baselineCount: baselines.length,
            draft: draft ? { ...draft, pending } : null,
            changedSinceBaseline: baseline ? !samePlan(plan, inPlan(baseline.snapshot)) : false,
            planChanges: PlanService.policy(project, company.settings),
            owners,
            requirements,
            sources: summary?.documents ?? [],
            canEdit,
            canApprove,
            aiAvailable: ai.available,
            aiOffReason: ai.available ? null : ai.reason,
        };
    }

    /* --------------------------- Saving with change control --------------------------- */

    /**
     * Every plan change passes here. Before approval, or when the change is a free edit, it is
     * saved at once. When it would change the agreed plan (M07.07.S2), nothing is saved until the
     * PM chooses: Apply now (saved, baseline v+1 with the record, client users informed) or a
     * change request (Spec C). Undo is simply not calling again.
     */
    private async commit(
        ctx: Ctx,
        project: ProjectRecord,
        current: PlanSnapshot,
        proposed: PlanSnapshot,
        decision: BaselineDecision | null,
        write: () => Promise<Result<unknown>>,
    ): Promise<Result<ChangeOutcome>> {
        const baseline = await this.plans.latestBaseline(project.id);
        const { calendar } = PlanService.calendarFor(ctx.company.settings);
        const changes = baseline ? baselineChanges(inPlan(current), inPlan(proposed), calendar) : [];
        const policy = PlanService.policy(project, ctx.company.settings);
        if (changes.length && !(await this.plans.canApprove(project.id)))
            return fail("needs_pm", `This changes the agreed plan (${changes.join("; ")}). Ask the project's PM to make it.`);
        if (changes.length && !decision) return ok({ saved: false, changes, policy });
        if (changes.length && decision?.kind === "change_request") {
            if (!this.changeCapture) return fail("unavailable", "Change requests aren't available here. Choose Apply now or Undo.");
            const raised = await this.changeCapture.captureFromPlan(ctx, project, diffToOps(inPlan(current), inPlan(proposed)), changes);
            if (!raised.ok) return raised as Result<never>;
            return ok({ saved: false, changeRequestId: raised.data.id, number: raised.data.number });
        }
        if (changes.length && policy === "change_request") return fail("change_request_only", CR_ONLY);

        const written = await write();
        if (!written.ok) return written as Result<never>;
        const flagged = await this.flaggedCount(project.id, calendar);
        if (!changes.length || decision?.kind !== "apply_now") return ok({ saved: true, flagged });

        // Apply now: baseline v+1 with what changed, why, who agreed, how and when.
        const after = inPlan(await this.plans.load(project.id));
        const { kind: _k, ...record } = decision;
        const saved = await this.plans.saveBaseline(project.id, "apply_now", after, { ...record, changes } satisfies Partial<BaselineRecord>);
        if (!saved.ok) return fail(saved.error.code, `The change is saved, but the new baseline isn't: ${saved.error.message}`);
        await this.history.recordEvent(
            { companyId: project.companyId, projectId: project.id, changedBy: ctx.user.id },
            "plan",
            project.id,
            "baseline_changed",
            {
                version: saved.data.version,
                changes,
                reason: record.reason,
                agreedBy: record.agreedByName ?? record.agreedByUser,
                agreedHow: record.agreedHow,
                agreedOn: record.agreedOn,
                applied: "Applied by PM, agreed outside Hourswise",
            },
        );
        await this.decisions
            ?.recordAppliedChange(ctx, project.id, {
                changes,
                reason: record.reason,
                agreedBy: record.agreedByName ?? null,
                agreedHow: record.agreedHow ?? null,
                agreedOn: record.agreedOn,
                version: saved.data.version,
            })
            .catch(() => undefined);
        const clients = await this.audience.audience(project.id);
        if (clients.length) {
            await this.notifications.notify(this.sender(ctx), {
                type: "plan_changed",
                recipients: clients,
                projectId: project.id,
                title: `The plan for ${project.name} changed`,
                body: `${changes.join(". ")}. ${record.reason}`,
                link: `/projects/${project.id}/plan`,
                reason: "you are a client contact on this project",
                inApp: true,
                email: true,
            });
        }
        return ok({
            saved: true,
            flagged,
            version: saved.data.version,
            message: `Saved as baseline v${saved.data.version}. ${clients.length ? "Client users on the project were informed." : "There are no client users on the project to inform yet."}`,
        });
    }

    private async flaggedCount(projectId: string, calendar: WorkCalendar) {
        const plan = inPlan(await this.plans.load(projectId));
        return new PlanGraph(plan.items, plan.dependencies, calendar).flagged().length;
    }

    private async context(projectId: string) {
        const [project, current] = await Promise.all([this.projects.findById(projectId), this.plans.load(projectId)]);
        return project ? { project, current } : null;
    }

    /* ----------------------------------- Items ----------------------------------- */

    async addItem(
        ctx: Ctx,
        projectId: string,
        input: PlanItemInput,
        decision: BaselineDecision | null = null,
    ): Promise<Result<ChangeOutcome & { id?: string }>> {
        const found = await this.context(projectId);
        if (!found) return fail("not_found", "We couldn't find that project.");
        const { project, current } = found;
        const parent = input.parentId ? current.items.find((i) => i.id === input.parentId) : null;
        if (input.type === "phase" && input.parentId) return fail("invalid", "Phases can't sit inside other items.");
        if (input.type !== "phase" && parent?.type !== "phase") return fail("invalid", "Put it inside a phase.");

        const { calendar } = PlanService.calendarFor(ctx.company.settings);
        let { startDate, endDate } = input;
        if (input.type !== "phase" && (!startDate || !endDate)) {
            // Start after the item it follows, or the last item in the phase, on a working day.
            const after = input.afterId ? current.items.find((i) => i.id === input.afterId) : null;
            const siblings = current.items.filter((i) => i.parentId === input.parentId && isScheduled(i));
            const anchor =
                after && isScheduled(after)
                    ? toDay(after.endDate) + 1
                    : siblings.length
                      ? Math.max(...siblings.map((i) => toDay(i.endDate!))) + 1
                      : project.startDate
                        ? toDay(project.startDate)
                        : toDay(new Date().toISOString().slice(0, 10));
            const start = calendar.nextWorkingDay(anchor);
            startDate = startDate ?? fromDay(start);
            endDate = endDate ?? fromDay(calendar.addWorkingDays(toDay(startDate), DEFAULT_DURATION[input.type]));
        }
        if (input.type === "milestone") endDate = startDate;
        if (startDate && endDate && endDate < startDate)
            return fail("invalid", "The end date is before the start date.", { endDate: "The end date is before the start date." });

        // Position: right after `afterId` (typing order), else at the end of its phase.
        const sameLevel = current.items
            .filter((i) => i.parentId === input.parentId && (input.type === "phase") === (i.type === "phase"))
            .sort((a, b) => a.sortOrder - b.sortOrder);
        const afterIndex = input.afterId ? sameLevel.findIndex((i) => i.id === input.afterId) : -1;
        const order = afterIndex >= 0 ? sameLevel[afterIndex].sortOrder + 1 : (sameLevel.at(-1)?.sortOrder ?? 0) + 1;
        const bump = afterIndex >= 0 ? sameLevel.slice(afterIndex + 1).map((i, n) => ({ id: i.id, parentId: i.parentId, sortOrder: order + 1 + n })) : [];
        const item: NewPlanItem = {
            percentComplete: null,
            parentId: input.parentId,
            type: input.type,
            title: input.title,
            description: input.description,
            ownerId: input.type === "phase" ? null : input.ownerId,
            ownerRole: null,
            sourceRequirement: null,
            startDate: input.type === "phase" ? null : startDate,
            endDate: input.type === "phase" ? null : endDate,
            sortOrder: order,
            createdByAi: false,
            status: input.status,
            priority: input.priority,
            effortHours: input.type === "task" ? input.effortHours : null,
            clientVisible: input.clientVisible ?? input.type !== "task",
            checklist: input.checklist,
            basis: "manual",
            review: null,
            assumptionRefs: [],
            requirementIds: input.type === "deliverable" || input.type === "task" ? input.requirementIds : [],
        };
        const proposed = { ...current, items: [...current.items, { ...item, id: "new" }] };
        let newId: string | undefined;
        const r = await this.commit(ctx, project, current, proposed, decision, async () => {
            if (bump.length) await this.plans.moveItems(bump);
            const added = await this.plans.addItems(projectId, project.companyId, [{ ...item, key: "new" }]);
            if (!added.ok) return added;
            newId = added.data.get("new");
            if (item.ownerId && item.ownerId !== ctx.user.id) await this.notifyOwner(ctx, project, newId!, item.title, item.ownerId);
            return ok(null);
        });
        return r.ok ? ok({ ...r.data, id: newId }) : r;
    }

    async updateItem(
        ctx: Ctx,
        projectId: string,
        itemId: string,
        patch: PlanItemPatch,
        decision: BaselineDecision | null = null,
    ): Promise<Result<ChangeOutcome>> {
        const found = await this.context(projectId);
        if (!found) return fail("not_found", "We couldn't find that project.");
        const { project, current } = found;
        const before = current.items.find((i) => i.id === itemId);
        if (!before) return fail("not_found", NOT_FOUND);
        const start = patch.startDate !== undefined ? patch.startDate : before.startDate;
        let end = patch.endDate !== undefined ? patch.endDate : before.endDate;
        if (before.type === "milestone") end = start;
        // End before start: a field message, and the item keeps its dates (M07.01 edge case).
        if (start && end && end < start)
            return fail("invalid", "The end date is before the start date.", { endDate: "The end date is before the start date." });
        if (patch.ownerId && before.type === "phase") return fail("invalid", "Phases don't have owners. Assign the work inside them.");

        const { requirementIds, ...fields } = patch;
        const changes: Partial<NewPlanItem> = { ...fields };
        if (before.type !== "phase" && (patch.startDate !== undefined || patch.endDate !== undefined))
            Object.assign(changes, { startDate: start, endDate: end });
        if (patch.ownerId !== undefined && patch.ownerId) changes.ownerRole = null;
        if (before.type !== "task") delete changes.effortHours;
        const after: PlanItem = { ...before, ...changes, requirementIds: requirementIds ?? before.requirementIds };
        const proposed = { ...current, items: current.items.map((i) => (i.id === itemId ? after : i)) };

        return this.commit(ctx, project, current, proposed, decision, async () => {
            const saved = await this.plans.updateItem(itemId, changes);
            if (!saved.ok) return saved;
            if (requirementIds) {
                const linked = await this.plans.setRequirementLinks(projectId, project.companyId, itemId, requirementIds);
                if (!linked.ok) return linked;
            }
            await this.history.recordPatch(
                { companyId: project.companyId, projectId, changedBy: ctx.user.id },
                "plan_item",
                itemId,
                before as unknown as Record<string, unknown>,
                { ...changes, ...(requirementIds && { requirementIds }) },
            );
            if (patch.ownerId && patch.ownerId !== before.ownerId && patch.ownerId !== ctx.user.id)
                await this.notifyOwner(ctx, project, itemId, after.title, patch.ownerId);
            return ok(null);
        });
    }

    /**
     * One-Click Reassignment (Spec C M09.03): moves one or several items to another project member in one save.
     * Both the previous and the new owner are told; change history keeps every owner.
     */
    async reassign(ctx: Ctx, projectId: string, itemIds: string[], toUserId: string, note: string | null): Promise<Result<{ moved: number }>> {
        const found = await this.context(projectId);
        if (!found) return fail("not_found", "We couldn't find that project.");
        const { project, current } = found;
        const ids = new Set(itemIds);
        const items = current.items.filter((i) => ids.has(i.id) && i.type !== "phase" && i.ownerId !== toUserId);
        if (!items.length) return fail("invalid", "Those items already belong to that person.");
        const owners = await this.plans.ownerChoices(projectId);
        const to = owners.find((o) => o.userId === toUserId);
        if (!to) return fail("invalid", "Pick someone on this project's team.");
        const proposed = {
            ...current,
            items: current.items.map((i) => (ids.has(i.id) && i.type !== "phase" ? { ...i, ownerId: toUserId, ownerRole: null } : i)),
        };
        const text = note?.trim().slice(0, 500) || null;
        const saved = await this.commit(ctx, project, current, proposed, null, async () => {
            for (const i of items) {
                const r = await this.plans.updateItem(i.id, { ownerId: toUserId, ownerRole: null });
                if (!r.ok) return r;
                await this.history.recordPatch(
                    { companyId: project.companyId, projectId, changedBy: ctx.user.id },
                    "plan_item",
                    i.id,
                    { ownerId: i.ownerId },
                    { ownerId: toUserId },
                );
            }
            return ok(null);
        });
        if (!saved.ok) return saved;
        const actor = ctx.user.fullName ?? ctx.user.email;
        const titles = items.map((i) => `"${i.title}"`).join(", ");
        if (toUserId !== ctx.user.id)
            await this.notifications.notify(this.sender(ctx), {
                type: "plan_assigned",
                recipients: [toUserId],
                projectId,
                title: items.length === 1 ? `${actor} assigned you ${titles}` : `${actor} assigned you ${items.length} items`,
                body: [items.length > 1 ? titles : null, `On ${project.name}.`, text].filter(Boolean).join(" "),
                link: `/projects/${projectId}/plan?item=${items[0].id}`,
                reason: "you were assigned work on this project",
                inApp: true,
                email: true,
            });
        const byPrevious = new Map<string, typeof items>();
        for (const i of items) if (i.ownerId && i.ownerId !== ctx.user.id) (byPrevious.get(i.ownerId) ?? byPrevious.set(i.ownerId, []).get(i.ownerId)!).push(i);
        for (const [prev, list] of byPrevious)
            await this.notifications.notify(this.sender(ctx), {
                type: "plan_reassigned",
                recipients: [prev],
                projectId,
                title: `${actor} moved ${list.length === 1 ? `"${list[0].title}"` : `${list.length} of your items`} to ${to.name}`,
                body: [`On ${project.name}.`, text].filter(Boolean).join(" "),
                link: `/projects/${projectId}/plan`,
                reason: "you owned this work",
                inApp: true,
                email: false,
            });
        return ok({ moved: items.length });
    }

    /** M07.06: a new owner sees the item in My work and gets a notification. */
    private async notifyOwner(ctx: Ctx, project: ProjectRecord, itemId: string, title: string, ownerId: string) {
        await this.notifications.notify(this.sender(ctx), {
            type: "plan_assigned",
            recipients: [ownerId],
            projectId: project.id,
            title: `${ctx.user.fullName ?? ctx.user.email} assigned you "${title}"`,
            body: `On ${project.name}.`,
            link: `/projects/${project.id}/plan?item=${itemId}`,
            reason: "you were assigned work on this project",
            inApp: true,
            email: true,
        });
    }

    /**
     * Reorder within a phase or move to another phase (M07.01). The item keeps its dates.
     * `index` is its new position among the target's children (phases: among phases).
     */
    async moveItem(ctx: Ctx, projectId: string, itemId: string, target: { parentId: string | null; index: number }): Promise<Result<ChangeOutcome>> {
        const found = await this.context(projectId);
        if (!found) return fail("not_found", "We couldn't find that project.");
        const { project, current } = found;
        const item = current.items.find((i) => i.id === itemId);
        if (!item) return fail("not_found", NOT_FOUND);
        const isPhase = item.type === "phase";
        if (isPhase && target.parentId) return fail("invalid", "Phases can't sit inside other items.");
        if (!isPhase && current.items.find((i) => i.id === target.parentId)?.type !== "phase") return fail("invalid", "Move it into a phase.");
        const siblings = current.items
            .filter((i) => i.id !== itemId && i.parentId === target.parentId && (i.type === "phase") === isPhase)
            .sort((a, b) => a.sortOrder - b.sortOrder);
        siblings.splice(Math.max(0, Math.min(target.index, siblings.length)), 0, item);
        const moves = siblings.map((i, n) => ({ id: i.id, parentId: target.parentId, sortOrder: n + 1 }));
        const proposed = { ...current, items: current.items.map((i) => (i.id === itemId ? { ...i, parentId: target.parentId } : i)) };
        return this.commit(ctx, project, current, proposed, null, async () => {
            const r = await this.plans.moveItems(moves);
            if (r.ok && item.parentId !== target.parentId)
                await this.history.recordPatch(
                    { companyId: project.companyId, projectId, changedBy: ctx.user.id },
                    "plan_item",
                    itemId,
                    { parentId: item.parentId },
                    { parentId: target.parentId },
                );
            return r;
        });
    }

    /**
     * Delete an item. A phase with items asks first (M07.01): move them to another phase,
     * or delete them with it (`children: "delete"`).
     */
    async deleteItem(
        ctx: Ctx,
        projectId: string,
        itemId: string,
        children: { moveTo: string } | "delete" | null = null,
        decision: BaselineDecision | null = null,
    ): Promise<Result<ChangeOutcome & { childCount?: number }>> {
        const found = await this.context(projectId);
        if (!found) return fail("not_found", "We couldn't find that project.");
        const { project, current } = found;
        const item = current.items.find((i) => i.id === itemId);
        if (!item) return ok({ saved: true, flagged: 0 });
        const kids = current.items.filter((i) => i.parentId === itemId);
        if (kids.length && !children)
            return fail("has_items", `${item.title} has ${kids.length} item${kids.length > 1 ? "s" : ""}. Move them to another phase, or delete them with it.`);
        const moveTo = children && children !== "delete" ? current.items.find((i) => i.id === children.moveTo && i.type === "phase" && i.id !== itemId) : null;
        if (children && children !== "delete" && !moveTo) return fail("invalid", "Pick another phase to move the items to.");
        const gone = new Set([itemId, ...(children === "delete" ? kids.map((k) => k.id) : [])]);
        const proposed = {
            items: current.items.filter((i) => !gone.has(i.id)).map((i) => (moveTo && i.parentId === itemId ? { ...i, parentId: moveTo.id } : i)),
            dependencies: current.dependencies.filter((d) => !gone.has(d.predecessorId) && !gone.has(d.successorId)),
        };
        return this.commit(ctx, project, current, proposed, decision, async () => {
            if (moveTo) {
                const last = current.items.filter((i) => i.parentId === moveTo.id).reduce((m, i) => Math.max(m, i.sortOrder), 0);
                const moved = await this.plans.moveItems(kids.map((k, n) => ({ id: k.id, parentId: moveTo.id, sortOrder: last + n + 1 })));
                if (!moved.ok) return moved;
            }
            const r = await this.plans.deleteItems([...gone]);
            if (r.ok)
                await this.history.recordEvent({ companyId: project.companyId, projectId, changedBy: ctx.user.id }, "plan_item", itemId, "deleted", {
                    title: item.title,
                    type: item.type,
                    with: gone.size - 1,
                });
            return r;
        });
    }

    /* -------------------------------- Dependencies -------------------------------- */

    async addDependency(ctx: Ctx, projectId: string, predecessorId: string, successorId: string, lagDays = 0): Promise<Result<ChangeOutcome>> {
        const found = await this.context(projectId);
        if (!found) return fail("not_found", "We couldn't find that project.");
        const { project, current } = found;
        const graph = new PlanGraph(current.items, current.dependencies);
        const pred = graph.get(predecessorId);
        const succ = graph.get(successorId);
        if (!pred || !succ) return fail("not_found", "We couldn't find one of those items.");
        if (pred.type === "phase" || succ.type === "phase") return fail("invalid", "Link tasks, milestones or deliverables, not whole phases.");
        if (graph.wouldCreateCycle(predecessorId, successorId)) return fail("cycle", graph.loopMessage(predecessorId));
        const lag = Math.max(0, Math.min(250, Math.round(lagDays)));
        // A new link moves nothing (M07.02): a successor that now starts too early is flagged.
        return this.commit(ctx, project, current, current, null, () => this.plans.addDependency(projectId, project.companyId, predecessorId, successorId, lag));
    }

    async setLag(ctx: Ctx, projectId: string, predecessorId: string, successorId: string, lagDays: number): Promise<Result<ChangeOutcome>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const r = await this.plans.setLag(predecessorId, successorId, Math.max(0, Math.min(250, Math.round(lagDays))));
        if (!r.ok) return r;
        return ok({ saved: true, flagged: await this.flaggedCount(projectId, PlanService.calendarFor(ctx.company.settings).calendar) });
    }

    async removeDependency(_ctx: Ctx, projectId: string, predecessorId: string, successorId: string): Promise<Result<null>> {
        if (!(await this.projects.findById(projectId))) return fail("not_found", "We couldn't find that project.");
        return this.plans.removeDependency(predecessorId, successorId);
    }

    /** Shift dependents (M07.02): flagged items, and what depends on them, move later in one go. */
    async shiftDependents(
        ctx: Ctx,
        projectId: string,
        fromId: string | null,
        decision: BaselineDecision | null = null,
    ): Promise<Result<ChangeOutcome & { shifted?: number }>> {
        const found = await this.context(projectId);
        if (!found) return fail("not_found", "We couldn't find that project.");
        const { project, current } = found;
        const { calendar } = PlanService.calendarFor(ctx.company.settings);
        const plan = inPlan(current);
        const changes = new PlanGraph(plan.items, plan.dependencies, calendar).shiftDependents(fromId ?? undefined);
        if (!changes.length) return ok({ saved: true, flagged: 0, shifted: 0, message: "Everything already starts after the work it waits on." });
        const byId = new Map(changes.map((c) => [c.id, c]));
        const proposed = { ...current, items: current.items.map((i) => (byId.has(i.id) ? { ...i, ...byId.get(i.id)! } : i)) };
        const r = await this.commit(ctx, project, current, proposed, decision, async () => {
            const saved = await this.plans.updateDates(changes);
            if (saved.ok)
                await this.history.recordEvent({ companyId: project.companyId, projectId, changedBy: ctx.user.id }, "plan", projectId, "dependents_shifted", {
                    items: changes.length,
                });
            return saved;
        });
        if (!r.ok || !r.data.saved) return r;
        return ok({
            ...r.data,
            shifted: changes.length,
            message: r.data.message ?? `Moved ${changes.length} item${changes.length > 1 ? "s" : ""} later to keep the order of work.`,
        });
    }

    /* ------------------------------ AI draft (M07.05) ------------------------------ */

    /**
     * Drafts a plan from what Hourswise already understood (the project summary of the chosen
     * documents), never reading a document again. Draft items are saved beside the current plan
     * with review "pending"; nothing joins the plan until the PM finishes the review.
     */
    async draft(
        ctx: Ctx,
        projectId: string,
        request: DraftRequest,
        typical = false,
    ): Promise<Result<{ items: number; suggested: number; warnings: string[]; partial: string[] }>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const status = await this.ai.status(project.companyId);
        if (!status.available)
            return fail("ai_unavailable", `${status.message.replace(/ You can continue manually\.$/, "")} Plan manually instead; nothing you typed is lost.`);

        const summary = typical ? null : await this.sources.summaryFor(projectId, request.documentIds);
        if (summary?.chosenNotProject) return fail("not_project", "These documents don't describe a project. Start from a typical plan, or plan manually?");
        const grounded = Boolean(summary && summary.parts.some((p) => p.value));
        const [requirements, owners] = await Promise.all([this.plans.requirements(projectId), this.plans.ownerChoices(projectId)]);
        const { calendar, holidays } = PlanService.calendarFor(ctx.company.settings);
        const startDay = calendar.nextWorkingDay(toDay(request.startDate));
        const endDay = project.endDate ? toDay(project.endDate) : null;
        const available = endDay && endDay > startDay ? calendar.index(endDay) - calendar.index(startDay) + 1 : null;
        const tasks = request.detail === "tasks";

        const asText = (v: PartValue | null) => (!v ? "" : v.kind === "text" ? v.text : v.items.map((i) => `- ${i.text}`).join("\n"));
        const material = (summary?.parts ?? [])
            .filter((p) => p.value && p.part !== "budget" && p.part !== "people")
            .map((p) => `${p.part.toUpperCase()}${p.checkedByPm ? " (checked by the PM)" : ""}:\n${asText(p.value)}`)
            .join("\n\n");

        const result = await this.ai.askJSON(
            { companyId: project.companyId, userId: ctx.user.id, feature: "plan_draft", inputRef: project.id, projectId: project.id },
            {
                system: [
                    "You are an experienced delivery manager drafting a project plan for Hourswise, a tool for project managers. The PM reviews every item before it counts.",
                    tasks
                        ? "Group work into 3 to 7 phases in delivery order, with milestones, deliverables and tasks: about 4 to 8 items per phase and no more than 45 items in total. Merge tiny steps."
                        : "Return only phases and milestones: 3 to 7 phases in delivery order, each with 1 to 3 milestones such as sign offs and launches. No tasks or deliverables.",
                    grounded
                        ? "Use the project summary. For each item that delivers something in it, set basis to document and put the requirement code (like R03) or the summary line in source (under 20 words). Where the summary is silent but a project like this needs the work (kickoff, QA, client review, launch), set basis to suggested and source to null."
                        : "There is no project summary, so propose a typical plan for a project like this one. Every item has basis suggested and source null.",
                    `The plan starts on ${fromDay(startDay)}, working day 0. Timing is in whole working days from that day: start (0 or more) and duration (milestones 0). Weekends and holidays are already excluded.`,
                    available ? `The project has ${available} working days; fit the plan within them if you can.` : "Estimate realistic durations.",
                    "Give each item a short unique key like d1. dependsOn lists keys of items that must finish first; only real dependencies.",
                    "ownerRole is a role such as Designer or Developer, never a person's name.",
                    "assumptions: up to 5 short plain sentences without dashes about what you assumed because the summary didn't say. Each item lists in assumptionRefs the positions (0 based) of the assumptions it depends on.",
                    "Think briefly. Spend most of your effort on the plan.",
                ].join(" "),
                prompt: [
                    `Project: ${project.name}`,
                    project.kind === "internal" ? "Internal project" : project.clientName ? `Client: ${project.clientName}` : "",
                    `Start date: ${fromDay(startDay)}${project.endDate ? `. Project end date: ${project.endDate}` : ""}`,
                    owners.length
                        ? `Team roles available: ${[...new Set(owners.map((o) => (o.role === "pm" ? "Project manager" : "Team member")))].join(", ")}`
                        : "",
                    requirements.length ? `REQUIREMENTS:\n${requirements.map((r) => `${r.code}: ${r.statement}`).join("\n")}` : "",
                    material ? `PROJECT SUMMARY:\n${material}` : "",
                    'Return {"phases":[{"title":"","items":[{"key":"d1","type":"task","title":"","basis":"document","source":"R03","start":0,"duration":3,"ownerRole":"","dependsOn":[],"assumptionRefs":[]}]}],"assumptions":[]}',
                ]
                    .filter(Boolean)
                    .join("\n\n"),
                schema: z.unknown(),
                maxTokens: 24000,
                timeoutMs: 240_000,
            },
        );
        if (!result.ok) return fail("ai_unavailable", result.message);
        const plan = parseAIPlan(result.data);
        if (!plan) return fail("ai_unavailable", "AI returned something we couldn't use. You can retry or plan manually.");

        // Build the draft items. Every date is worked out here from the confirmed start, so none can start before it.
        const codes = new Map(requirements.map((r) => [r.code.toUpperCase(), r.id]));
        const items: (NewPlanItem & { key: string })[] = [];
        const keyOf = new Map<string, string>();
        const existing = await this.plans.load(projectId);
        let order = existing.items.reduce((m, i) => Math.max(m, i.sortOrder), 0) + 1;
        let lastEnd = startDay;
        const partial: string[] = plan.dropped
            ? [`${plan.dropped} item${plan.dropped > 1 ? "s" : ""} came back without a name and ${plan.dropped > 1 ? "were" : "was"} left out.`]
            : [];
        plan.phases.forEach((phase, p) => {
            const phaseKey = `phase-${p}`;
            items.push({ ...draftItem("phase", phase.title, order++), key: phaseKey });
            for (const it of phase.items) {
                if (!tasks && it.type !== "milestone") continue;
                const key = `item-${it.key}`;
                keyOf.set(it.key, key);
                const start = calendar.addWorkingDays(startDay, it.startOffsetWorkdays);
                const end = it.type === "milestone" ? start : calendar.addWorkingDays(start, Math.max(0, it.durationWorkdays - 1));
                lastEnd = Math.max(lastEnd, end);
                // Without a summary nothing can come from documents, whatever AI says.
                const source = grounded ? it.sourceRequirement : null;
                const code = source?.match(/\bR\d{2,}\b/i)?.[0]?.toUpperCase();
                items.push({
                    ...draftItem(it.type, it.title, order++),
                    key,
                    parentId: phaseKey,
                    ownerRole: it.ownerRole,
                    sourceRequirement: source,
                    startDate: fromDay(start),
                    endDate: fromDay(end),
                    basis: source ? "document" : "suggested",
                    assumptionRefs: it.assumptionRefs.filter((n) => n >= 0 && n < plan.assumptions.length),
                    requirementIds: code && codes.has(code) ? [codes.get(code)!] : [],
                });
            }
        });
        const work = items.filter((i) => i.type !== "phase");
        if (!work.length) return fail("ai_unavailable", "AI returned no usable items. You can retry or plan manually.");
        if (!grounded)
            plan.assumptions.unshift(
                typical || !summary
                    ? "This is a typical plan for this kind of project. Every item is Suggested."
                    : "Nothing in the chosen documents described the work, so every item is Suggested.",
            );
        const warnings: string[] = [];
        if (endDay && lastEnd > endDay) {
            const over = calendar.index(lastEnd) - calendar.index(endDay);
            warnings.push(`This draft ends ${fromDay(lastEnd)}, ${over} working day${over > 1 ? "s" : ""} after the project end date.`);
        }

        // Replace a previous draft that wasn't finished; the current plan stays untouched.
        await this.plans.deleteItems(existing.items.filter((i) => i.review === "pending").map((i) => i.id));
        const saved = await this.plans.addItems(projectId, project.companyId, items);
        if (!saved.ok) return saved;
        const ids = saved.data;
        const nodes = [...ids.values()].map((id) => ({ id }) as PlanItem);
        const links: PlanDependency[] = [];
        for (const phase of plan.phases)
            for (const it of phase.items) {
                const succ = ids.get(keyOf.get(it.key) ?? "");
                for (const dep of it.dependsOn) {
                    const pred = ids.get(keyOf.get(dep) ?? "");
                    if (!pred || !succ || new PlanGraph(nodes, links).wouldCreateCycle(pred, succ)) continue;
                    links.push({ id: `${pred}>${succ}`, predecessorId: pred, successorId: succ });
                }
            }
        await Promise.all(links.map((l) => this.plans.addDependency(projectId, project.companyId, l.predecessorId, l.successorId)));
        const drafted = await this.plans.saveDraft(projectId, project.companyId, ctx.user.id, {
            assumptions: plan.assumptions.slice(0, 8),
            mode: request.mode,
            detail: request.detail,
            partial,
            warnings,
        });
        if (!drafted.ok) return drafted;
        return ok({ items: work.length, suggested: work.filter((i) => i.basis === "suggested").length, warnings, partial });
    }

    /** Keep or Remove draft items (M07.05.S2). `null` clears the decision. */
    async decide(projectId: string, itemIds: string[], decision: "keep" | "remove" | null): Promise<Result<null>> {
        const draft = await this.plans.findDraft(projectId);
        if (!draft) return fail("no_draft", "There's no draft to review. Refresh to see the latest plan.");
        const snapshot = await this.plans.load(projectId);
        const pending = new Map(snapshot.items.filter((i) => i.review === "pending").map((i) => [i.id, i]));
        const decisions = { ...draft.decisions };
        for (const id of itemIds) {
            if (!pending.has(id)) continue;
            // A phase decision covers its items.
            const targets = [id, ...(pending.get(id)!.type === "phase" ? [...pending.values()].filter((i) => i.parentId === id).map((i) => i.id) : [])];
            for (const t of targets) decision ? (decisions[t] = decision) : delete decisions[t];
            // Keeping an item keeps its phase.
            const parent = pending.get(id)!.parentId;
            if (decision === "keep" && parent && pending.has(parent)) decisions[parent] = "keep";
        }
        return this.plans.updateDraft(projectId, { decisions });
    }

    async keepAll(projectId: string): Promise<Result<null>> {
        const snapshot = await this.plans.load(projectId);
        return this.decide(
            projectId,
            snapshot.items.filter((i) => i.review === "pending").map((i) => i.id),
            "keep",
        );
    }

    async markAssumption(projectId: string, index: number, state: "accepted" | "wrong" | null): Promise<Result<null>> {
        const draft = await this.plans.findDraft(projectId);
        if (!draft) return fail("no_draft", "There's no draft to review.");
        const assumptionStates = { ...draft.assumptionStates };
        state ? (assumptionStates[String(index)] = state) : delete assumptionStates[String(index)];
        return this.plans.updateDraft(projectId, { assumptionStates });
    }

    /** What Finish review would do, for its confirmation. */
    async reviewCounts(projectId: string) {
        const [draft, snapshot] = await Promise.all([this.plans.findDraft(projectId), this.plans.load(projectId)]);
        const pending = snapshot.items.filter((i) => i.review === "pending" && i.type !== "phase");
        const kept = pending.filter((i) => draft?.decisions[i.id] === "keep").length;
        return {
            kept,
            discarded: pending.length - kept,
            replaced: draft?.mode === "replace" ? snapshot.items.filter((i) => i.review === null && i.type !== "phase").length : 0,
        };
    }

    /**
     * Finish review: kept items join the plan; removed and unreviewed items are discarded.
     * In Replace mode the previous plan is removed. A plan with a baseline goes through change control.
     */
    async finishReview(
        ctx: Ctx,
        projectId: string,
        decision: BaselineDecision | null = null,
    ): Promise<Result<ChangeOutcome & { kept?: number; discarded?: number }>> {
        const found = await this.context(projectId);
        const draft = await this.plans.findDraft(projectId);
        if (!found || !draft) return fail("no_draft", "There's no draft to review. Refresh to see the latest plan.");
        const { project, current } = found;
        const pending = current.items.filter((i) => i.review === "pending");
        const keep = new Set(pending.filter((i) => draft.decisions[i.id] === "keep").map((i) => i.id));
        // A kept item needs its phase.
        pending.forEach((i) => keep.has(i.id) && i.parentId && pending.some((p) => p.id === i.parentId) && keep.add(i.parentId));
        const discard = pending.filter((i) => !keep.has(i.id)).map((i) => i.id);
        const replaced = draft.mode === "replace" ? current.items.filter((i) => i.review === null).map((i) => i.id) : [];
        const gone = new Set([...discard, ...replaced]);
        const proposed: PlanSnapshot = {
            items: current.items.filter((i) => !gone.has(i.id)).map((i) => (keep.has(i.id) ? { ...i, review: null } : i)),
            dependencies: current.dependencies.filter((d) => !gone.has(d.predecessorId) && !gone.has(d.successorId)),
        };
        const keptWork = [...keep].filter((id) => pending.find((p) => p.id === id)?.type !== "phase").length;
        const r = await this.commit(ctx, project, current, proposed, decision, async () => {
            const deleted = await this.plans.deleteItems([...gone]);
            if (!deleted.ok) return deleted;
            const results = await Promise.all([...keep].map((id) => this.plans.updateItem(id, { review: null })));
            if (results.some((x) => !x.ok)) return fail("save_failed", "We couldn't save the review. Please try again.");
            await this.plans.deleteDraft(projectId);
            await this.history.recordEvent(
                { companyId: project.companyId, projectId, changedBy: ctx.user.id, viaAi: true },
                "plan",
                projectId,
                "draft_reviewed",
                { kept: keptWork, discarded: discard.length, replaced: replaced.length },
            );
            return ok(null);
        });
        if (!r.ok || !r.data.saved) return r;
        return ok({ ...r.data, kept: keptWork, discarded: pending.filter((i) => i.type !== "phase" && !keep.has(i.id)).length });
    }

    /** Throw the whole draft away; the plan is as it was. */
    async discardDraft(projectId: string): Promise<Result<null>> {
        const snapshot = await this.plans.load(projectId);
        const r = await this.plans.deleteItems(snapshot.items.filter((i) => i.review === "pending").map((i) => i.id));
        return r.ok ? this.plans.deleteDraft(projectId) : r;
    }

    /** Adds several phases at once, in the order given, after any existing ones. */
    async addPhases(ctx: Ctx, projectId: string, titles: string[]): Promise<Result<{ ids: string[] }>> {
        const clean = [...new Set(titles.map((t) => t.trim()).filter(Boolean))].slice(0, 15).map((t) => t.slice(0, 200));
        if (!clean.length) return fail("invalid", "Add at least one phase.");
        const found = await this.context(projectId);
        if (!found) return fail("not_found", "We couldn't find that project.");
        let order = found.current.items.reduce((m, i) => Math.max(m, i.sortOrder), 0);
        const items = clean.map((title, n) => ({
            ...draftItem("phase", title, ++order),
            review: null,
            createdByAi: false,
            basis: "manual" as const,
            key: `phase-${n}`,
        }));
        const proposed = { ...found.current, items: [...found.current.items, ...items.map((i) => ({ ...i, id: i.key }))] };
        let ids: string[] = [];
        const r = await this.commit(ctx, found.project, found.current, proposed, null, async () => {
            const added = await this.plans.addItems(projectId, found.project.companyId, items);
            if (added.ok) ids = clean.map((_, n) => added.data.get(`phase-${n}`)!);
            return added;
        });
        if (!r.ok) return r;
        if (!r.data.saved) return fail("needs_decision", "Adding phases changes the agreed plan. Add them one at a time to choose how to handle it.");
        return ok({ ids });
    }

    /* ------------------------- Approval and baselines (M07.07, M07.08) ------------------------- */

    async approve(ctx: Ctx, projectId: string): Promise<Result<{ version: number; outstanding: number }>> {
        const found = await this.context(projectId);
        if (!found) return fail("not_found", "We couldn't find that project.");
        const { project, current } = found;
        const { calendar } = PlanService.calendarFor(ctx.company.settings);
        const plan = inPlan(current);
        const pending = current.items.filter((i) => i.review === "pending" && i.type !== "phase").length;
        const check = new PlanGraph(plan.items, plan.dependencies, calendar).approvalCheck(project, await this.plans.requirements(projectId), pending);
        if (check.mustFix.length) return fail("not_ready", check.mustFix.map((m) => m.text).join(" "));
        if (await this.plans.latestBaseline(projectId))
            return fail("approved", "The plan is already approved. Changes to the agreed plan are saved as new baselines when you make them.");
        const saved = await this.plans.saveBaseline(projectId, "approval", plan);
        if (!saved.ok) return saved;
        if (project.status !== "active") await this.projects.setStatus(projectId, "active");
        await this.history.recordEvent({ companyId: project.companyId, projectId, changedBy: ctx.user.id }, "plan", projectId, "approved", {
            version: saved.data.version,
            outstanding: check.outstanding.map((o) => o.text),
        });
        return ok({ version: saved.data.version, outstanding: check.outstanding.length });
    }

    /** Outstanding planning items for the project overview (M07.07.S1), worked out from the plan as it is now. */
    async outstanding(projectId: string, settings: unknown): Promise<{ approved: boolean; items: ApprovalCheck["outstanding"] } | null> {
        const found = await this.context(projectId);
        if (!found) return null;
        const baseline = await this.plans.latestBaseline(projectId);
        const { calendar } = PlanService.calendarFor(settings);
        const plan = inPlan(found.current);
        const pending = found.current.items.filter((i) => i.review === "pending" && i.type !== "phase").length;
        return {
            approved: Boolean(baseline),
            items: new PlanGraph(plan.items, plan.dependencies, calendar).approvalCheck(found.project, await this.plans.requirements(projectId), pending)
                .outstanding,
        };
    }

    /**
     * M05.09: changing the project's dates after a baseline doesn't move the baseline; it is handled like
     * a plan change. Returns what changes (empty when there is no baseline or the dates are the same).
     */
    async projectDateChanges(projectId: string, after: { startDate: string | null; endDate: string | null }): Promise<string[]> {
        const [project, baseline] = await Promise.all([this.projects.findById(projectId), this.plans.latestBaseline(projectId)]);
        if (!project || !baseline) return [];
        const fmtDate = (d: string | null) => d ?? "not set";
        const out: string[] = [];
        if ((project.startDate ?? null) !== (after.startDate ?? null)) out.push(`Project start: ${fmtDate(project.startDate)} to ${fmtDate(after.startDate)}`);
        if ((project.endDate ?? null) !== (after.endDate ?? null)) out.push(`Project end: ${fmtDate(project.endDate)} to ${fmtDate(after.endDate)}`);
        return out;
    }

    /** Apply now for new project dates: baseline v+1 with the record (the plan itself is unchanged), client users informed. */
    async applyProjectDates(ctx: Ctx, projectId: string, changes: string[], decision: BaselineDecision): Promise<Result<{ version: number }>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        if (decision.kind === "change_request")
            return fail(
                "change_request_dates",
                "New project dates go through a change request from the Changes section. Choose Apply now here once the dates are agreed.",
            );
        if (PlanService.policy(project, ctx.company.settings) === "change_request") return fail("change_request_only", CR_ONLY);
        const plan = inPlan(await this.plans.load(projectId));
        const { kind: _k, ...record } = decision;
        const saved = await this.plans.saveBaseline(projectId, "apply_now", plan, { ...record, changes });
        if (!saved.ok) return saved;
        await this.history.recordEvent({ companyId: project.companyId, projectId, changedBy: ctx.user.id }, "plan", projectId, "baseline_changed", {
            version: saved.data.version,
            changes,
            reason: record.reason,
            applied: "Applied by PM, agreed outside Hourswise",
        });
        const clients = await this.audience.audience(projectId);
        if (clients.length)
            await this.notifications.notify(this.sender(ctx), {
                type: "plan_changed",
                recipients: clients,
                projectId,
                title: `The dates of ${project.name} changed`,
                body: `${changes.join(". ")}. ${record.reason}`,
                link: `/projects/${projectId}/plan`,
                reason: "you are a client contact on this project",
                inApp: true,
                email: true,
            });
        return ok({ version: saved.data.version });
    }

    /**
     * Applies an agreed change request (Spec C M11.05): the previewed plan changes are made, then
     * baseline v(n+1) is saved linked to the request. The preview is worked out again from the plan
     * as it is now, so a plan that moved since is respected. Dependents the change pushes are moved.
     */
    async applyChange(
        ctx: Ctx,
        projectId: string,
        ops: readonly ChangeOp[],
        record: ChangeApplyRecord,
    ): Promise<Result<{ version: number; createdIds: string[]; before: PlanSnapshot; after: PlanSnapshot; lines: string[] }>> {
        const found = await this.context(projectId);
        if (!found) return fail("not_found", "We couldn't find that project.");
        if (!(await this.plans.canApprove(projectId))) return fail("needs_pm", "Only the project's PM or an Admin can apply a change.");
        if (!(await this.plans.latestBaseline(projectId))) return fail("no_baseline", "Approve the plan first. A change request changes an agreed plan.");
        const { calendar } = PlanService.calendarFor(ctx.company.settings);
        const before = inPlan(found.current);
        const preview = previewChange(before, ops, calendar);
        if (preview.problems.length) return fail("stale_change", `Update the plan changes first: ${preview.problems[0]}`);
        const { project } = found;
        const proposed = new Map(preview.proposed.items.map((i) => [i.id, i]));

        // 1. New items (phases first, then the rest; a new item's parent may be another new item).
        const adds = ops.filter((o): o is Extract<ChangeOp, { op: "add" }> => o.op === "add");
        let ids = new Map<string, string>();
        if (adds.length) {
            const created = await this.plans.addItems(
                projectId,
                project.companyId,
                adds.map((o) => {
                    const p = proposed.get(newId(o.key))!;
                    return {
                        key: o.key,
                        type: o.type,
                        title: o.title,
                        parentId: o.parentId,
                        ownerId: o.ownerId,
                        effortHours: o.effortHours,
                        startDate: p.startDate,
                        endDate: p.endDate,
                        sortOrder: p.sortOrder,
                        requirementIds: o.requirementIds,
                        status: "not_started",
                        clientVisible: o.type !== "task",
                    };
                }),
            );
            if (!created.ok) return created as Result<never>;
            ids = created.data;
        }
        const real = (id: string) => (isNewId(id) ? (ids.get(id.slice(4)) ?? null) : id);
        // 2. Links to and from new items.
        const known = new Set(before.dependencies.map((d) => `${d.predecessorId}>${d.successorId}`));
        for (const d of preview.proposed.dependencies) {
            const p = real(d.predecessorId);
            const q = real(d.successorId);
            if (!p || !q || known.has(`${p}>${q}`)) continue;
            const r = await this.plans.addDependency(projectId, project.companyId, p, q, d.lagDays ?? 0);
            if (!r.ok) return fail(r.error.code, `Some of the change was applied, but a link wasn't: ${r.error.message}`);
        }
        // 3. Moves, including the work the change pushes later.
        const dates = [...preview.moved]
            .map((id) => proposed.get(id))
            .filter((i): i is PlanItem => !!i && !!i.startDate && !!i.endDate && !isNewId(i.id))
            .map((i) => ({ id: i.id, startDate: i.startDate!, endDate: i.endDate! }));
        if (dates.length) {
            const r = await this.plans.updateDates(dates);
            if (!r.ok) return fail(r.error.code, `Some of the change was applied, but dates weren't: ${r.error.message}`);
        }
        // 4. Removals.
        if (preview.removed.length) {
            const r = await this.plans.deleteItems(preview.removed);
            if (!r.ok) return fail(r.error.code, `Some of the change was applied, but items weren't removed: ${r.error.message}`);
        }
        // 5. Baseline v(n+1), linked to the request.
        const after = inPlan(await this.plans.load(projectId));
        const saved = await this.plans.saveBaseline(projectId, "change_request", after, {
            reason: record.reason,
            agreedByUser: record.agreedByUser,
            agreedByName: record.agreedByName,
            agreedHow: record.agreedHow,
            agreedOn: record.agreedOn,
            attachmentPath: record.attachmentPath,
            changes: preview.lines,
            changeRequestId: record.changeRequestId,
        } as Partial<BaselineRecord>);
        if (!saved.ok) return fail(saved.error.code, `The plan changed, but the new baseline wasn't saved: ${saved.error.message}`);
        await this.history.recordEvent({ companyId: project.companyId, projectId, changedBy: ctx.user.id }, "plan", projectId, "baseline_changed", {
            version: saved.data.version,
            changes: preview.lines,
            reason: record.reason,
            changeRequestId: record.changeRequestId,
            applied: "Change request applied",
        });
        return ok({ version: saved.data.version, createdIds: [...ids.values()], before, after, lines: preview.lines });
    }

    /** My work (M07.06 acceptance): what a person owns across their projects. */
    assignedTo(userId: string, companyId: string) {
        return this.plans.assignedTo(userId, companyId);
    }

    baselines(projectId: string) {
        return this.plans.baselines(projectId);
    }

    /** Compare two versions (M07.08); version 0 means the plan as it is now. */
    async compare(projectId: string, from: number, to: number, settings: unknown): Promise<Result<PlanComparison & { from: number; to: number }>> {
        const load = async (v: number) => (v === 0 ? inPlan(await this.plans.load(projectId)) : ((await this.plans.baseline(projectId, v))?.snapshot ?? null));
        const [a, b] = await Promise.all([load(from), load(to)]);
        if (!a || !b) return fail("not_found", "We couldn't find that version.");
        return ok({ ...comparePlans(a, b, PlanService.calendarFor(settings).calendar), from, to });
    }

    /** Bars of one version, to show under the current plan. */
    async versionBars(projectId: string, version: number) {
        const b = await this.plans.baseline(projectId, version);
        if (!b) return null;
        const bars: Record<string, { startDate: string; endDate: string }> = {};
        b.snapshot.items.forEach((i) => isScheduled(i) && (bars[i.id] = { startDate: i.startDate, endDate: i.endDate }));
        return bars;
    }
}

function draftItem(type: PlanItemType, title: string, sortOrder: number): NewPlanItem {
    return {
        percentComplete: null,
        parentId: null,
        type,
        title,
        description: null,
        ownerId: null,
        ownerRole: null,
        sourceRequirement: null,
        startDate: null,
        endDate: null,
        sortOrder,
        createdByAi: true,
        status: "not_started",
        priority: "normal",
        effortHours: null,
        clientVisible: type !== "task",
        checklist: [],
        basis: "suggested",
        review: "pending",
        assumptionRefs: [],
        requirementIds: [],
    };
}
