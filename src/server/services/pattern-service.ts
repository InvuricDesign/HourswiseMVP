import { z } from "zod";
import { todayIn } from "@/lib/time-zones";
import type { CompanyRecord } from "@/server/domain/company";
import { type Insight, type InsightKey, type InsightsResult, checkWording, insightLines, patterns } from "@/server/domain/patterns";
import type { AuthUser } from "@/server/domain/user";
import type { ReportRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import { PlanService } from "@/server/services/plan-service";

type Ctx = { user: AuthUser; company: CompanyRecord };

export type PatternHooks = {
    staleItems(ctx: Ctx, projectId: string): Promise<number>;
    canManage(projectId: string): Promise<boolean>;
};

const wordingSchema = z.object({ insights: z.array(z.object({ key: z.string(), text: z.string() })).max(10) });
const WORDING_SYSTEM = [
    "You reword project insights so a project manager understands them at a glance.",
    "Keep every number exactly as given. Add no facts, causes, names or advice. One or two short sentences each.",
    "Never mention individual people.",
].join(" ");

export type ProjectInsights = InsightsResult & { worded: boolean };

/**
 * Insights (Spec D M15.05): calculated in `domain/patterns.ts`, worded by AI once per set of facts (kept in
 * `insight_wordings`), with the calculated wording whenever AI is off or changes a number.
 */
export class PatternService {
    constructor(
        private readonly repo: Pick<ReportRepository, "patternFacts" | "wording" | "saveWording">,
        private readonly ai: Pick<AIService, "askJSON" | "status">,
        private readonly hooks: PatternHooks,
    ) {}

    async forProject(ctx: Ctx, projectId: string, opts: { word?: boolean } = {}): Promise<ProjectInsights> {
        const today = todayIn(ctx.company.timezone ?? null);
        const [raw, staleItems] = await Promise.all([this.repo.patternFacts(projectId, today), this.hooks.staleItems(ctx, projectId).catch(() => 0)]);
        const result = patterns({ ...raw, today, staleItems }, PlanService.calendarFor(ctx.company.settings).calendar, projectId);
        if (!result.ready) return { ...result, worded: false };
        const word = opts.word ?? true;
        let wording = await this.repo.wording(projectId, result.signature);
        if (!wording && word && (await this.ai.status(ctx.company.id)).available) {
            const r = await this.ai.askJSON(
                { companyId: ctx.company.id, userId: ctx.user.id, feature: "insight_wording", inputRef: `${projectId}:${result.signature}`, projectId },
                {
                    system: WORDING_SYSTEM,
                    prompt: result.insights.map((i) => `${i.key}: ${i.title}. ${i.headline}`).join("\n"),
                    schema: wordingSchema,
                    maxTokens: 800,
                },
            );
            if (r.ok) {
                wording = checkWording(r.data, result.insights) as Record<string, string>;
                if (Object.keys(wording).length) await this.repo.saveWording(projectId, ctx.company.id, result.signature, wording);
            }
        }
        const insights = result.insights.map((i) => (wording?.[i.key] ? { ...i, calculated: i.headline, headline: wording[i.key] } : i));
        return { ...result, insights, worded: !!wording && Object.keys(wording).length > 0 };
    }

    /** Leadership sees the same insights across all projects (workspace Reports). Calculated wording only, to keep it quick. */
    async across(ctx: Ctx, projects: { id: string; name: string }[]) {
        const rows = await Promise.all(projects.slice(0, 40).map(async (p) => ({ project: p, result: await this.forProject(ctx, p.id, { word: false }) })));
        return rows;
    }

    /** The insight as report lines, for Add to report (the PM chooses; never added on its own). */
    async forReport(
        ctx: Ctx,
        projectId: string,
        key: InsightKey,
        audience: "client" | "internal",
    ): Promise<Result<{ insight: Insight; lines: ReturnType<typeof insightLines> }>> {
        if (!(await this.hooks.canManage(projectId))) return fail("not_allowed", "Only the project's PM or an Admin can do that.");
        const r = await this.forProject(ctx, projectId);
        if (!r.ready) return fail("not_ready", "This project doesn't have enough history for insights yet.");
        const insight = r.insights.find((i) => i.key === key);
        if (!insight) return fail("not_found", "We couldn't find that insight.");
        return ok({ insight, lines: insightLines(insight, audience) });
    }
}
