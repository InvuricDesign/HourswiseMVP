import type { z } from "zod";
import { creditsFor } from "@/server/domain/limits";
import type { AIProvider, AIRequest, AIResult, AIRunRepository, AIUnavailableReason } from "@/server/ports";
import type { LimitsService } from "@/server/services/limits-service";

/** Who is asking and for what. Every AI call carries one (Product Definition 8.1 rule 8). */
export type AIContext = {
    companyId: string | null;
    userId: string | null;
    /** Stable feature name, such as "project_extraction" or "plan_draft". Shown in the usage view. */
    feature: string;
    /** What the run was about (a project id, a draft id), so repeated clicks are recognised. */
    inputRef?: string | null;
    /** Onboarding AI is free and never counts against credits. */
    complimentary?: boolean;
};

export type AIStatus = { available: true } | { available: false; reason: AIUnavailableReason; message: string };

const BLOCKED: Partial<Record<AIUnavailableReason, string>> = {
    not_configured: "AI isn't set up yet. You can continue manually.",
    disabled: "AI is switched off for this workspace. You can continue manually.",
    out_of_credits: "Your workspace has used this month's AI credits. You can continue manually.",
    busy: "AI is already working on this. Wait for it to finish.",
};

/** Runs in progress across requests in this server, so a double click never pays twice. */
const inFlight = new Map<string, Promise<AIResult<unknown>>>();

/**
 * The one AI service. Every AI call in the product goes through here: it checks the workspace
 * AI switch and credits, stops duplicate runs, and records every run with its cost.
 * It never throws: callers always get a result or a reason, and must offer their manual route.
 */
export class AIService {
    constructor(
        private readonly provider: AIProvider,
        private readonly runs: AIRunRepository,
        private readonly limits: LimitsService,
        private readonly clock: () => number = Date.now,
    ) {}

    get isConfigured() {
        return this.provider.isConfigured;
    }

    /** Can AI run for this workspace right now? Screens use it to show AI actions as on or off. */
    async status(companyId: string | null, complimentary = false): Promise<AIStatus> {
        if (!this.provider.isConfigured) return blocked("not_configured");
        if (!companyId) return complimentary ? { available: true } : blocked("disabled");
        const plan = await this.limits.plan(companyId);
        if (plan && !plan.aiEnabled) return blocked("disabled");
        if (!complimentary) {
            const credits = await this.limits.check(companyId, "ai_credits_per_month", 0);
            if (!credits.allowed) return blocked("out_of_credits");
        }
        return { available: true };
    }

    askText(ctx: AIContext, request: AIRequest): Promise<AIResult<string>> {
        return this.run(ctx, () => this.provider.askText(request));
    }

    askJSON<T>(ctx: AIContext, request: AIRequest & { schema: z.ZodType<T> }): Promise<AIResult<T>> {
        return this.run(ctx, () => this.provider.askJSON(request));
    }

    private async run<T>(ctx: AIContext, call: () => Promise<AIResult<T>>): Promise<AIResult<T>> {
        const gate = await this.status(ctx.companyId, ctx.complimentary ?? false);
        if (!gate.available) return { ok: false, reason: gate.reason, message: gate.message };

        const key = ctx.inputRef ? [ctx.companyId, ctx.userId, ctx.feature, ctx.inputRef].join(":") : null;
        if (key && inFlight.has(key)) return blocked("busy") as AIResult<T>;

        const started = this.clock();
        const pending = call();
        if (key) inFlight.set(key, pending as Promise<AIResult<unknown>>);
        try {
            const result = await pending;
            await this.record(ctx, result, this.clock() - started);
            return result;
        } finally {
            if (key) inFlight.delete(key);
        }
    }

    private async record<T>(ctx: AIContext, result: AIResult<T>, durationMs: number) {
        const usage = result.usage ?? { inputTokens: 0, outputTokens: 0 };
        const complimentary = ctx.complimentary ?? false;
        try {
            await this.runs.record({
                companyId: ctx.companyId,
                userId: ctx.userId,
                feature: ctx.feature,
                inputRef: ctx.inputRef ?? null,
                model: result.model ?? null,
                inputTokens: usage.inputTokens,
                outputTokens: usage.outputTokens,
                // Decision 7 Dec 2026: a failed run never uses the workspace's allowance. Its tokens are still recorded (real cost).
                credits: result.ok ? creditsFor(usage.inputTokens, usage.outputTokens) : 0,
                complimentary,
                durationMs,
                outcome: result.ok ? "success" : usage.outputTokens > 0 ? "partial" : "failed",
                reason: result.ok ? null : result.reason,
            });
        } catch {
            // Recording must never break the person's work.
        }
    }
}

function blocked(reason: AIUnavailableReason): { available: false; reason: AIUnavailableReason; message: string } & { ok: false } {
    return { available: false, ok: false, reason, message: BLOCKED[reason] ?? "AI is unavailable right now. You can continue manually." };
}
