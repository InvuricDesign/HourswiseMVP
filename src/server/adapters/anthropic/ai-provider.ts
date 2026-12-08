import Anthropic from "@anthropic-ai/sdk";
import "server-only";
import { z } from "zod";
import type { AIDocument, AIProvider, AIRequest, AIResult, AIUnavailableReason } from "@/server/ports";

/**
 * AIProvider backed by Anthropic's Claude.
 *
 * Product rule (SOW): AI is assistive. Calls never throw: callers get either a result
 * or { ok: false, reason, message } and must offer their manual route.
 */

const DEFAULT_MODEL = "claude-sonnet-5-5";
const DEFAULT_TIMEOUT_MS = 90_000;

const MESSAGES: Record<AIUnavailableReason, string> = {
    not_configured: "AI isn't set up yet. You can continue manually.",
    disabled: "AI is switched off for this workspace. You can continue manually.",
    out_of_credits: "Your workspace has used this month's AI credits. You can continue manually.",
    busy: "AI is already working on this. Wait for it to finish.",
    timeout: "AI took too long to respond. You can retry or continue manually.",
    rate_limited: "AI is busy right now. Try again in a minute, or continue manually.",
    invalid_output: "AI returned something we couldn't use. You can retry or continue manually.",
    cut_off: "AI's answer was cut off before it finished. Try again, or continue manually.",
    error: "AI is unavailable right now. You can retry or continue manually.",
};

const unavailable = (reason: AIUnavailableReason): AIResult<never> => ({ ok: false, reason, message: MESSAGES[reason] });

export class AnthropicAIProvider implements AIProvider {
    private readonly client: Anthropic | null;
    private readonly model: string;

    constructor(apiKey: string | null, model: string | null) {
        this.client = apiKey ? new Anthropic({ apiKey }) : null;
        this.model = model || DEFAULT_MODEL;
    }

    get isConfigured() {
        return this.client !== null;
    }

    async askText(request: AIRequest): Promise<AIResult<string>> {
        if (!this.client) return unavailable("not_configured");
        try {
            // Streamed so long answers (large plans) are allowed; we only need the final message.
            const response = await this.client.messages
                .stream(
                    {
                        model: this.model,
                        max_tokens: request.maxTokens ?? 2048,
                        system: request.system,
                        messages: [{ role: "user", content: [...(request.documents ?? []).map(toContentBlock), { type: "text", text: request.prompt }] }],
                    },
                    { timeout: request.timeoutMs ?? DEFAULT_TIMEOUT_MS, maxRetries: 1 },
                )
                .finalMessage();
            const usage = { inputTokens: response.usage?.input_tokens ?? 0, outputTokens: response.usage?.output_tokens ?? 0 };
            if (response.stop_reason === "max_tokens") return { ...unavailable("cut_off"), usage, model: this.model };
            const text = response.content
                .filter((b) => b.type === "text")
                .map((b) => (b as { text: string }).text)
                .join("\n")
                .trim();
            return text ? { ok: true, data: text, model: this.model, usage } : { ...unavailable("invalid_output"), usage, model: this.model };
        } catch (err) {
            return unavailable(classify(err));
        }
    }

    async askJSON<T>(request: AIRequest & { schema: z.ZodType<T> }): Promise<AIResult<T>> {
        // The model is told the exact shape; without it, it guesses field names and the answer fails the schema.
        const shape = jsonShape(request.schema);
        const result = await this.askText({
            ...request,
            system: `${request.system}\n\nRespond with one JSON object only. No prose, no markdown fences.${shape ? `\nThe object must match this JSON Schema:\n${shape}` : ""}`,
        });
        if (!result.ok) return result;
        try {
            const cleaned = result.data.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
            const start = cleaned.indexOf("{");
            const end = cleaned.lastIndexOf("}");
            const parsed = request.schema.safeParse(JSON.parse(cleaned.slice(start, end + 1)));
            return parsed.success
                ? { ok: true, data: parsed.data, model: result.model, usage: result.usage }
                : { ...unavailable("invalid_output"), usage: result.usage, model: result.model };
        } catch {
            return { ...unavailable("invalid_output"), usage: result.usage, model: result.model };
        }
    }
}

/** The schema as compact JSON Schema for the prompt, or null when it can't be expressed (the prompt then describes it). */
export function jsonShape(schema: z.ZodType<unknown>): string | null {
    try {
        const { $schema: _drop, ...rest } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
        return JSON.stringify(rest);
    } catch {
        return null;
    }
}

function toContentBlock(doc: AIDocument): Anthropic.ContentBlockParam {
    if (doc.kind === "image") return { type: "image", source: { type: "base64", media_type: doc.mediaType, data: doc.base64 } };
    if (doc.kind === "pdf") {
        return { type: "document", title: doc.name, source: { type: "base64", media_type: "application/pdf", data: doc.base64 } };
    }
    return { type: "document", title: doc.name, source: { type: "text", media_type: "text/plain", data: doc.text } };
}

function classify(err: unknown): AIUnavailableReason {
    if (err instanceof Anthropic.APIConnectionTimeoutError) return "timeout";
    if (err instanceof Anthropic.RateLimitError) return "rate_limited";
    if (err instanceof Anthropic.APIError && (err.status === 529 || err.status === 503)) return "rate_limited";
    return "error";
}
