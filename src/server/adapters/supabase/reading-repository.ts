import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { readingSchema } from "@/server/domain/document-reading";
import type { NewReading, ProjectReading, ReadingRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

type Row = {
    id: string;
    file_name: string;
    storage_path: string;
    document_id: string | null;
    outcome: ProjectReading["outcome"];
    reading: unknown;
    reason: string | null;
    created_at: string;
};
const COLUMNS = "id, file_name, storage_path, document_id, outcome, reading, reason, created_at";

const toReading = (d: Row): ProjectReading => {
    const parsed = d.outcome === "read" ? readingSchema.safeParse(d.reading) : null;
    return {
        id: d.id,
        fileName: d.file_name,
        storagePath: d.storage_path,
        documentId: d.document_id,
        outcome: d.outcome,
        reading: parsed?.success ? parsed.data : null,
        reason: d.reason,
        createdAt: d.created_at,
    };
};

/** Readings of documents, kept so every later feature reuses them instead of paying again. */
export class SupabaseReadingRepository implements ReadingRepository {
    constructor(private readonly db: SupabaseClient) {}

    async saveReading(r: NewReading & { reason?: string | null }): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("document_readings")
            .insert({
                company_id: r.companyId,
                draft_id: r.draftId,
                project_id: r.projectId,
                document_id: r.documentId,
                storage_path: r.storagePath,
                file_name: r.fileName,
                outcome: r.outcome,
                reading: r.reading ?? {},
                reason: r.reason ?? null,
            })
            .select("id")
            .single();
        return error || !data ? fail("reading_failed", "We couldn't keep what was read.") : ok({ id: data.id as string });
    }

    async readingsForDraft(draftId: string) {
        const { data } = await this.db.from("document_readings").select(COLUMNS).eq("draft_id", draftId).order("created_at", { ascending: false });
        // Newest reading per file wins.
        const seen = new Set<string>();
        return ((data ?? []) as Row[]).filter((d) => !seen.has(d.storage_path) && seen.add(d.storage_path)).map(toReading);
    }

    async linkReadings(draftId: string, projectId: string, documentIds: Map<string, string>): Promise<Result<null>> {
        for (const r of await this.readingsForDraft(draftId)) {
            const { error } = await this.db
                .from("document_readings")
                .update({ project_id: projectId, document_id: documentIds.get(r.storagePath) ?? null })
                .eq("id", r.id);
            if (error) return fail("reading_failed", "We couldn't move what was read to the project.");
        }
        return ok(null);
    }

    async readingByPath(storagePath: string): Promise<ProjectReading | null> {
        const { data } = await this.db
            .from("document_readings")
            .select(COLUMNS)
            .eq("storage_path", storagePath)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
        return data ? toReading(data as Row) : null;
    }

    async readingsForProject(projectId: string): Promise<ProjectReading[]> {
        const { data } = await this.db.from("document_readings").select(COLUMNS).eq("project_id", projectId).order("created_at", { ascending: false });
        return ((data ?? []) as Row[]).map(toReading);
    }
}
