import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { ChangeEntry, ChangeHistoryRepository } from "@/server/ports";

type Row = {
    id: string;
    company_id: string;
    project_id: string | null;
    record_type: string;
    record_id: string;
    field: string;
    old_value: unknown;
    new_value: unknown;
    via_ai: boolean;
    changed_by: string;
    created_at: string;
};

export class SupabaseChangeHistoryRepository implements ChangeHistoryRepository {
    constructor(private readonly db: SupabaseClient) {}

    async record(entries: ChangeEntry[]): Promise<void> {
        if (entries.length === 0) return;
        await this.db.from("change_history").insert(
            entries.map((e) => ({
                company_id: e.companyId,
                project_id: e.projectId,
                record_type: e.recordType,
                record_id: e.recordId,
                field: e.field,
                old_value: e.oldValue ?? null,
                new_value: e.newValue ?? null,
                via_ai: e.viaAi,
                changed_by: e.changedBy,
            })),
        );
    }

    async forRecord(recordType: string, recordId: string) {
        const { data, error } = await this.db
            .from("change_history")
            .select("*")
            .eq("record_type", recordType)
            .eq("record_id", recordId)
            .order("created_at", { ascending: false })
            .limit(200);
        if (error || !data) return [];
        return (data as Row[]).map((r) => ({
            id: r.id,
            createdAt: r.created_at,
            companyId: r.company_id,
            projectId: r.project_id,
            recordType: r.record_type,
            recordId: r.record_id,
            field: r.field,
            oldValue: r.old_value,
            newValue: r.new_value,
            viaAi: r.via_ai,
            changedBy: r.changed_by,
        }));
    }
}
