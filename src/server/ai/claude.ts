import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { serverEnv } from "@/server/env";

/**
 * The single entry point for every AI feature in Hourswise.
 *
 * Product rule (SOW): AI is assistive. Every AI step has a defined behaviour when AI
 * is unavailable or fails, and a manual route to the same outcome. So this never throws:
 * callers get either a result or `{ ok: false, reason }` and must show their fallback.
 */

const DEFAULT_MODEL = "claude-sonnet-5-5";
const DEFAULT_TIMEOUT_MS = 60_000;

export type AIUnavailableReason = "not_configured" | "timeout" | "rate_limited" | "invalid_output" | "error";

export type AIResult<T> = { ok: true; data: T; model: string } | { ok: false; reason: AIUnavailableReason; message: string };

const MESSAGES: Record<AIUnavailableReason, string> = {
    not_configured: "AI isn't set up for this workspace yet. You can continue manually.",
    timeout: "AI took too long to respond. You can retry or continue manually.",
    rate_limited: "AI is busy right now. Try again in a minute, or continue manually.",
    invalid_output: "AI returned something we couldn't use. You can retry or continue manually.",
    error: "AI is unavailable right now. You can retry or continue manually.",
};

const unavailable = (reason: AIUnavailableReason): AIResult<never> => ({ ok: false, reason, message: MESSAGES[reason] });

let client: Anthropic | null = null;
function getClient(): Anthropic | null {
    const apiKey = serverEnv.anthropicApiKey;
    if (!apiKey) return null;
    client ??= new Anthropic({ apiKey });
    return client;
}

type AskOptions = {
    system: string;
    /** User content: plain text, or text plus documents. */
    prompt: string;
    maxTokens?: number;
    timeoutMs?: number;
    model?: string;
};

/** Ask Claude for free text (summaries, drafts). */
export async function askText(options: AskOptions): Promise<AIResult<string>> {
    const anthropic = getClient();
    if (!anthropic) return unavailable("not_configured");

    const model = options.model ?? serverEnv.anthropicModel ?? DEFAULT_MODEL;

    try {
        const response = await anthropic.messages.create(
            {
                model,
                max_tokens: options.maxTokens ?? 2048,
                system: options.system,
                messages: [{ role: "user", content: options.prompt }],
            },
            { timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS, maxRetries: 1 },
        );

        const text = response.content
            .filter((block) => block.type === "text")
            .map((block) => (block as { text: string }).text)
            .join("\n")
            .trim();

        if (!text) return unavailable("invalid_output");
        return { ok: true, data: text, model };
    } catch (err) {
        return unavailable(classify(err));
    }
}

/**
 * Ask Claude for structured data validated against a zod schema
 * (extraction, plans, detections). Invalid output is reported, never passed on.
 */
export async function askJSON<T>(options: AskOptions & { schema: z.ZodType<T> }): Promise<AIResult<T>> {
    const result = await askText({
        ...options,
        system: `${options.system}\n\nRespond with a single JSON object only. No prose, no markdown fences.`,
    });
    if (!result.ok) return result;

    try {
        const cleaned = result.data.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
        const parsed = options.schema.safeParse(JSON.parse(cleaned));
        if (!parsed.success) return unavailable("invalid_output");
        return { ok: true, data: parsed.data, model: result.model };
    } catch {
        return unavailable("invalid_output");
    }
}

function classify(err: unknown): AIUnavailableReason {
    if (err instanceof Anthropic.APIConnectionTimeoutError) return "timeout";
    if (err instanceof Anthropic.RateLimitError) return "rate_limited";
    if (err instanceof Anthropic.APIError && (err.status === 529 || err.status === 503)) return "rate_limited";
    return "error";
}
