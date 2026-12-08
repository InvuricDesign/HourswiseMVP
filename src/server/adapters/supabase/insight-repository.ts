import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { AssistantMessage, InsightRepository, SavedSteps, SavedSummary } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

type MessageRow = { id: string; role: "user" | "assistant"; content: string; sources: unknown; fallback: boolean; created_at: string };

const toMessage = (r: MessageRow): AssistantMessage => ({
    id: r.id,
    role: r.role,
    content: r.content,
    sources: Array.isArray(r.sources) ? (r.sources as AssistantMessage["sources"]) : [],
    fallback: r.fallback,
    createdAt: r.created_at,
});

/** Private per person rows: RLS lets each person read and write only their own. */
export class SupabaseInsightRepository implements InsightRepository {
    constructor(private readonly db: SupabaseClient) {}

    async summary(projectId: string, userId: string): Promise<SavedSummary | null> {
        const { data } = await this.db
            .from("project_ai_summaries")
            .select("content, input_hash, created_at")
            .eq("project_id", projectId)
            .eq("user_id", userId)
            .maybeSingle();
        return data ? { content: data.content, inputHash: data.input_hash, createdAt: data.created_at } : null;
    }

    async saveSummary(companyId: string, projectId: string, userId: string, content: string, inputHash: string): Promise<Result<null>> {
        const { error } = await this.db
            .from("project_ai_summaries")
            .upsert({
                company_id: companyId,
                project_id: projectId,
                user_id: userId,
                content: content.slice(0, 4000),
                input_hash: inputHash,
                created_at: new Date().toISOString(),
            });
        return error ? fail("save_failed", GENERIC_ERROR) : ok(null);
    }

    async steps(projectId: string, userId: string): Promise<SavedSteps | null> {
        const { data } = await this.db
            .from("project_next_steps")
            .select("steps, dismissed, input_hash, created_at")
            .eq("project_id", projectId)
            .eq("user_id", userId)
            .maybeSingle();
        if (!data) return null;
        return {
            steps: Array.isArray(data.steps) ? data.steps : [],
            dismissed: data.dismissed && typeof data.dismissed === "object" ? (data.dismissed as Record<string, string>) : {},
            inputHash: data.input_hash,
            createdAt: data.created_at,
        };
    }

    async saveSteps(
        companyId: string,
        projectId: string,
        userId: string,
        patch: Partial<Pick<SavedSteps, "steps" | "dismissed" | "inputHash">>,
    ): Promise<Result<null>> {
        const current = await this.steps(projectId, userId);
        const row = {
            company_id: companyId,
            project_id: projectId,
            user_id: userId,
            steps: patch.steps ?? current?.steps ?? [],
            dismissed: patch.dismissed ?? current?.dismissed ?? {},
            input_hash: patch.inputHash !== undefined ? patch.inputHash : (current?.inputHash ?? null),
            created_at: patch.steps ? new Date().toISOString() : (current?.createdAt ?? new Date().toISOString()),
        };
        const { error } = await this.db.from("project_next_steps").upsert(row);
        return error ? fail("save_failed", GENERIC_ERROR) : ok(null);
    }

    async messages(projectId: string, userId: string, since: string): Promise<AssistantMessage[]> {
        const { data } = await this.db
            .from("assistant_messages")
            .select("id, role, content, sources, fallback, created_at")
            .eq("project_id", projectId)
            .eq("user_id", userId)
            .gte("created_at", since)
            .order("created_at", { ascending: true })
            .limit(200);
        return ((data ?? []) as MessageRow[]).map(toMessage);
    }

    async addMessage(companyId: string, projectId: string, userId: string, m: Omit<AssistantMessage, "id" | "createdAt">): Promise<Result<AssistantMessage>> {
        const { data, error } = await this.db
            .from("assistant_messages")
            .insert({
                company_id: companyId,
                project_id: projectId,
                user_id: userId,
                role: m.role,
                content: m.content.slice(0, 6000),
                sources: m.sources,
                fallback: m.fallback,
            })
            .select("id, role, content, sources, fallback, created_at")
            .single();
        return error || !data ? fail("save_failed", GENERIC_ERROR) : ok(toMessage(data as MessageRow));
    }

    async clearMessages(projectId: string, userId: string): Promise<Result<null>> {
        const { error } = await this.db.from("assistant_messages").delete().eq("project_id", projectId).eq("user_id", userId);
        return error ? fail("save_failed", GENERIC_ERROR) : ok(null);
    }
}
