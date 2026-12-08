import { z } from "zod";
import { todayIn } from "@/lib/time-zones";
import {
    type AgreedRecord,
    type ApprovalRule,
    type ChangeOp,
    type ChangePreview,
    type ChangeStatus,
    type ChangeType,
    type Impact,
    type ImpactDraft,
    affectedItemIds,
    agreedText,
    approvalRule,
    changeLogCsv,
    changeProgress,
    checkImpactDraft,
    crCode,
    draftBroadcast,
    draftClientSummary,
    emptyImpact,
    formatMoney,
    impactDraftSchema,
    impactSchema,
    isNewId,
    nextSteps,
    personalChanges,
    personalLines,
    possibleDuplicate,
    previewChange,
    readyForAssessment,
    sendKinds,
} from "@/server/domain/change";
import type { CompanyRecord } from "@/server/domain/company";
import { SUMMARY_LABELS, type SummaryPartView } from "@/server/domain/documents";
import { plainText } from "@/server/domain/grounding";
import { type PlanItem, type PlanSnapshot, inPlan } from "@/server/domain/plan";
import type { ProjectRecord } from "@/server/domain/project";
import type { AuthUser } from "@/server/domain/user";
import type {
    ChangeCost,
    ChangeRepository,
    ChangeRequestRecord,
    DocumentRepository,
    DocumentStorage,
    PlanRepository,
    ProjectRepository,
    StoredFile,
} from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
import type { NotificationEvent, NotificationSender } from "@/server/services/notification-service";
import { PlanService } from "@/server/services/plan-service";

type Ctx = { user: AuthUser; company: CompanyRecord };
type Notifier = { notify(from: NotificationSender, event: NotificationEvent): Promise<unknown> };
type Member = { userId: string; name: string; email: string; role: "pm" | "member" | "client"; active: boolean; approver: boolean };

const sender = ({ user, company }: Ctx): NotificationSender => ({ companyId: company.id, workspaceName: company.name, replyTo: user.email, actorId: user.id });
const NOT_FOUND = "We couldn't find that change request. It may have been removed.";
const PM_ONLY = "Only the project's PM or an Admin can do that.";
const FINAL = "This change is already applied. Raise a new change request for further changes.";

/* ---------------------------------- Inputs ---------------------------------- */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
export const captureSchema = z.object({
    title: z.string().trim().min(1, "Give the request a title.").max(200, "Keep the title under 200 characters."),
    description: z.string().trim().max(5000).nullable().default(null),
    requestedByUser: z.string().uuid().nullable().default(null),
    requestedByName: z.string().trim().max(160).nullable().default(null),
    requestedOn: day,
    reason: z.string().trim().max(2000).nullable().default(null),
    types: z
        .array(z.enum(["scope", "schedule", "cost", "people"]))
        .max(4)
        .default([]),
    source: z.enum(["manual", "plan", "document", "meeting"]).default("manual"),
    sourceDocumentId: z.string().uuid().nullable().default(null),
    sourceLogEntryId: z.string().uuid().nullable().default(null),
    itemIds: z.array(z.string().uuid()).max(200).default([]),
    requirementIds: z.array(z.string().uuid()).max(200).default([]),
});
export type CaptureInput = z.infer<typeof captureSchema>;
export const detailsSchema = captureSchema.omit({ source: true, sourceDocumentId: true, sourceLogEntryId: true }).partial();

export const costSchema = z
    .object({
        amount: z.number().min(-1e12).max(1e12),
        currency: z
            .string()
            .regex(/^[A-Z]{3}$/)
            .nullable()
            .default(null),
        note: z.string().trim().max(200).nullable().default(null),
    })
    .nullable();

export const decisionSchema = z.discriminatedUnion("decision", [
    z.object({ decision: z.literal("proceed") }),
    z.object({ decision: z.literal("reject"), reason: z.string().trim().min(1, "Say why it is rejected.").max(2000) }),
    z.object({ decision: z.literal("defer"), until: day, reason: z.string().trim().max(2000).nullable().default(null) }),
]);

export const sendSchema = z.object({
    kind: z.enum(["acknowledge", "approve"]),
    recipients: z.array(z.string().uuid()).min(1, "Pick who should answer.").max(20),
    dueOn: day.nullable().default(null),
    showCost: z.boolean().default(false),
    summary: z.string().trim().min(1, "Write the summary the client will see.").max(5000),
});

export const applyNowSchema = z.object({
    agreedByUser: z.string().uuid().nullable().default(null),
    agreedByName: z.string().trim().max(160).nullable().default(null),
    agreedHow: z.enum(["email", "call", "meeting", "other"], { message: "Pick how it was agreed." }),
    agreedOn: day,
});

export const broadcastSchema = z.object({
    recipients: z.array(z.string().uuid()).min(1, "Pick at least one person.").max(200),
    message: z.string().trim().min(1, "Write the message.").max(5000),
});

/* ----------------------------------- Views ----------------------------------- */

export type ChangeRow = {
    id: string;
    code: string;
    title: string;
    requestedBy: string;
    requestedOn: string;
    status: ChangeStatus;
    types: ChangeType[];
    agreed: string | null;
    endEffect: number | null;
    cost: string | null;
    baselineVersion: number | null;
    progress: { done: number; total: number } | null;
};

export type ChangeLogView = { rows: ChangeRow[]; canWork: boolean; canManage: boolean; canSeeBudget: boolean; total: number };

export type PickItem = {
    id: string;
    title: string;
    type: PlanItem["type"];
    parentId: string | null;
    startDate: string | null;
    endDate: string | null;
    owner: string | null;
};

export type ChangeDetailView = {
    cr: ChangeRequestRecord;
    code: string;
    project: { id: string; name: string; kind: "client" | "internal"; archived: boolean };
    canManage: boolean;
    /** The author may edit a request that is still Captured or Assessed. */
    canEdit: boolean;
    canSeeBudget: boolean;
    cost: ChangeCost | null;
    currency: string | null;
    rule: ApprovalRule;
    kinds: ("acknowledge" | "approve")[];
    steps: ReturnType<typeof nextSteps>;
    missing: string[];
    duplicate: { id: string; number: number } | null;
    preview:
        | (Omit<ChangePreview, "proposed"> & {
              proposed: PickItem[];
              dependencies: { predecessorId: string; successorId: string }[];
              oldBars: Record<string, { startDate: string; endDate: string }>;
          })
        | null;
    plan: PickItem[];
    dependencies: { predecessorId: string; successorId: string; lagDays: number }[];
    critical: string[];
    workingDays: number[];
    holidays: string[];
    team: { userId: string; name: string; role: "pm" | "member" | "client"; approver: boolean }[];
    requirements: { id: string; code: string; statement: string }[];
    names: Record<string, string>;
    progress: { done: number; total: number } | null;
    agreedLabel: string | null;
    hasBaseline: boolean;
    aiAvailable: boolean;
    aiOffReason: string | null;
    source: { label: string; href: string | null } | null;
};

const IMPACT_SYSTEM = [
    "You help a project manager work out the impact of a requested change to a project.",
    "You get the request, the project summary, the plan (each item with its id) and the requirements (each with its code).",
    "List the plan items the change affects and the requirements it touches, each with a short reason, using only ids and codes given.",
    "Suggest new tasks the change needs, with effort in hours and the id of the phase they belong to (or null), and documents and tests to update.",
    "Give total extra effort in hours, and a one or two sentence note on how the scope changes. Never invent facts. No dashes.",
].join("\n");

const CLIENT_SUMMARY_SYSTEM = [
    "Rewrite a change request summary for a client to read. Keep every date and amount exactly as given.",
    "Plain, warm, short: what changes, why, the new dates, and the cost only if it is given. Never add internal details. No dashes. Plain text, no Markdown.",
].join("\n");

const BROADCAST_SYSTEM = [
    "Rewrite a short message telling a project team that a change was applied to the plan.",
    "Keep every date, name and number exactly as given. Plain and short: what changed, why, the new key dates. No dashes. Plain text, no Markdown.",
].join("\n");

/**
 * Change control (Spec C M11): capture, impact (with an optional AI draft), decide, send to the client,
 * apply to a new baseline, broadcast, and the Change Log. The client answers in the portal (Spec D M14.05);
 * an agreement reached elsewhere is recorded with Apply now.
 */
export class ChangeService {
    constructor(
        private readonly repo: ChangeRepository,
        private readonly plans: Pick<PlanRepository, "load" | "canApprove" | "canEdit" | "requirements" | "latestBaseline" | "baseline">,
        private readonly planService: Pick<PlanService, "applyChange">,
        private readonly projects: Pick<ProjectRepository, "findById">,
        private readonly teams: {
            team(projectId: string): Promise<{
                members: { userId: string; name: string | null; email: string; role: "pm" | "member" | "client"; active: boolean; approver?: boolean }[];
            } | null>;
        },
        private readonly names: { names(ids: string[]): Promise<Map<string, string>> },
        private readonly docs: { summaryFor(projectId: string, documentIds: null): Promise<{ parts: SummaryPartView[] }> },
        private readonly requirementsRepo: Pick<DocumentRepository, "addRequirements">,
        private readonly decisions: {
            recordAppliedChange(
                ctx: Ctx,
                projectId: string,
                d: {
                    changes: string[];
                    reason: string;
                    agreedBy: string | null;
                    agreedHow: string | null;
                    agreedOn: string;
                    version: number;
                    changeRequest?: { id: string; code: string; title: string; agreed: string };
                },
            ): Promise<void>;
        },
        private readonly storage: Pick<DocumentStorage, "upload" | "signedUrl">,
        private readonly ai: Pick<AIService, "askJSON" | "askText" | "status">,
        private readonly notifications: Notifier,
        private readonly history: Pick<ChangeHistoryService, "recordEvent">,
        /** Spec D M14.05: a request in the client portal per recipient (with backups for away approvers). */
        private readonly requests: {
            requestResponse(
                ctx: Ctx,
                projectId: string,
                input: {
                    kind: "acknowledge" | "approve";
                    subjectType: "change_request";
                    subjectId: string;
                    version: number;
                    title: string;
                    summary: string;
                    recipients: string[];
                    dueDate: string | null;
                },
            ): Promise<Result<{ sent: number }>>;
        } | null = null,
    ) {}

    private async members(projectId: string): Promise<Member[]> {
        const team = await this.teams.team(projectId);
        return (team?.members ?? []).map((m) => ({
            userId: m.userId,
            name: m.name ?? m.email,
            email: m.email,
            role: m.role,
            active: m.active,
            approver: !!m.approver,
        }));
    }

    private async record(ctx: Ctx, cr: ChangeRequestRecord, event: string, details: Record<string, unknown> = {}) {
        await this.history
            .recordEvent({ companyId: cr.companyId, projectId: cr.projectId, changedBy: ctx.user.id }, "change_request", cr.id, event, {
                code: crCode(cr.number),
                ...details,
            })
            .catch(() => undefined);
    }

    private async load(id: string) {
        const cr = await this.repo.get(id);
        if (!cr) return null;
        const project = await this.projects.findById(cr.projectId);
        return project ? { cr, project } : null;
    }

    private policy(project: ProjectRecord, company: CompanyRecord) {
        return approvalRule(PlanService.policy(project, company.settings));
    }

    /* ------------------------------------ Log (M11.07) ------------------------------------ */

    async log(company: CompanyRecord, projectId: string, filter: { status?: string | null; type?: string | null } = {}): Promise<ChangeLogView | null> {
        const project = await this.projects.findById(projectId);
        if (!project) return null;
        const [all, costs, canManage, canWork, plan] = await Promise.all([
            this.repo.list(projectId),
            this.repo.costs(projectId),
            this.plans.canApprove(projectId),
            this.plans.canEdit(projectId),
            this.plans.load(projectId),
        ]);
        const names = await this.names.names(all.flatMap((c) => [c.requestedByUser, c.agreed?.by ?? null]).filter((x): x is string => !!x));
        const groups: Record<string, ChangeStatus[]> = {
            open: ["captured", "assessed", "proceeding", "deferred", "sent", "approved", "acknowledged", "client_rejected"],
            waiting: ["sent"],
            applied: ["applied"],
            rejected: ["rejected", "client_rejected"],
        };
        const rows = all
            .filter(
                (c) =>
                    (!filter.status || (groups[filter.status] ?? [filter.status]).includes(c.status)) &&
                    (!filter.type || c.types.includes(filter.type as ChangeType)),
            )
            .map((c) => this.row(c, names, costs.get(c.id) ?? null, plan.items));
        // Budget holders read the cost table; for everyone else it comes back empty.
        return {
            rows,
            canWork: canWork && !project.archivedAt,
            canManage: canManage && !project.archivedAt,
            canSeeBudget: project.canSeeBudget,
            total: all.length,
        };
    }

    private row(c: ChangeRequestRecord, names: ReadonlyMap<string, string>, cost: ChangeCost | null, plan: readonly PlanItem[]): ChangeRow {
        return {
            id: c.id,
            code: crCode(c.number),
            title: c.title,
            requestedBy: c.requestedByName ?? (c.requestedByUser ? (names.get(c.requestedByUser) ?? "Someone") : "Someone"),
            requestedOn: c.requestedOn,
            status: c.status,
            types: c.types,
            agreed: c.agreed ? agreedText(c.agreed, names) : null,
            endEffect: c.endEffectDays,
            cost: cost ? formatMoney(cost.amount, cost.currency) : null,
            baselineVersion: c.baselineVersion,
            progress: c.status === "applied" ? changeProgress(c.createdItemIds, plan) : null,
        };
    }

    async csv(company: CompanyRecord, projectId: string): Promise<string | null> {
        const view = await this.log(company, projectId);
        if (!view) return null;
        return changeLogCsv(view.rows, view.canSeeBudget);
    }

    /** For the decision form's change request picker and the risk scan. */
    async summaries(projectId: string) {
        return (await this.repo.list(projectId)).map((c) => ({
            id: c.id,
            code: crCode(c.number),
            title: c.title,
            status: c.status,
            endEffect: c.endEffectDays,
        }));
    }

    /* ---------------------------------- Detail ---------------------------------- */

    async detail(company: CompanyRecord, user: AuthUser, id: string): Promise<ChangeDetailView | null> {
        const found = await this.load(id);
        if (!found) return null;
        const { cr, project } = found;
        const [snapshot, canManage, members, requirements, costs, others, baseline, ai] = await Promise.all([
            this.plans.load(project.id),
            this.plans.canApprove(project.id),
            this.members(project.id),
            this.plans.requirements(project.id),
            this.repo.costs(project.id),
            this.repo.list(project.id),
            this.plans.latestBaseline(project.id),
            this.ai.status(company.id),
        ]);
        const { calendar, workingDays, holidays } = PlanService.calendarFor(company.settings);
        const plan = inPlan(snapshot);
        const teamNames = new Map(members.map((m) => [m.userId, m.name]));
        const extra = [cr.requestedByUser, cr.decidedBy, cr.sentBy, cr.responseBy, cr.appliedBy, cr.agreed?.by ?? null, cr.createdBy].filter(
            (x): x is string => !!x && !teamNames.has(x),
        );
        const more = extra.length ? await this.names.names(extra) : new Map<string, string>();
        const names = { ...Object.fromEntries(more), ...Object.fromEntries(teamNames) };
        const pick = (i: PlanItem): PickItem => ({
            id: i.id,
            title: i.title,
            type: i.type,
            parentId: i.parentId,
            startDate: i.startDate,
            endDate: i.endDate,
            owner: i.ownerId ? (teamNames.get(i.ownerId) ?? null) : null,
        });
        const rule = this.policy(project, company);
        const applied = cr.status === "applied";
        let preview: ChangeDetailView["preview"] = null;
        if (!applied && cr.impact.ops.length) {
            const p = previewChange(plan, cr.impact.ops, calendar);
            const oldBars: Record<string, { startDate: string; endDate: string }> = {};
            for (const id of p.moved) {
                const was = plan.items.find((i) => i.id === id);
                if (was?.startDate && was.endDate) oldBars[id] = { startDate: was.startDate, endDate: was.endDate };
            }
            preview = {
                ...p,
                proposed: p.proposed.items.map(pick),
                dependencies: p.proposed.dependencies.map(({ predecessorId, successorId }) => ({ predecessorId, successorId })),
                oldBars,
            };
        }
        const dupNumber = applied
            ? null
            : possibleDuplicate(
                  cr.id,
                  cr.affectedItemIds,
                  others.map((o) => ({ id: o.id, number: o.number, status: o.status, affected: o.affectedItemIds })),
              );
        const dup = dupNumber ? others.find((o) => o.number === dupNumber) : null;
        const archived = !!project.archivedAt;
        const nameMap = new Map(Object.entries(names));
        const source =
            cr.source === "plan"
                ? { label: "Raised from a plan change", href: `/projects/${project.id}/plan` }
                : cr.source === "document" && cr.sourceDocumentId
                  ? { label: "Raised from What changed in a document", href: `/projects/${project.id}/documents/${cr.sourceDocumentId}` }
                  : cr.source === "meeting" && cr.sourceLogEntryId
                    ? { label: "Raised from a meeting or decision", href: `/projects/${project.id}/communication` }
                    : cr.source === "portal"
                      ? { label: "Requested in the client portal", href: null }
                      : null;
        const mine = cr.createdBy === user.id && (cr.status === "captured" || cr.status === "assessed");
        return {
            cr,
            code: crCode(cr.number),
            project: { id: project.id, name: project.name, kind: project.kind, archived },
            canManage: canManage && !archived,
            canEdit: !archived && !applied && (canManage || mine),
            canSeeBudget: project.canSeeBudget,
            cost: costs.get(cr.id) ?? null,
            currency: project.budgetCurrency ?? null,
            rule,
            kinds: sendKinds(rule),
            steps: nextSteps({ status: cr.status, ready: readyForAssessment(cr).length === 0 }, rule),
            missing: readyForAssessment(cr),
            duplicate: dup ? { id: dup.id, number: dup.number } : null,
            preview,
            plan: plan.items.map(pick),
            dependencies: plan.dependencies.map((d) => ({ predecessorId: d.predecessorId, successorId: d.successorId, lagDays: d.lagDays ?? 0 })),
            critical: [],
            workingDays,
            holidays,
            team: members.filter((m) => m.active).map(({ userId, name, role, approver }) => ({ userId, name, role, approver })),
            requirements,
            names,
            progress: applied ? changeProgress(cr.createdItemIds, plan.items) : null,
            agreedLabel: cr.agreed ? agreedText(cr.agreed, nameMap) : null,
            hasBaseline: !!baseline,
            aiAvailable: ai.available,
            aiOffReason: ai.available ? null : ai.reason,
            source,
        };
    }

    /* ---------------------------------- Capture (M11.01) ---------------------------------- */

    async capture(
        ctx: Ctx,
        projectId: string,
        input: CaptureInput,
        ops: ChangeOp[] = [],
    ): Promise<Result<{ id: string; number: number; duplicateOf: number | null }>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        if (!input.requestedByUser && !input.requestedByName?.trim()) return fail("invalid", "Say who requested the change.");
        const impact: Impact = { ...emptyImpact(), ops, itemIds: input.itemIds, requirementIds: input.requirementIds };
        const affected = affectedItemIds(impact);
        const { calendar } = PlanService.calendarFor(ctx.company.settings);
        const effect = ops.length ? previewChange(inPlan(await this.plans.load(projectId)), ops, calendar).endDays : null;
        const created = await this.repo.create(ctx.company.id, ctx.user.id, {
            projectId,
            title: input.title,
            description: input.description || null,
            requestedByUser: input.requestedByUser,
            requestedByName: input.requestedByUser ? null : input.requestedByName,
            requestedOn: input.requestedOn,
            reason: input.reason || null,
            types: input.types,
            source: input.source,
            sourceDocumentId: input.sourceDocumentId,
            sourceLogEntryId: input.sourceLogEntryId,
            impact,
            affectedItemIds: affected,
            endEffectDays: effect,
        });
        if (!created.ok) return created as Result<never>;
        const others = await this.repo.list(projectId);
        const duplicateOf = possibleDuplicate(
            created.data.id,
            affected,
            others.map((o) => ({ id: o.id, number: o.number, status: o.status, affected: o.affectedItemIds })),
        );
        await this.history
            .recordEvent({ companyId: ctx.company.id, projectId, changedBy: ctx.user.id }, "change_request", created.data.id, "captured", {
                code: crCode(created.data.number),
                title: input.title,
            })
            .catch(() => undefined);
        return ok({ ...created.data, duplicateOf });
    }

    /** Raise a change request from a plan edit (M07.07.S2, M11.01): the edit is filled in; nothing is saved to the plan. */
    async captureFromPlan(ctx: Ctx, project: ProjectRecord, ops: ChangeOp[], lines: string[]) {
        const types: ChangeType[] = ["schedule", ...(ops.some((o) => o.op !== "move") ? (["scope"] as ChangeType[]) : [])];
        return this.capture(
            ctx,
            project.id,
            {
                title: (lines[0] ?? "Plan change").slice(0, 200),
                description: lines.join("\n"),
                requestedByUser: ctx.user.id,
                requestedByName: null,
                requestedOn: todayIn(ctx.company.timezone ?? null),
                reason: null,
                types,
                source: "plan",
                sourceDocumentId: null,
                sourceLogEntryId: null,
                itemIds: [],
                requirementIds: [],
            },
            ops,
        );
    }

    async updateDetails(ctx: Ctx, id: string, patch: z.infer<typeof detailsSchema>): Promise<Result<null>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        const { cr } = found;
        if (cr.status === "applied") return fail("applied", FINAL);
        const next = {
            ...patch,
            requestedByName: patch.requestedByUser ? null : patch.requestedByName,
            impact:
                patch.itemIds || patch.requirementIds
                    ? { ...cr.impact, itemIds: patch.itemIds ?? cr.impact.itemIds, requirementIds: patch.requirementIds ?? cr.impact.requirementIds }
                    : undefined,
        };
        const { itemIds: _i, requirementIds: _r, ...rest } = next;
        const r = await this.repo.update(id, { ...rest, ...(next.impact ? { impact: next.impact, affectedItemIds: affectedItemIds(next.impact) } : {}) });
        if (r.ok) await this.record(ctx, cr, "details_changed", { fields: Object.keys(patch) });
        return r;
    }

    async remove(ctx: Ctx, id: string): Promise<Result<{ projectId: string }>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        const r = await this.repo.remove(id);
        if (!r.ok) return r as Result<never>;
        await this.record(ctx, found.cr, "removed", { title: found.cr.title });
        return ok({ projectId: found.cr.projectId });
    }

    async attach(ctx: Ctx, id: string, file: File): Promise<Result<null>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        if (found.cr.status === "applied") return fail("applied", FINAL);
        if (found.cr.attachments.length >= 20) return fail("too_many", "A request can hold up to 20 attachments.");
        const up = await this.storage.upload(ctx.company.id, `changes/${found.cr.projectId}`, file);
        if (!up.ok) return up as Result<never>;
        const r = await this.repo.update(id, { attachments: [...found.cr.attachments, { path: up.data.path, fileName: up.data.fileName }] });
        if (r.ok) await this.record(ctx, found.cr, "attachment_added", { fileName: up.data.fileName });
        return r;
    }

    /** A short lived link to one of the request's files; the path must belong to the request. */
    async attachmentLink(id: string, path: string): Promise<Result<string>> {
        const cr = await this.repo.get(id);
        if (!cr) return fail("not_found", NOT_FOUND);
        const file =
            cr.attachments.find((a) => a.path === path) ??
            (cr.agreed?.mode === "outside" && cr.agreed.attachmentPath === path ? { path, fileName: cr.agreed.attachmentName ?? "Attachment" } : null);
        if (!file) return fail("not_found", "That file isn't on this request.");
        return this.storage.signedUrl(file.path, file.fileName, true);
    }

    /* ---------------------------------- Impact (M11.02) ---------------------------------- */

    /** Saves the impact. The effect on dates is worked out from the preview here, never by AI. */
    async saveImpact(ctx: Ctx, id: string, raw: unknown, cost?: ChangeCost | null): Promise<Result<{ endDays: number | null; duplicateOf: number | null }>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        const { cr, project } = found;
        if (cr.status === "applied") return fail("applied", FINAL);
        if (!["captured", "assessed", "proceeding", "client_rejected", "deferred"].includes(cr.status))
            return fail("locked", "The client has this version. Wait for their answer, or revise it after a rejection.");
        const parsed = impactSchema.safeParse(raw);
        if (!parsed.success) return fail("invalid", parsed.error.issues[0]?.message ?? "Check the impact.");
        const impact: Impact = { ...parsed.data, draft: parsed.data.draft ?? cr.impact.draft };
        const keys = impact.ops.filter((o) => o.op === "add").map((o) => (o as { key: string }).key);
        if (new Set(keys).size !== keys.length) return fail("invalid", "Two new items share a key. Remove one and add it again.");
        const { calendar } = PlanService.calendarFor(ctx.company.settings);
        const plan = inPlan(await this.plans.load(project.id));
        const preview = impact.ops.length ? previewChange(plan, impact.ops, calendar) : null;
        const affected = affectedItemIds(impact);
        const canManage = await this.plans.canApprove(project.id);
        const toAssessed = canManage && cr.status === "captured" && readyForAssessment(cr).length === 0;
        const r = await this.repo.update(id, {
            impact,
            affectedItemIds: affected,
            endEffectDays: preview ? preview.endDays : null,
            ...(toAssessed ? { status: "assessed" as const } : {}),
        });
        if (!r.ok) return r as Result<never>;
        if (cost !== undefined) {
            if (!project.canSeeBudget) return fail("budget", "Only people who can see the budget can set the cost change.");
            const c = await this.repo.setCost(project.id, ctx.company.id, id, ctx.user.id, cost);
            if (!c.ok) return c as Result<never>;
        }
        await this.record(ctx, cr, "impact_changed", { endDays: preview?.endDays ?? null, changes: preview?.lines ?? [] });
        const others = await this.repo.list(project.id);
        return ok({
            endDays: preview?.endDays ?? null,
            duplicateOf: possibleDuplicate(
                id,
                affected,
                others.map((o) => ({ id: o.id, number: o.number, status: o.status, affected: o.affectedItemIds })),
            ),
        });
    }

    /** Draft impact (AI, M11.02): suggestions the PM uses item by item. Unavailable: the PM fills it in by hand. */
    async draftImpact(ctx: Ctx, id: string): Promise<Result<ImpactDraft>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        const { cr, project } = found;
        if (!cr.description?.trim() && !cr.title.trim()) return fail("invalid", "Describe the change first.");
        const [snapshot, requirements, summary] = await Promise.all([
            this.plans.load(project.id),
            this.plans.requirements(project.id),
            this.docs.summaryFor(project.id, null),
        ]);
        const plan = inPlan(snapshot);
        const summaryText = summary.parts
            .filter((p) => p.part !== "budget" && p.value)
            .map((p) => `${SUMMARY_LABELS[p.part]}: ${p.value!.kind === "text" ? p.value!.text : p.value!.items.map((i) => i.text).join("; ")}`)
            .join("\n")
            .slice(0, 20000);
        const res = await this.ai.askJSON(
            { companyId: ctx.company.id, userId: ctx.user.id, feature: "change_impact", inputRef: `${id}:${cr.version}`, projectId: cr.projectId },
            {
                system: IMPACT_SYSTEM,
                prompt: [
                    `Change request: ${cr.title}`,
                    cr.description ? `Description: ${cr.description}` : "",
                    cr.reason ? `Reason: ${cr.reason}` : "",
                    `Project summary:\n${summaryText || "No summary yet."}`,
                    `Plan:\n${plan.items
                        .map(
                            (i) =>
                                `${i.id} | ${i.type} | ${i.title}${i.parentId ? ` | in ${i.parentId}` : ""} | ${i.startDate ?? "?"} to ${i.endDate ?? "?"} | ${i.status}`,
                        )
                        .join("\n")
                        .slice(0, 40000)}`,
                    `Requirements:\n${
                        requirements
                            .map((r) => `${r.code}: ${r.statement}`)
                            .join("\n")
                            .slice(0, 15000) || "None"
                    }`,
                ]
                    .filter(Boolean)
                    .join("\n\n"),
                schema: impactDraftSchema,
                maxTokens: 4500,
            },
        );
        if (!res.ok) return fail(res.reason, res.message);
        const draft = checkImpactDraft(res.data, plan.items, requirements);
        const r = await this.repo.update(id, { impact: { ...cr.impact, draft } });
        if (!r.ok) return r as Result<never>;
        return ok(draft);
    }

    async setCost(ctx: Ctx, id: string, raw: unknown): Promise<Result<null>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        if (!found.project.canSeeBudget) return fail("budget", "Only people who can see the budget can set the cost change.");
        if (found.cr.status === "applied") return fail("applied", FINAL);
        const parsed = costSchema.safeParse(raw);
        if (!parsed.success) return fail("invalid", "Enter the cost change as a number.");
        const r = await this.repo.setCost(found.project.id, ctx.company.id, id, ctx.user.id, parsed.data);
        if (r.ok) await this.record(ctx, found.cr, "cost_changed", {});
        return r;
    }

    /* ---------------------------------- Decide (M11.03) ---------------------------------- */

    async decide(ctx: Ctx, id: string, d: z.infer<typeof decisionSchema>): Promise<Result<null>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        const { cr, project } = found;
        if (!(await this.plans.canApprove(project.id))) return fail("not_pm", PM_ONLY);
        if (!["captured", "assessed", "deferred"].includes(cr.status)) return fail("decided", "This request already has a decision.");
        if (d.decision === "reject" && !d.reason?.trim()) return fail("invalid", "Say why it is rejected.");
        if (d.decision === "defer" && !d.until) return fail("invalid", "Pick a date to look at it again.");
        const missing = readyForAssessment(cr);
        if (missing.length && d.decision !== "reject") return fail("incomplete", `Add ${missing.join(", ")} before deciding.`);
        const now = new Date().toISOString();
        const status = d.decision === "proceed" ? "proceeding" : d.decision === "reject" ? "rejected" : "deferred";
        const r = await this.repo.update(id, {
            status,
            decidedBy: ctx.user.id,
            decidedAt: now,
            decisionReason: d.decision === "proceed" ? null : (d.reason ?? null),
            deferUntil: d.decision === "defer" ? d.until : null,
        });
        if (!r.ok) return r;
        await this.record(
            ctx,
            cr,
            `decided_${d.decision}`,
            d.decision === "proceed" ? {} : { reason: d.reason, until: d.decision === "defer" ? d.until : undefined },
        );
        // The requester is told about a rejection when they are on the project (team member or client user).
        if (d.decision === "reject" && cr.requestedByUser && cr.requestedByUser !== ctx.user.id) {
            const onProject = (await this.members(project.id)).some((m) => m.userId === cr.requestedByUser && m.active);
            if (onProject)
                await this.notifications.notify(sender(ctx), {
                    type: "change_rejected",
                    recipients: [cr.requestedByUser],
                    projectId: project.id,
                    title: `${crCode(cr.number)} ${cr.title} was not accepted`,
                    body: d.reason,
                    link: `/projects/${project.id}/changes/${cr.id}`,
                    reason: "you requested this change",
                    inApp: true,
                    email: true,
                });
        }
        return ok(null);
    }

    /** A deferred request comes back for assessment. */
    async reopen(ctx: Ctx, id: string): Promise<Result<null>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        if (found.cr.status !== "deferred") return fail("invalid", "Only a deferred request can be reopened.");
        const r = await this.repo.update(id, { status: "assessed", deferUntil: null });
        if (r.ok) await this.record(ctx, found.cr, "reopened");
        return r;
    }

    /* --------------------------- Send to client (M11.04) --------------------------- */

    /** The client facing summary: drafted by rules, or rewritten by AI on request (optional). */
    async clientSummary(ctx: Ctx, id: string, opts: { showCost: boolean; useAi: boolean }): Promise<Result<{ text: string; ai: boolean }>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        const { cr, project } = found;
        const { calendar } = PlanService.calendarFor(ctx.company.settings);
        const preview = cr.impact.ops.length ? previewChange(inPlan(await this.plans.load(project.id)), cr.impact.ops, calendar) : null;
        const cost = opts.showCost && project.canSeeBudget ? ((await this.repo.costs(project.id)).get(id) ?? null) : null;
        const text = draftClientSummary({ title: cr.title, description: cr.description, reason: cr.reason, preview, cost });
        if (!opts.useAi) return ok({ text, ai: false });
        const res = await this.ai.askText(
            {
                companyId: ctx.company.id,
                userId: ctx.user.id,
                feature: "change_client_summary",
                inputRef: `${id}:${cr.version}:${opts.showCost}`,
                projectId: cr.projectId,
            },
            { system: CLIENT_SUMMARY_SYSTEM, prompt: text, maxTokens: 800 },
        );
        if (!res.ok) return fail(res.reason, `${res.message} The summary below was drafted without AI.`);
        return ok({ text: plainText(res.data).slice(0, 5000), ai: true });
    }

    async send(ctx: Ctx, id: string, input: z.infer<typeof sendSchema>): Promise<Result<null>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        const { cr, project } = found;
        if (!(await this.plans.canApprove(project.id))) return fail("not_pm", PM_ONLY);
        if (cr.status !== "proceeding") return fail("invalid", "Decide to proceed before sending this to the client.");
        const rule = this.policy(project, ctx.company);
        if (!sendKinds(rule).includes(input.kind))
            return fail(
                "invalid",
                rule === "required"
                    ? "This project needs the client's approval for plan changes."
                    : "This project informs the client; send it for acknowledgement.",
            );
        const clientUsers = (await this.members(project.id)).filter((m) => m.role === "client" && m.active);
        const clients = new Set(clientUsers.map((m) => m.userId));
        if (!input.recipients.every((r) => clients.has(r))) return fail("invalid", "Pick client users on this project.");
        // Only client users with Approver can be asked to approve; anyone can acknowledge (Spec A M03.05).
        const approvers = new Set(clientUsers.filter((m) => m.approver).map((m) => m.userId));
        if (input.kind === "approve" && !input.recipients.every((r) => approvers.has(r)))
            return fail("not_approver", "Only client users with Approver can approve. Pick an approver, or send it to acknowledge.");
        if (input.showCost && !project.canSeeBudget) return fail("budget", "Only people who can see the budget can share the cost change.");
        const r = await this.repo.update(id, {
            status: "sent",
            sendKind: input.kind,
            sentVersion: cr.version,
            sentAt: new Date().toISOString(),
            sentBy: ctx.user.id,
            recipients: input.recipients,
            dueOn: input.dueOn,
            showCost: input.showCost,
            clientSummary: input.summary,
        });
        if (!r.ok) return r;
        await this.record(ctx, cr, "sent_to_client", { kind: input.kind, version: cr.version, recipients: input.recipients });
        // The client answers in the portal (Spec D M14.05): one request per person, the first answer counts.
        if (this.requests) {
            const sent = await this.requests.requestResponse(ctx, project.id, {
                kind: input.kind,
                subjectType: "change_request",
                subjectId: id,
                version: cr.version,
                title: `${crCode(cr.number)} ${cr.title}`,
                summary: input.summary,
                recipients: input.recipients,
                dueDate: input.dueOn,
            });
            if (!sent.ok) return fail(sent.error.code, `Saved as sent, but the client request failed: ${sent.error.message}`);
            return ok(null);
        }
        await this.notifications.notify(sender(ctx), {
            type: "change_sent",
            recipients: input.recipients,
            projectId: project.id,
            title: `${input.kind === "approve" ? "Please approve" : "Please note"}: a change to ${project.name}`,
            body: input.summary,
            link: "/portal",
            reason: "you are a client contact on this project",
            inApp: true,
            email: true,
        });
        return ok(null);
    }

    /** After the client said no: version n+1, back to assessment (M11.04). */
    async revise(ctx: Ctx, id: string): Promise<Result<null>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        if (!(await this.plans.canApprove(found.project.id))) return fail("not_pm", PM_ONLY);
        if (found.cr.status !== "client_rejected") return fail("invalid", "Only a request the client rejected is revised.");
        const r = await this.repo.update(id, { status: "assessed", version: found.cr.version + 1 });
        if (r.ok) await this.record(ctx, found.cr, "revised", { version: found.cr.version + 1 });
        return r;
    }

    /* --------------------------- Apply (M11.05) --------------------------- */

    /** Apply after the client approved (or acknowledged, where that is enough). */
    async apply(ctx: Ctx, id: string): Promise<Result<{ version: number }>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        const { cr, project } = found;
        const rule = this.policy(project, ctx.company);
        if (!nextSteps({ status: cr.status, ready: true }, rule).apply)
            return fail(
                "not_agreed",
                cr.status === "acknowledged"
                    ? "This project needs the client's approval. Use Apply now if they agreed elsewhere."
                    : "Apply once the client has agreed, or use Apply now.",
            );
        const agreed: AgreedRecord = {
            mode: cr.status === "approved" ? "approved" : "acknowledged",
            by: cr.responseBy,
            byName: null,
            on: (cr.responseAt ?? new Date().toISOString()).slice(0, 10),
            version: cr.responseVersion ?? cr.version,
        };
        return this.applyWith(ctx, cr, project, agreed, {
            changeRequestId: cr.id,
            reason: cr.title,
            agreedByUser: cr.responseBy,
            agreedByName: null,
            agreedHow: null,
            agreedOn: agreed.on,
            attachmentPath: null,
        });
    }

    /** Apply now (M11.05): agreed outside Hourswise; who, how and when are recorded, with an optional attachment. */
    async applyNow(ctx: Ctx, id: string, input: z.infer<typeof applyNowSchema>, file: File | null): Promise<Result<{ version: number }>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        const { cr, project } = found;
        if (!nextSteps({ status: cr.status, ready: true }, this.policy(project, ctx.company)).applyNow)
            return fail(
                "invalid",
                cr.status === "client_rejected" ? "The client rejected this version. Revise it first." : "This request can't be applied now.",
            );
        if (!input.agreedByUser && !input.agreedByName?.trim()) return fail("invalid", "Say who agreed.");
        let attachment: StoredFile | null = null;
        if (file && file.size > 0) {
            const up = await this.storage.upload(ctx.company.id, `changes/${project.id}`, file);
            if (!up.ok) return up as Result<never>;
            attachment = up.data;
        }
        const agreed: AgreedRecord = {
            mode: "outside",
            by: input.agreedByUser,
            byName: input.agreedByUser ? null : input.agreedByName,
            how: input.agreedHow,
            on: input.agreedOn,
            attachmentPath: attachment?.path ?? null,
            attachmentName: attachment?.fileName ?? null,
        };
        return this.applyWith(ctx, cr, project, agreed, {
            changeRequestId: cr.id,
            reason: `${cr.title}${cr.reason ? `. ${cr.reason}` : ""}`.slice(0, 2000),
            agreedByUser: input.agreedByUser,
            agreedByName: input.agreedByUser ? null : input.agreedByName,
            agreedHow: input.agreedHow,
            agreedOn: input.agreedOn,
            attachmentPath: attachment?.path ?? null,
        });
    }

    private async applyWith(
        ctx: Ctx,
        cr: ChangeRequestRecord,
        project: ProjectRecord,
        agreed: AgreedRecord,
        record: Parameters<PlanService["applyChange"]>[3],
    ): Promise<Result<{ version: number }>> {
        if (!(await this.plans.canApprove(project.id))) return fail("not_pm", PM_ONLY);
        const applied = await this.planService.applyChange(ctx, project.id, cr.impact.ops, record);
        if (!applied.ok) return applied as Result<never>;
        const { version, createdIds, before, after, lines } = applied.data;
        const { calendar } = PlanService.calendarFor(ctx.company.settings);
        const endDays = cr.impact.ops.length ? previewChange(before, cr.impact.ops, calendar).endDays : 0;
        const r = await this.repo.update(cr.id, {
            status: "applied",
            appliedAt: new Date().toISOString(),
            appliedBy: ctx.user.id,
            baselineVersion: version,
            agreed,
            createdItemIds: createdIds,
            endEffectDays: endDays,
        });
        if (!r.ok) return fail(r.error.code, `The plan changed and baseline v${version} is saved, but the request wasn't marked applied: ${r.error.message}`);
        // New requirements the change brings (M11.05: the requirements list is updated).
        if (cr.impact.newRequirements.length)
            await this.requirementsRepo
                .addRequirements(
                    project.id,
                    ctx.company.id,
                    ctx.user.id,
                    cr.impact.newRequirements.map((q) => ({
                        statement: q.statement,
                        priority: q.priority,
                        source: crCode(cr.number),
                        suggested: false,
                        origin: "manual" as const,
                    })),
                )
                .catch(() => undefined);
        const names = await this.names.names([agreed.by].filter((x): x is string => !!x));
        await this.decisions
            .recordAppliedChange(ctx, project.id, {
                changes: lines,
                reason: cr.title,
                agreedBy: agreed.byName ?? (agreed.by ? (names.get(agreed.by) ?? null) : null),
                agreedHow: agreed.mode === "outside" ? agreed.how : null,
                agreedOn: agreed.on,
                version,
                changeRequest: { id: cr.id, code: crCode(cr.number), title: cr.title, agreed: agreedText(agreed, names) },
            })
            .catch(() => undefined);
        await this.record(ctx, cr, "applied", { version, agreed: agreedText(agreed, names), changes: lines, created: createdIds.length });
        void after;
        return ok({ version });
    }

    /* --------------------------- Broadcast (M11.06) --------------------------- */

    private async beforeAfter(cr: ChangeRequestRecord): Promise<{ before: PlanSnapshot; after: PlanSnapshot } | null> {
        if (!cr.baselineVersion || cr.baselineVersion < 2) return null;
        const [b, a] = await Promise.all([this.plans.baseline(cr.projectId, cr.baselineVersion - 1), this.plans.baseline(cr.projectId, cr.baselineVersion)]);
        return b && a ? { before: b.snapshot, after: a.snapshot } : null;
    }

    /** The drafted message, who is preselected, and each internal person's own part. */
    async broadcastDraft(ctx: Ctx, id: string, useAi = false) {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        const { cr, project } = found;
        if (cr.status !== "applied") return fail("invalid", "Broadcast once the change is applied.");
        const [pair, members] = await Promise.all([this.beforeAfter(cr), this.members(project.id)]);
        if (!pair) return fail("invalid", "We couldn't find the plan before and after this change.");
        const { calendar } = PlanService.calendarFor(ctx.company.settings);
        const preview = previewChange(inPlan(pair.before), cr.impact.ops, calendar);
        const mine = personalChanges(inPlan(pair.before), inPlan(pair.after), cr.createdItemIds);
        const touchesClient =
            [...new Set([...preview.added, ...preview.moved, ...preview.removed])].some(
                (itemId) => (pair.after.items.find((i) => i.id === itemId) ?? pair.before.items.find((i) => i.id === itemId))?.clientVisible,
            ) || preview.milestones.length > 0;
        const active = members.filter((m) => m.active && m.userId !== ctx.user.id);
        const recipients = active
            .filter((m) => m.role !== "client" || touchesClient)
            .map((m) => ({
                userId: m.userId,
                name: m.name,
                role: m.role,
                selected: m.role !== "client" ? true : touchesClient,
                own: m.role === "client" ? [] : personalLines(mine.get(m.userId) ?? []),
            }));
        let message = draftBroadcast({ code: crCode(cr.number), title: cr.title, reason: cr.reason, lines: preview.lines, milestones: preview.milestones });
        let aiNote: string | null = null;
        if (useAi) {
            const res = await this.ai.askText(
                {
                    companyId: ctx.company.id,
                    userId: ctx.user.id,
                    feature: "change_broadcast",
                    inputRef: `${id}:${cr.baselineVersion}`,
                    projectId: cr.projectId,
                },
                { system: BROADCAST_SYSTEM, prompt: message, maxTokens: 700 },
            );
            if (res.ok) message = plainText(res.data).slice(0, 5000);
            else aiNote = `${res.message} The message was drafted without AI.`;
        }
        return ok({ message, recipients, aiNote, sentAt: cr.broadcastAt });
    }

    async broadcast(ctx: Ctx, id: string, input: z.infer<typeof broadcastSchema>): Promise<Result<{ sent: number }>> {
        const found = await this.load(id);
        if (!found) return fail("not_found", NOT_FOUND);
        const { cr, project } = found;
        if (!(await this.plans.canApprove(project.id))) return fail("not_pm", PM_ONLY);
        if (cr.status !== "applied") return fail("invalid", "Broadcast once the change is applied.");
        const [pair, members] = await Promise.all([this.beforeAfter(cr), this.members(project.id)]);
        const byId = new Map(members.filter((m) => m.active).map((m) => [m.userId, m]));
        const chosen = input.recipients.filter((r) => byId.has(r));
        if (!chosen.length) return fail("invalid", "Pick people on this project.");
        const mine = pair ? personalChanges(inPlan(pair.before), inPlan(pair.after), cr.createdItemIds) : new Map();
        const link = `/projects/${project.id}/changes/${cr.id}`;
        // Each internal person's copy lists their own affected work with old and new dates.
        for (const userId of chosen) {
            const m = byId.get(userId)!;
            const own = m.role === "client" ? [] : personalLines(mine.get(userId) ?? []);
            await this.notifications.notify(sender(ctx), {
                type: "change_broadcast",
                recipients: [userId],
                projectId: project.id,
                title: `Plan change on ${project.name}: ${cr.title}`,
                body: `${input.message}${own.length ? `\n\nYour work:\n${own.map((l) => `- ${l}`).join("\n")}` : ""}`,
                link: m.role === "client" ? "/portal" : link,
                reason: m.role === "client" ? "you are a client contact on this project" : "you work on this project",
                inApp: true,
                email: true,
            });
        }
        const r = await this.repo.update(id, { broadcastAt: new Date().toISOString() });
        if (!r.ok) return r as Result<never>;
        await this.record(ctx, cr, "broadcast", { recipients: chosen.length });
        return ok({ sent: chosen.length });
    }

    /* --------------------------- Needs your attention --------------------------- */

    /** Deferred requests whose revisit date has come (M11.03). */
    deferredDue(projectIds: string[], today: string) {
        return this.repo.deferredDue(projectIds, today);
    }

    /** Proposed ops that still reference the plan (used by screens to show a removed item). */
    static stale(ops: readonly ChangeOp[], plan: readonly PlanItem[]) {
        const ids = new Set(plan.map((i) => i.id));
        return ops.filter((o) => (o.op === "move" || o.op === "remove") && !ids.has(o.itemId) && !isNewId(o.itemId));
    }
}
