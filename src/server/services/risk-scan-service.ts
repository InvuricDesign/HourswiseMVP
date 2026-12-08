import { todayIn } from "@/lib/time-zones";
import type { CompanyRecord } from "@/server/domain/company";
import type { SummaryPartView } from "@/server/domain/documents";
import type { HealthView } from "@/server/domain/health";
import { PlanGraph, inPlan } from "@/server/domain/plan";
import type { ProjectRecord } from "@/server/domain/project";
import { isOpenStatus } from "@/server/domain/risk";
import {
    NOT_ENOUGH,
    SCAN_SYSTEM,
    type ScanFact,
    type ScanSuggestion,
    checkScan,
    enoughHistory,
    factsHash,
    scanFacts,
    scanSchema,
} from "@/server/domain/risk-scan";
import type { AuthUser } from "@/server/domain/user";
import type { CheckInRepository, DocumentRepository, PlanRepository, ProjectRepository, RiskRepository, RiskScanRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import { staleFor } from "@/server/services/check-in-service";
import type { RiskService } from "@/server/services/execution-services";
import { PlanService } from "@/server/services/plan-service";

type Ctx = { user: AuthUser; company: CompanyRecord };

export type ScanView = {
    suggestions: (ScanSuggestion & { evidence: ScanFact[] })[];
    scannedAt: string;
    /** The facts were the same as last time, so the earlier scan was shown again without AI. */
    reused: boolean;
};

/**
 * AI risk scan (Spec C M10.05), on request only. Hourswise builds numbered facts from stored data;
 * AI suggests up to 7 risks that cite them. Keep puts one in the register as Open with the suggested
 * ratings to confirm; Dismiss hides it while its facts read the same. When nothing changed since the
 * last scan, that scan is shown again and no AI is used.
 */
export class RiskScanService {
    constructor(
        private readonly scans: RiskScanRepository,
        private readonly plans: Pick<PlanRepository, "load" | "canApprove" | "baselines">,
        private readonly projects: Pick<ProjectRepository, "findById">,
        private readonly health: { forProject(project: ProjectRecord, company: CompanyRecord): Promise<HealthView> },
        private readonly activity: Pick<CheckInRepository, "activity" | "names">,
        private readonly risks: Pick<RiskRepository, "list">,
        private readonly riskService: Pick<RiskService, "raise">,
        private readonly sources: {
            gaps(company: CompanyRecord, projectId: string): Promise<{ gaps: { text: string; detail: string | null }[] }>;
            actions(
                company: CompanyRecord,
                projectId: string,
                me: string,
            ): Promise<{
                items: { title: string; dueDate: string | null; overdue: boolean; status: string; ownerId: string | null; ownerLabel: string | null }[];
                people: { userId: string; role: string }[];
            }>;
            changes(projectId: string): Promise<{ code: string; title: string; status: string; endEffect: number | null }[]>;
            summary(projectId: string): Promise<{ parts: SummaryPartView[] }>;
        },
        private readonly docRepo: Pick<DocumentRepository, "gaps">,
        private readonly ai: Pick<AIService, "askJSON">,
    ) {}

    /** The latest scan, with dismissed and kept suggestions left out. */
    async latest(projectId: string): Promise<ScanView | null> {
        const scan = await this.scans.latest(projectId);
        if (!scan) return null;
        return this.view(scan.suggestions, scan.facts, scan.createdAt, false);
    }

    private view(suggestions: ScanSuggestion[], facts: ScanFact[], at: string, reused: boolean): ScanView {
        const byId = new Map(facts.map((f) => [f.id, f]));
        return {
            suggestions: suggestions
                .filter((s) => s.state === "open")
                .map((s) => ({ ...s, evidence: s.factIds.map((f) => byId.get(f)).filter((f): f is ScanFact => !!f) })),
            scannedAt: at,
            reused,
        };
    }

    private async facts(ctx: Ctx, project: ProjectRecord) {
        const company = ctx.company;
        const today = todayIn(company.timezone ?? null);
        const { calendar } = PlanService.calendarFor(company.settings);
        const [snapshot, baselines, register, gaps, actions, changes, summary, docGaps, activity] = await Promise.all([
            this.plans.load(project.id),
            this.plans.baselines(project.id),
            this.risks.list(project.id),
            this.sources.gaps(company, project.id).catch(() => ({ gaps: [] })),
            this.sources.actions(company, project.id, ctx.user.id).catch(() => ({ items: [], people: [] })),
            this.sources.changes(project.id).catch(() => []),
            this.sources.summary(project.id).catch(() => ({ parts: [] as SummaryPartView[] })),
            this.docRepo.gaps(project.id).catch(() => []),
            this.activity.activity([project.id]).catch(() => new Map()),
        ]);
        const plan = inPlan(snapshot);
        const critical = new PlanGraph(plan.items, plan.dependencies, calendar).analyse().critical;
        const health = await this.health.forProject(project, company).catch(() => null);
        const firstBaseline = baselines.length ? baselines.reduce((m, b) => (b.version < m.version ? b : m)).approvedAt.slice(0, 10) : null;
        const clients = new Set(actions.people.filter((p) => p.role === "client").map((p) => p.userId));
        const list = (part: string) => {
            const v = summary.parts.find((p) => p.part === part)?.value;
            return v ? (v.kind === "text" ? [v.text] : v.items.map((i) => i.text)) : [];
        };
        const input = {
            projectId: project.id,
            today,
            cal: calendar,
            hasBaseline: baselines.length > 0,
            startedOn: project.startDate ?? firstBaseline,
            health,
            plan: plan.items,
            critical,
            stale: staleFor(plan.items, activity, project.healthSettings, company.settings, today),
            register,
            gaps: gaps.gaps,
            changes: changes.filter((c) => c.status !== "rejected"),
            clientActions: actions.items
                .filter((a) => a.status === "open" && a.ownerId && clients.has(a.ownerId))
                .map((a) => ({ title: a.title, dueDate: a.dueDate, overdue: a.overdue, owner: a.ownerLabel ?? "the client" })),
            summary: {
                assumptions: list("assumptions"),
                exclusions: list("exclusions"),
                openGaps: (docGaps as { status: string; text: string }[]).filter((g) => g.status === "open").map((g) => g.text),
            },
        };
        return { input, facts: scanFacts(input), register };
    }

    async scan(ctx: Ctx, projectId: string): Promise<Result<ScanView>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        if (!(await this.plans.canApprove(projectId))) return fail("not_pm", "Only the project's PM or an Admin can scan for risks.");
        const { input, facts, register } = await this.facts(ctx, project);
        if (!enoughHistory(input)) return fail("not_enough", NOT_ENOUGH);
        const hash = factsHash(facts);
        const [last, dismissed] = await Promise.all([this.scans.latest(projectId), this.scans.dismissed(projectId)]);
        // Nothing changed since the last scan: show it again, without AI (and without suggesting dismissed ones).
        if (last && last.factsHash === hash) return ok(this.view(last.suggestions, last.facts, last.createdAt, true));
        const res = await this.ai.askJSON(
            { companyId: ctx.company.id, userId: ctx.user.id, feature: "risk_scan", inputRef: `${projectId}:${hash}`, projectId },
            {
                system: SCAN_SYSTEM,
                prompt: [
                    `Today is ${input.today}.`,
                    `Facts:\n${facts.map((f) => `[${f.id}] ${f.text}`).join("\n")}`,
                    dismissed.size
                        ? `Dismissed before (only suggest again if the facts are different): ${
                              last?.suggestions
                                  .filter((s) => s.state === "dismissed")
                                  .map((s) => s.title)
                                  .join("; ") || "some suggestions"
                          }`
                        : "",
                ]
                    .filter(Boolean)
                    .join("\n\n"),
                schema: scanSchema,
                maxTokens: 2000,
            },
        );
        if (!res.ok) return fail(res.reason, `${res.message} You can still add risks to the register by hand.`);
        const suggestions = checkScan(res.data, facts, register, dismissed);
        const saved = await this.scans.save(ctx.company.id, ctx.user.id, projectId, { factsHash: hash, facts, suggestions });
        if (!saved.ok) return saved as Result<never>;
        return ok(this.view(suggestions, facts, new Date().toISOString(), false));
    }

    /** Keep: the suggestion enters the register as Open, with its ratings to confirm (M10.05). */
    async keep(ctx: Ctx, projectId: string, key: string): Promise<Result<{ riskId: string }>> {
        const scan = await this.scans.latest(projectId);
        const s = scan?.suggestions.find((x) => x.key === key && x.state === "open");
        if (!scan || !s) return fail("not_found", "That suggestion is no longer there. Scan again.");
        const byId = new Map(scan.facts.map((f) => [f.id, f]));
        const evidence = s.factIds.map((f) => byId.get(f)?.text).filter(Boolean);
        const raised = await this.riskService.raise(ctx, projectId, {
            type: "risk",
            title: s.title,
            description:
                `${s.reason}\n\nWhat this rests on:\n${evidence.map((e) => `- ${e}`).join("\n")}\n\nSuggested by the risk scan. Confirm the likelihood and impact.`.slice(
                    0,
                    4000,
                ),
            likelihood: s.likelihood,
            impact: s.impact,
            origin: "ai",
        });
        if (!raised.ok) return raised as Result<never>;
        await this.scans.updateSuggestions(
            scan.id,
            scan.suggestions.map((x) => (x.key === key ? { ...x, state: "kept" as const, riskId: raised.data.id } : x)),
        );
        return ok({ riskId: raised.data.id });
    }

    /** Dismiss: not suggested again while the facts it rests on read the same (M10.05). */
    async dismiss(ctx: Ctx, projectId: string, key: string, reason: string | null): Promise<Result<null>> {
        const scan = await this.scans.latest(projectId);
        const s = scan?.suggestions.find((x) => x.key === key && x.state === "open");
        if (!scan || !s) return fail("not_found", "That suggestion is no longer there. Scan again.");
        const d = await this.scans.dismiss(projectId, ctx.company.id, ctx.user.id, { signature: s.signature, title: s.title, reason: reason?.trim() || null });
        if (!d.ok) return d;
        return this.scans.updateSuggestions(
            scan.id,
            scan.suggestions.map((x) => (x.key === key ? { ...x, state: "dismissed" as const } : x)),
        );
    }

    /** Open register items, for screens that need to know what is already there. */
    async openRegisterCount(projectId: string) {
        return (await this.risks.list(projectId)).filter((r) => isOpenStatus(r.status)).length;
    }
}
