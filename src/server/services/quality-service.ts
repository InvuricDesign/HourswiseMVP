import { z } from "zod";
import { fileTypeOf } from "@/lib/files";
import { todayIn } from "@/lib/time-zones";
import type { CompanyRecord } from "@/server/domain/company";
import { type PlanItem, inPlan } from "@/server/domain/plan";
import {
    DEFECT_STATUS_LABELS,
    type DefectInput,
    type DefectRecord,
    type DefectStatus,
    type DemoFeedback,
    type DemoRecord,
    type EvidenceRecord,
    type EvidenceRule,
    type EvidenceState,
    type SignOffRecord,
    type TestCase,
    type TestRun,
    checkDefect,
    checkDraftCases,
    checkLink,
    defectCode,
    defectFromFailure,
    defectMoves,
    evidenceState,
    isBlockingDefect,
    isOpenDefect,
    needsReason,
    runLine,
    signOffSummary,
} from "@/server/domain/quality";
import type { AuthUser } from "@/server/domain/user";
import type { DocumentStorage, PlanRepository, PlanRequirement, QualityRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
import type { NotificationEvent, NotificationSender } from "@/server/services/notification-service";

type Ctx = { user: AuthUser; company: CompanyRecord };
type Notifier = { notify(from: NotificationSender, event: NotificationEvent): Promise<unknown> };
type ClientUser = { userId: string; name: string; approver: boolean };

/** What QualityService needs from other services, wired in container.ts. */
export type QualityHooks = {
    clientUsers(projectId: string): Promise<ClientUser[]>;
    requestSignOff(
        ctx: Ctx,
        projectId: string,
        input: { subjectId: string; version: number; title: string; summary: string; recipients: string[]; dueDate: string | null },
    ): Promise<Result<{ sent: number }>>;
    captureChange(
        ctx: Ctx,
        projectId: string,
        input: { title: string; description: string; requestedByUser: string | null; itemIds: string[] },
    ): Promise<Result<{ id: string; number: number }>>;
};

const sender = ({ user, company }: Ctx): NotificationSender => ({ companyId: company.id, workspaceName: company.name, replyTo: user.email, actorId: user.id });
const PM_ONLY = "Only the project's PM or an Admin can do that.";
const NOT_FOUND = "We couldn't find that. It may have been removed.";
const quality = (projectId: string, tab: string, extra = "") => `/projects/${projectId}/quality?tab=${tab}${extra}`;

export type DeliverableQuality = {
    id: string;
    title: string;
    type: string;
    status: string;
    ownerId: string | null;
    evidence: EvidenceState;
    latestRun: TestRun | null;
    line: string;
    openDefects: number;
    blocking: number;
    cases: number;
    signOff: SignOffRecord["status"] | null;
};

export type QualityView = {
    userId: string;
    canManage: boolean;
    canWork: boolean;
    rule: EvidenceRule;
    aiAvailable: boolean;
    deliverables: DeliverableQuality[];
    items: { id: string; title: string; type: string }[];
    defects: (DefectRecord & { ownerName: string | null; reporterName: string | null; itemTitle: string | null; moves: DefectStatus[] })[];
    cases: TestCase[];
    runs: TestRun[];
    evidence: (EvidenceRecord & { addedByName: string | null })[];
    demos: (DemoRecord & { itemTitle: string | null; feedback: DemoFeedback[] })[];
    signOffs: (SignOffRecord & { responseByName: string | null })[];
    members: { userId: string; name: string }[];
    clients: ClientUser[];
    requirements: PlanRequirement[];
};

export const draftCasesSchema = z.object({
    cases: z
        .array(z.object({ title: z.string(), steps: z.string().nullish(), expected: z.string().nullish(), requirement: z.union([z.string(), z.number()]) }))
        .max(60),
});

const DRAFT_SYSTEM = [
    "You write test cases for a deliverable from its requirements.",
    "Write short, concrete cases a tester can follow: a title, numbered steps and the expected result.",
    "Every case checks exactly one of the requirements given and names it by its code in the requirement field.",
    "Do not invent requirements, features or data that the requirements don't mention. At most 4 cases per requirement.",
].join(" ");

/** Quality and testing (Spec D M16): defects, evidence for Done, demos, test plans and UAT sign off. */
export class QualityService {
    constructor(
        private readonly repo: QualityRepository,
        private readonly plans: Pick<PlanRepository, "load" | "ownerChoices" | "canApprove" | "requirements">,
        private readonly projects: { findById(id: string): Promise<{ id: string; name: string; archivedAt: string | null; kind?: string } | null> },
        private readonly storage: DocumentStorage,
        private readonly ai: Pick<AIService, "askJSON" | "status">,
        private readonly notifications: Notifier,
        private readonly history: Pick<ChangeHistoryService, "recordEvent">,
        private readonly hooks: QualityHooks,
    ) {}

    /* ------------------------------ The Quality section ------------------------------ */

    async view(ctx: Ctx, projectId: string): Promise<QualityView | null> {
        const project = await this.projects.findById(projectId);
        if (!project) return null;
        const [plan, owners, approve, rule, defects, cases, runs, evidence, demos, feedback, signOffs, requirements, ai, clients] = await Promise.all([
            this.plans.load(projectId),
            this.plans.ownerChoices(projectId),
            this.plans.canApprove(projectId),
            this.repo.evidenceRule(projectId),
            this.repo.defects(projectId),
            this.repo.cases(projectId),
            this.repo.runs(projectId),
            this.repo.evidence(projectId),
            this.repo.demos(projectId),
            this.repo.feedback(projectId),
            this.repo.signOffs(projectId),
            this.plans.requirements(projectId),
            this.ai.status(ctx.company.id),
            this.hooks.clientUsers(projectId).catch(() => [] as ClientUser[]),
        ]);
        const archived = !!project.archivedAt;
        const canManage = approve && !archived;
        const canWork = !archived && ctx.company.role !== "leadership";
        const items = inPlan(plan).items.filter((i) => i.type !== "phase");
        const titles = new Map(items.map((i) => [i.id, i.title]));
        const names = new Map<string, string>([...owners.map((o) => [o.userId, o.name] as const), ...clients.map((c) => [c.userId, c.name] as const)]);
        const nameOf = (id: string | null) => (id ? (names.get(id) ?? (id === ctx.user.id ? (ctx.user.fullName ?? ctx.user.email) : "Former member")) : null);

        return {
            userId: ctx.user.id,
            canManage,
            canWork,
            rule,
            aiAvailable: ai.available,
            deliverables: QualityService.deliverables(items, rule, defects, cases, runs, evidence, signOffs),
            items: items.map((i) => ({ id: i.id, title: i.title, type: i.type })),
            defects: defects.map((d) => ({
                ...d,
                ownerName: nameOf(d.ownerId),
                reporterName: nameOf(d.reportedBy),
                itemTitle: d.planItemId ? (titles.get(d.planItemId) ?? null) : null,
                moves: canWork ? defectMoves(d, { userId: ctx.user.id, isPm: canManage }) : [],
            })),
            cases,
            runs,
            evidence: evidence.map((e) => ({ ...e, addedByName: nameOf(e.addedBy) })),
            demos: demos.map((d) => ({
                ...d,
                itemTitle: d.planItemId ? (titles.get(d.planItemId) ?? null) : null,
                feedback: feedback.filter((f) => f.demoId === d.id),
            })),
            signOffs: signOffs.map((s) => ({ ...s, responseByName: nameOf(s.responseBy) })),
            members: owners.map((o) => ({ userId: o.userId, name: o.name })),
            clients,
            requirements,
        };
    }

    /** One row per deliverable (and per task under All tasks): evidence, latest run, open defects, sign off. */
    static deliverables(
        items: readonly PlanItem[],
        rule: EvidenceRule,
        defects: readonly DefectRecord[],
        cases: readonly TestCase[],
        runs: readonly TestRun[],
        evidence: readonly EvidenceRecord[],
        signOffs: readonly SignOffRecord[],
    ): DeliverableQuality[] {
        const shown = items.filter((i) => i.type === "deliverable" || (rule === "all" && i.type === "task") || cases.some((c) => c.planItemId === i.id));
        return shown.map((i) => {
            const open = defects.filter((d) => d.planItemId === i.id && isOpenDefect(d.status));
            const latestRun = runs.filter((r) => r.planItemId === i.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
            const sign = signOffs.filter((s) => s.planItemIds.includes(i.id) && s.status !== "withdrawn").sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0];
            return {
                id: i.id,
                title: i.title,
                type: i.type,
                status: i.status,
                ownerId: i.ownerId,
                evidence: evidenceState(
                    rule,
                    i.type,
                    evidence.filter((e) => e.planItemId === i.id),
                ),
                latestRun,
                line: runLine(latestRun, open.length),
                openDefects: open.length,
                blocking: open.filter(isBlockingDefect).length,
                cases: cases.filter((c) => c.planItemId === i.id).length,
                signOff: sign?.status ?? null,
            };
        });
    }

    /** Evidence state per item that needs or has evidence, for the plan's item panel (M16.02 "Waiting for evidence"). */
    async evidenceStates(projectId: string, items: readonly { id: string; type: string; review: string | null }[]): Promise<Record<string, EvidenceState>> {
        const [rule, evidence] = await Promise.all([this.repo.evidenceRule(projectId), this.repo.evidence(projectId)]);
        const out: Record<string, EvidenceState> = {};
        for (const i of items) {
            if (i.review !== null || i.type === "phase") continue;
            const state = evidenceState(
                rule,
                i.type,
                evidence.filter((e) => e.planItemId === i.id),
            );
            if (state !== "not_needed") out[i.id] = state;
        }
        return out;
    }

    rule(projectId: string): Promise<EvidenceRule> {
        return this.repo.evidenceRule(projectId);
    }

    async setRule(ctx: Ctx, projectId: string, rule: EvidenceRule): Promise<Result<null>> {
        const r = await this.repo.setEvidenceRule(projectId, rule);
        if (r.ok) await this.history.recordEvent({ companyId: ctx.company.id, projectId, changedBy: ctx.user.id }, "project", projectId, "evidence_rule", rule);
        return r;
    }

    /* ------------------------------ Defects (M16.01) ------------------------------ */

    async reportDefect(
        ctx: Ctx,
        projectId: string,
        input: DefectInput & {
            origin?: "team" | "demo" | "test_run" | "sign_off";
            testResultId?: string | null;
            demoId?: string | null;
            signOffId?: string | null;
        },
    ): Promise<Result<{ id: string; number: number }>> {
        const problem = checkDefect(input);
        if (problem) return fail("invalid", problem);
        if (input.ownerId && !(await this.plans.ownerChoices(projectId)).some((o) => o.userId === input.ownerId))
            return fail("invalid", "Pick an owner who is on the project team.");
        const saved = await this.repo.addDefect(ctx.company.id, ctx.user.id, projectId, { ...input, origin: input.origin ?? "team" });
        if (!saved.ok) return saved;
        if (input.testResultId) await this.repo.linkResultDefect(input.testResultId, saved.data.id);
        await this.history.recordEvent(
            { companyId: ctx.company.id, projectId, changedBy: ctx.user.id },
            "defect",
            saved.data.id,
            "created",
            input.title.trim(),
        );
        if (input.ownerId && input.ownerId !== ctx.user.id) await this.tellOwner(ctx, projectId, input.ownerId, saved.data.id, saved.data.number, input.title);
        return saved;
    }

    async updateDefect(ctx: Ctx, id: string, patch: Partial<DefectInput>): Promise<Result<{ projectId: string }>> {
        const d = await this.repo.defect(id);
        if (!d) return fail("not_found", NOT_FOUND);
        const problem = checkDefect({ ...d, ...patch } as DefectInput);
        if (problem) return fail("invalid", problem);
        const r = await this.repo.updateDefect(id, patch);
        if (!r.ok) return r as Result<never>;
        if (patch.ownerId && patch.ownerId !== d.ownerId && patch.ownerId !== ctx.user.id)
            await this.tellOwner(ctx, d.projectId, patch.ownerId, d.id, d.number, patch.title ?? d.title);
        return ok({ projectId: d.projectId });
    }

    /** Status changes follow `defectMoves`; Won't fix and Declined need a reason. The database checks the same. */
    async moveDefect(ctx: Ctx, id: string, to: DefectStatus, reason: string | null): Promise<Result<{ projectId: string }>> {
        const d = await this.repo.defect(id);
        if (!d) return fail("not_found", NOT_FOUND);
        const isPm = await this.plans.canApprove(d.projectId);
        if (!defectMoves(d, { userId: ctx.user.id, isPm }).includes(to))
            return fail("not_allowed", to === "verified" ? "Only the person who reported it or the PM can mark it Verified." : PM_ONLY);
        if (needsReason(to) && !reason?.trim()) return fail("invalid", "Say why, so the reporter understands.");
        const r = await this.repo.updateDefect(id, { status: to, statusReason: needsReason(to) ? reason!.trim().slice(0, 1000) : d.statusReason });
        if (!r.ok) return r as Result<never>;
        await this.history.recordEvent(
            { companyId: ctx.company.id, projectId: d.projectId, changedBy: ctx.user.id },
            "defect",
            d.id,
            "status",
            `${d.status} to ${to}`,
        );
        const recipients = new Set<string>();
        if (d.reportedBy && d.reportedBy !== ctx.user.id && ["open", "declined", "fixed", "verified", "closed", "wont_fix"].includes(to))
            recipients.add(d.reportedBy);
        if (d.ownerId && d.ownerId !== ctx.user.id && to === "open" && d.status !== "new") recipients.add(d.ownerId);
        if (recipients.size)
            await this.notifications.notify(sender(ctx), {
                type: "defect_status",
                recipients: [...recipients],
                projectId: d.projectId,
                title: `${defectCode(d.number)} ${d.title}: ${DEFECT_STATUS_LABELS[to]}`,
                body: needsReason(to) ? reason : null,
                link:
                    d.fromClient && d.reportedBy && recipients.has(d.reportedBy)
                        ? `/portal/projects/${d.projectId}?tab=reports`
                        : quality(d.projectId, "defects", `&defect=${d.id}`),
                reason: "you reported or own this defect",
                inApp: true,
                email: d.fromClient || to === "declined",
            });
        return ok({ projectId: d.projectId });
    }

    async attachToDefect(ctx: Ctx, id: string, file: File): Promise<Result<{ projectId: string }>> {
        const d = await this.repo.defect(id);
        if (!d) return fail("not_found", NOT_FOUND);
        if (d.attachments.length >= 10) return fail("too_many", "A defect can hold up to 10 attachments.");
        const up = await this.storage.upload(ctx.company.id, `quality/${d.projectId}`, file);
        if (!up.ok) return up as Result<never>;
        const r = await this.repo.updateDefect(id, { attachments: [...d.attachments, { path: up.data.path, fileName: up.data.fileName }] });
        return r.ok ? ok({ projectId: d.projectId }) : (r as Result<never>);
    }

    async defectFileLink(id: string, path: string): Promise<Result<string>> {
        const d = await this.repo.defect(id);
        const file = d?.attachments.find((a) => a.path === path);
        if (!file) return fail("not_found", "That file isn't on this defect.");
        return this.storage.signedUrl(file.path, file.fileName, true);
    }

    private async tellOwner(ctx: Ctx, projectId: string, ownerId: string, id: string, number: number, title: string) {
        await this.notifications.notify(sender(ctx), {
            type: "defect_assigned",
            recipients: [ownerId],
            projectId,
            title: `${defectCode(number)} is yours: ${title}`,
            link: quality(projectId, "defects", `&defect=${id}`),
            reason: "you own this defect",
            inApp: true,
            email: true,
        });
    }

    /* ------------------------------ Evidence (M16.02) ------------------------------ */

    async addEvidence(
        ctx: Ctx,
        projectId: string,
        input: {
            planItemId: string;
            kind: "file" | "link" | "test_run" | "demo";
            file?: File | null;
            link?: string | null;
            testRunId?: string | null;
            demoId?: string | null;
            note?: string | null;
        },
    ): Promise<Result<{ id: string }>> {
        if (input.kind === "link") {
            const bad = checkLink(input.link ?? "");
            if (bad) return fail("invalid", bad);
        }
        if (input.kind === "test_run" && !input.testRunId) return fail("invalid", "Pick a test run.");
        if (input.kind === "demo" && !input.demoId) return fail("invalid", "Pick a demo.");
        let stored: { path: string; fileName: string } | null = null;
        if (input.kind === "file") {
            if (!input.file) return fail("invalid", "Choose a file.");
            const up = await this.storage.upload(ctx.company.id, `quality/${projectId}`, input.file);
            if (!up.ok) return up as Result<never>;
            stored = up.data;
        }
        const r = await this.repo.addEvidence(ctx.company.id, ctx.user.id, projectId, {
            planItemId: input.planItemId,
            kind: input.kind,
            filePath: stored?.path ?? null,
            fileName: stored?.fileName ?? null,
            link: input.kind === "link" ? input.link!.trim() : null,
            testRunId: input.kind === "test_run" ? input.testRunId : null,
            demoId: input.kind === "demo" ? input.demoId : null,
            note: input.note ?? null,
        });
        if (!r.ok && stored) await this.storage.remove(stored.path);
        return r;
    }

    async reviewEvidence(ctx: Ctx, projectId: string, id: string, verdict: "verified" | "sent_back", comment: string | null): Promise<Result<null>> {
        if (verdict === "sent_back" && !comment?.trim()) return fail("invalid", "Say what is missing, so it can be fixed.");
        const all = await this.repo.evidence(projectId);
        const e = all.find((x) => x.id === id);
        if (!e) return fail("not_found", NOT_FOUND);
        const r = await this.repo.reviewEvidence(id, verdict, comment);
        if (!r.ok) return r;
        if (verdict === "sent_back" && e.addedBy && e.addedBy !== ctx.user.id)
            await this.notifications.notify(sender(ctx), {
                type: "evidence_sent_back",
                recipients: [e.addedBy],
                projectId,
                title: "Your evidence was sent back",
                body: comment,
                link: `/projects/${projectId}/plan?item=${e.planItemId}`,
                reason: "you added this evidence",
                inApp: true,
                email: true,
            });
        return ok(null);
    }

    removeEvidence(id: string) {
        return this.repo.removeEvidence(id);
    }

    async evidenceFileLink(projectId: string, id: string): Promise<Result<string>> {
        const e = (await this.repo.evidence(projectId)).find((x) => x.id === id);
        if (!e?.filePath) return fail("not_found", "That file isn't there any more.");
        return this.storage.signedUrl(e.filePath, e.fileName ?? "Evidence", true);
    }

    /* ------------------------------ Test plans (M16.04) ------------------------------ */

    async addCase(
        ctx: Ctx,
        projectId: string,
        c: { planItemId: string; title: string; steps?: string | null; expected?: string | null; requirementId?: string | null },
    ) {
        if (!c.title.trim()) return fail("invalid", "Give the test case a title.");
        return this.repo.addCases(ctx.company.id, ctx.user.id, projectId, [
            {
                planItemId: c.planItemId,
                title: c.title.slice(0, 300),
                steps: c.steps ?? null,
                expected: c.expected ?? null,
                requirementId: c.requirementId ?? null,
                origin: "manual",
            },
        ]);
    }

    updateCase(id: string, patch: { title?: string; steps?: string | null; expected?: string | null; requirementId?: string | null }) {
        if (patch.title !== undefined && !patch.title.trim()) return Promise.resolve(fail("invalid", "Give the test case a title."));
        return this.repo.updateCase(id, patch);
    }

    removeCase(id: string) {
        return this.repo.removeCase(id);
    }

    /**
     * Draft test cases (AI, optional) from the requirements linked to the deliverable. Nothing is saved:
     * the person keeps the ones they want (`keepCases`). Without linked requirements there is nothing to draft from.
     */
    async draftCases(
        ctx: Ctx,
        projectId: string,
        planItemId: string,
    ): Promise<Result<{ cases: { title: string; steps: string | null; expected: string | null; requirementId: string; requirementCode: string }[] }>> {
        const [plan, requirements] = await Promise.all([this.plans.load(projectId), this.plans.requirements(projectId)]);
        const item = plan.items.find((i) => i.id === planItemId);
        if (!item) return fail("not_found", NOT_FOUND);
        const linked = requirements.filter((r) => item.requirementIds.includes(r.id));
        if (!linked.length) return fail("no_requirements", "Link requirements to this deliverable first, or write the test cases yourself.");
        const result = await this.ai.askJSON(
            { companyId: ctx.company.id, userId: ctx.user.id, feature: "test_cases", inputRef: planItemId, projectId },
            {
                system: DRAFT_SYSTEM,
                prompt: [`Deliverable: ${item.title}`, "Requirements:", ...linked.map((r) => `${r.code}: ${r.statement}`)].join("\n"),
                schema: draftCasesSchema,
                maxTokens: 3000,
            },
        );
        if (!result.ok) return fail("ai_unavailable", `${result.message} You can write the test cases yourself.`);
        const cases = checkDraftCases(result.data, linked);
        if (!cases.length) return fail("ai_empty", "AI didn't produce usable test cases. Write them yourself, or try again.");
        const codes = new Map(linked.map((r) => [r.id, r.code]));
        return ok({ cases: cases.map((c) => ({ ...c, requirementCode: codes.get(c.requirementId) ?? "" })) });
    }

    /** The reviewed AI cases the person kept. Only linked requirements are accepted. */
    async keepCases(
        ctx: Ctx,
        projectId: string,
        planItemId: string,
        cases: { title: string; steps: string | null; expected: string | null; requirementId: string }[],
    ) {
        const plan = await this.plans.load(projectId);
        const item = plan.items.find((i) => i.id === planItemId);
        if (!item) return fail("not_found", NOT_FOUND);
        const keep = cases.filter((c) => c.title.trim() && item.requirementIds.includes(c.requirementId)).slice(0, 60);
        if (!keep.length) return fail("invalid", "Pick at least one test case to keep.");
        return this.repo.addCases(
            ctx.company.id,
            ctx.user.id,
            projectId,
            keep.map((c) => ({ ...c, planItemId, origin: "ai" as const })),
        );
    }

    async recordRun(ctx: Ctx, projectId: string, planItemId: string, results: { caseId: string; result: "pass" | "fail" | "blocked"; note: string | null }[]) {
        const cases = (await this.repo.cases(projectId)).filter((c) => c.planItemId === planItemId);
        if (!cases.length) return fail("invalid", "Add test cases first.");
        const given = new Map(results.map((r) => [r.caseId, r]));
        if (cases.some((c) => !given.has(c.id))) return fail("invalid", "Mark every test case Pass, Fail or Blocked.");
        const r = await this.repo.recordRun(
            planItemId,
            cases.map((c) => given.get(c.id)!),
        );
        if (r.ok)
            await this.history.recordEvent({ companyId: ctx.company.id, projectId, changedBy: ctx.user.id }, "test_run", r.data.id, "recorded", planItemId);
        return r;
    }

    /** Create defect from a failed case, prefilled (M16.04). */
    async defectFromResult(ctx: Ctx, projectId: string, resultId: string, severity?: DefectInput["severity"]) {
        const [runs, cases] = await Promise.all([this.repo.runs(projectId), this.repo.cases(projectId)]);
        const run = runs.find((r) => r.results.some((x) => x.id === resultId));
        const result = run?.results.find((x) => x.id === resultId);
        if (!run || !result) return fail("not_found", NOT_FOUND);
        if (result.defectId) return fail("exists", "A defect was already created for this failure.");
        const c = cases.find((x) => x.id === result.caseId) ?? { title: result.title, steps: null, expected: null, requirementId: null };
        const input = defectFromFailure(c, run.planItemId, result.note);
        return this.reportDefect(ctx, projectId, { ...input, severity: severity ?? input.severity, origin: "test_run", testResultId: result.id });
    }

    /* ------------------------------ Demos (M16.03) ------------------------------ */

    async addDemo(
        ctx: Ctx,
        projectId: string,
        input: { planItemId: string | null; title: string; link: string | null; file: File | null; notes: string | null; sharedWith: string[] },
    ): Promise<Result<{ id: string }>> {
        if (!input.title.trim()) return fail("invalid", "Give the demo a title.");
        if (!input.link?.trim() && !input.file) return fail("invalid", "Paste a link or upload a video.");
        if (input.link?.trim()) {
            const bad = checkLink(input.link);
            if (bad) return fail("invalid", bad);
        }
        const clients = await this.hooks.clientUsers(projectId);
        if (!input.sharedWith.every((u) => clients.some((c) => c.userId === u))) return fail("invalid", "Pick client users on this project.");
        let stored: { path: string; fileName: string } | null = null;
        if (input.file) {
            if (fileTypeOf(input.file.name)?.kind !== "video") return fail("invalid", "Upload a video (MP4, MOV or WebM), or paste a link.");
            const up = await this.storage.upload(ctx.company.id, `quality/${projectId}`, input.file);
            if (!up.ok) return up as Result<never>;
            stored = up.data;
        }
        const r = await this.repo.addDemo(ctx.company.id, ctx.user.id, projectId, {
            planItemId: input.planItemId,
            title: input.title.trim().slice(0, 200),
            link: input.link?.trim() || null,
            filePath: stored?.path ?? null,
            fileName: stored?.fileName ?? null,
            notes: input.notes,
            sharedWith: input.sharedWith,
        });
        if (!r.ok) {
            if (stored) await this.storage.remove(stored.path);
            return r;
        }
        if (input.sharedWith.length) await this.tellClients(ctx, projectId, input.sharedWith, input.title);
        return r;
    }

    async shareDemo(ctx: Ctx, projectId: string, id: string, sharedWith: string[]): Promise<Result<null>> {
        const demo = (await this.repo.demos(projectId)).find((d) => d.id === id);
        if (!demo) return fail("not_found", NOT_FOUND);
        const clients = await this.hooks.clientUsers(projectId);
        if (!sharedWith.every((u) => clients.some((c) => c.userId === u))) return fail("invalid", "Pick client users on this project.");
        const r = await this.repo.shareDemo(id, sharedWith);
        if (!r.ok) return r;
        const added = sharedWith.filter((u) => !demo.sharedWith.includes(u));
        if (added.length) await this.tellClients(ctx, projectId, added, demo.title);
        return ok(null);
    }

    removeDemo(id: string) {
        return this.repo.removeDemo(id);
    }

    async demoFileLink(projectId: string, id: string): Promise<Result<string>> {
        const demo = (await this.repo.demos(projectId)).find((d) => d.id === id);
        if (!demo?.filePath) return fail("not_found", "That video isn't there any more.");
        return this.storage.signedUrl(demo.filePath, demo.fileName ?? "Demo", false);
    }

    /** Feedback becomes a defect, a change request, or is noted (M16.03 step 3). */
    async handleFeedback(ctx: Ctx, projectId: string, feedbackId: string, outcome: "noted" | "defect" | "change_request", severity?: DefectInput["severity"]) {
        const [feedback, demos] = await Promise.all([this.repo.feedback(projectId), this.repo.demos(projectId)]);
        const f = feedback.find((x) => x.id === feedbackId);
        const demo = f ? demos.find((d) => d.id === f.demoId) : null;
        if (!f || !demo) return fail("not_found", NOT_FOUND);
        if (f.outcome) return fail("done", "This feedback was already handled.");
        const title = `${demo.title}: ${f.body.split("\n")[0]}`.slice(0, 200);
        let outcomeId: string | null = null;
        if (outcome === "defect") {
            const d = await this.reportDefect(ctx, projectId, {
                title,
                actual: f.body.slice(0, 2000),
                severity: severity ?? "medium",
                planItemId: demo.planItemId,
                origin: "demo",
                demoId: demo.id,
            });
            if (!d.ok) return d;
            outcomeId = d.data.id;
        } else if (outcome === "change_request") {
            const c = await this.hooks.captureChange(ctx, projectId, {
                title,
                description: `From demo feedback by ${f.authorName}:\n${f.body}`.slice(0, 5000),
                requestedByUser: f.authorId,
                itemIds: demo.planItemId ? [demo.planItemId] : [],
            });
            if (!c.ok) return c;
            outcomeId = c.data.id;
        }
        const r = await this.repo.setFeedbackOutcome(feedbackId, ctx.user.id, outcome, outcomeId);
        return r.ok ? ok({ outcomeId }) : r;
    }

    private async tellClients(ctx: Ctx, projectId: string, to: string[], title: string) {
        await this.notifications.notify(sender(ctx), {
            type: "demo_shared",
            recipients: to,
            projectId,
            title: `A demo is ready for you: ${title}`,
            body: "Watch it and leave your feedback in the portal.",
            link: `/portal/projects/${projectId}?tab=reports`,
            actionLabel: "Watch the demo",
            reason: "the team shared a demo with you",
            inApp: true,
            email: true,
        });
    }

    /* ------------------------------ UAT sign off (M16.05) ------------------------------ */

    /** What the sign off would say, and the warning for open Critical defects (the PM can still send). */
    async signOffPreview(projectId: string, itemIds: string[]): Promise<Result<{ summary: string; criticalOpen: number; titles: string[] }>> {
        const [plan, defects, runs] = await Promise.all([this.plans.load(projectId), this.repo.defects(projectId), this.repo.runs(projectId)]);
        const items = inPlan(plan).items.filter((i) => itemIds.includes(i.id) && i.type !== "phase");
        if (!items.length || items.length !== new Set(itemIds).size) return fail("invalid", "Pick the deliverables to sign off.");
        const parts = items.map((i) => {
            const open = defects.filter((d) => d.planItemId === i.id && isOpenDefect(d.status) && d.status !== "new");
            const run = runs.filter((r) => r.planItemId === i.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
            return { title: i.title, run, openDefects: open };
        });
        const criticalOpen = parts.reduce((n, p) => n + p.openDefects.filter((d) => d.severity === "critical").length, 0);
        return ok({ summary: signOffSummary(parts), criticalOpen, titles: items.map((i) => i.title) });
    }

    async sendSignOff(
        ctx: Ctx,
        projectId: string,
        input: { itemIds: string[]; recipients: string[]; dueDate: string | null },
    ): Promise<Result<{ id: string }>> {
        if (!input.recipients.length) return fail("invalid", "Pick a client Approver.");
        const clients = await this.hooks.clientUsers(projectId);
        if (!input.recipients.every((r) => clients.some((c) => c.userId === r && c.approver)))
            return fail("invalid", "Sign off goes to client users with Approver.");
        const preview = await this.signOffPreview(projectId, input.itemIds);
        if (!preview.ok) return preview;
        const saved = await this.repo.addSignOff(ctx.company.id, ctx.user.id, projectId, {
            planItemIds: [...new Set(input.itemIds)],
            titles: preview.data.titles,
            summary: preview.data.summary,
            criticalOpen: preview.data.criticalOpen,
            recipients: input.recipients,
        });
        if (!saved.ok) return saved;
        const title = `Sign off: ${preview.data.titles.join(", ")}`.slice(0, 300);
        const sent = await this.hooks.requestSignOff(ctx, projectId, {
            subjectId: saved.data.id,
            version: saved.data.version,
            title,
            summary: preview.data.summary,
            recipients: input.recipients,
            dueDate: input.dueDate && input.dueDate >= todayIn(ctx.company.timezone ?? null) ? input.dueDate : null,
        });
        if (!sent.ok) return sent;
        await this.history.recordEvent({ companyId: ctx.company.id, projectId, changedBy: ctx.user.id }, "sign_off", saved.data.id, "sent", title);
        return ok({ id: saved.data.id });
    }

    /** A rejected sign off's reason becomes a defect (M16.05 step 2). */
    async defectFromRejection(ctx: Ctx, projectId: string, signOffId: string, severity?: DefectInput["severity"]) {
        const s = (await this.repo.signOffs(projectId)).find((x) => x.id === signOffId);
        if (!s || s.status !== "rejected") return fail("not_found", "Only a rejected sign off can become a defect.");
        return this.reportDefect(ctx, projectId, {
            title: `Sign off rejected: ${s.titles.join(", ")}`.slice(0, 200),
            actual: s.responseReason,
            severity: severity ?? "high",
            planItemId: s.planItemIds[0] ?? null,
            origin: "sign_off",
            signOffId: s.id,
        });
    }
}

/** The client's side of quality (M16.01, M16.03): demos shared with them, feedback, defects they report. */
export class PortalQualityService {
    constructor(
        private readonly repo: import("@/server/ports").PortalQualityRepository,
        private readonly storage: Pick<DocumentStorage, "signedUrl">,
    ) {}

    async view(projectId: string, as: string | null = null) {
        const [demos, defects] = await Promise.all([this.repo.demos(projectId, as), this.repo.defects(projectId, as)]);
        return { demos, defects };
    }

    async demoLink(projectId: string, demoId: string): Promise<Result<string>> {
        const file = await this.repo.demoFile(projectId, demoId);
        if (!file) return fail("not_found", "That video isn't available.");
        return this.storage.signedUrl(file.path, file.fileName, false);
    }

    feedback(demoId: string, body: string): Promise<Result<null>> {
        if (!body.trim()) return Promise.resolve(fail("invalid", "Write your feedback first."));
        return this.repo.feedback(demoId, body.trim().slice(0, 4000));
    }

    reportDefect(
        projectId: string,
        d: {
            title: string;
            steps: string | null;
            expected: string | null;
            actual: string | null;
            severity: string;
            demoId: string | null;
            signOffId: string | null;
        },
    ) {
        const problem = checkDefect({ title: d.title, severity: d.severity as DefectInput["severity"] });
        if (problem) return Promise.resolve(fail("invalid", problem) as Result<{ id: string; number: number }>);
        return this.repo.reportDefect(projectId, d);
    }
}
