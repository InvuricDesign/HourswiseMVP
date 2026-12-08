import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { AIRunRecord, AIRunRepository } from "@/server/ports";

export class SupabaseAIRunRepository implements AIRunRepository {
    constructor(private readonly db: SupabaseClient) {}

    async record(run: AIRunRecord): Promise<void> {
        await this.db.from("ai_runs").insert({
            company_id: run.companyId,
            user_id: run.userId,
            feature: run.feature,
            input_ref: run.inputRef,
            model: run.model,
            input_tokens: run.inputTokens,
            output_tokens: run.outputTokens,
            credits: run.credits,
            complimentary: run.complimentary,
            duration_ms: Math.round(run.durationMs),
            outcome: run.outcome,
            reason: run.reason,
            project_id: run.projectId ?? null,
        });
    }
}
