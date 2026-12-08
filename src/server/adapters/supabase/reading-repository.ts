import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { type Reading, readingSchema, splitMoney } from "@/server/domain/document-reading";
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

type MoneyRow = { reading_id: string; budgets: unknown; gaps: unknown };

/** Puts back what the reading said about money, when the database returned it (only to budget holders). */
const toReading = (d: Row, money?: MoneyRow): ProjectReading => {
    const raw =
        money && d.reading && typeof d.reading === "object"
            ? {
                  ...(d.reading as Record<string, unknown>),
                  budgets: money.budgets,
                  gaps: [...(((d.reading as Record<string, unknown>).gaps as unknown[]) ?? []), ...((money.gaps as unknown[]) ?? [])],
              }
            : d.reading;
    const parsed = d.outcome === "read" ? readingSchema.safeParse(raw) : null;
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

    /** Readings come back with money only for budget holders: one extra read for all of them. */
    private async withMoney(rows: Row[]): Promise<ProjectReading[]> {
        if (!rows.length) return [];
        const { data } = await this.db
            .from("reading_budgets")
            .select("reading_id, budgets, gaps")
            .in(
                "reading_id",
                rows.map((r) => r.id),
            );
        const money = new Map(((data ?? []) as MoneyRow[]).map((m) => [m.reading_id, m]));
        return rows.map((r) => toReading(r, money.get(r.id)));
    }

    async saveReading(r: NewReading & { reason?: string | null }): Promise<Result<{ id: string }>> {
        // Money is kept apart, where only the people who see the budget can read it (budget visibility).
        const split = r.reading ? splitMoney(r.reading as Reading) : null;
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
                reading: split?.reading ?? r.reading ?? {},
                reason: r.reason ?? null,
            })
            .select("id")
            .single();
        if (error || !data) return fail("reading_failed", "We couldn't keep what was read.");
        if (split && (split.budgets.length || split.gaps.length)) {
            const money = await this.db
                .from("reading_budgets")
                .insert({ reading_id: data.id, company_id: r.companyId, budgets: split.budgets, gaps: split.gaps });
            if (money.error) return fail("reading_failed", "We couldn't keep what was read.");
        }
        return ok({ id: data.id as string });
    }

    async readingsForDraft(draftId: string) {
        const { data } = await this.db.from("document_readings").select(COLUMNS).eq("draft_id", draftId).order("created_at", { ascending: false });
        // Newest reading per file wins.
        const seen = new Set<string>();
        return this.withMoney(((data ?? []) as Row[]).filter((d) => !seen.has(d.storage_path) && seen.add(d.storage_path)));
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
        return data ? ((await this.withMoney([data as Row]))[0] ?? null) : null;
    }

    async readingsForProject(projectId: string): Promise<ProjectReading[]> {
        const { data } = await this.db.from("document_readings").select(COLUMNS).eq("project_id", projectId).order("created_at", { ascending: false });
        return this.withMoney((data ?? []) as Row[]);
    }
}
