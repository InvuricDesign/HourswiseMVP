import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { type Reading, readingSchema } from "@/server/domain/document-reading";
import type { ContactInput, DocumentRecord, NewProjectRecord, ProjectRecord, SetupFacts, SetupMarks } from "@/server/domain/project";
import type { NewReading, ProjectListRow, ProjectRepository, SetupDraftRecord, SetupPeople, StoredFile } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

const PROJECT_COLUMNS =
    "id, company_id, name, kind, status, description, client_name, client_org_id, start_date, end_date, timezone, client_timezone, scope_summary, deliverables, budget, budget_amount, budget_currency, setup_marks, archived_at, source, created_at, updated_at";

type ProjectRow = {
    id: string;
    company_id: string;
    name: string;
    kind: ProjectRecord["kind"];
    status: ProjectRecord["status"];
    description: string | null;
    client_name: string | null;
    client_org_id: string | null;
    start_date: string | null;
    end_date: string | null;
    timezone: string | null;
    client_timezone: string | null;
    scope_summary: string | null;
    deliverables: unknown;
    budget: string | null;
    budget_amount: number | string | null;
    budget_currency: string | null;
    setup_marks: unknown;
    archived_at: string | null;
    source: ProjectRecord["source"];
    created_at: string;
    updated_at: string;
};

const marksOf = (v: unknown): SetupMarks => {
    const m = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    return { no_documents: m.no_documents === true, no_checkins: m.no_checkins === true };
};

const toRecord = (r: ProjectRow): ProjectRecord => ({
    id: r.id,
    companyId: r.company_id,
    name: r.name,
    kind: r.kind,
    status: r.status,
    description: r.description,
    clientName: r.client_name,
    clientOrgId: r.client_org_id,
    startDate: r.start_date,
    endDate: r.end_date,
    timezone: r.timezone,
    clientTimezone: r.client_timezone,
    scopeSummary: r.scope_summary,
    deliverables: Array.isArray(r.deliverables) ? (r.deliverables as unknown[]).filter((d): d is string => typeof d === "string") : [],
    budgetAmount: r.budget_amount === null ? null : Number(r.budget_amount),
    budgetCurrency: r.budget_currency,
    budgetNote: r.budget,
    setupMarks: marksOf(r.setup_marks),
    archivedAt: r.archived_at,
    source: r.source,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
});

const toRow = (p: Partial<Omit<NewProjectRecord, "companyId" | "createdBy">>) => {
    const row: Record<string, unknown> = {};
    if (p.name !== undefined) row.name = p.name;
    if (p.kind !== undefined) row.kind = p.kind;
    if (p.description !== undefined) row.description = p.description;
    if (p.clientOrgId !== undefined) row.client_org_id = p.clientOrgId;
    if (p.startDate !== undefined) row.start_date = p.startDate;
    if (p.endDate !== undefined) row.end_date = p.endDate;
    if (p.timezone !== undefined) row.timezone = p.timezone;
    if (p.clientTimezone !== undefined) row.client_timezone = p.clientTimezone;
    if (p.scopeSummary !== undefined) row.scope_summary = p.scopeSummary;
    if (p.deliverables !== undefined) row.deliverables = p.deliverables;
    if (p.budgetAmount !== undefined) row.budget_amount = p.budgetAmount;
    if (p.budgetCurrency !== undefined) row.budget_currency = p.budgetCurrency;
    if (p.budgetNote !== undefined) row.budget = p.budgetNote;
    if (p.source !== undefined) row.source = p.source;
    return row;
};

type DraftRow = {
    id: string;
    company_id: string;
    step: string;
    route: "manual" | "documents";
    title: string | null;
    values: unknown;
    fill: unknown;
    created_at: string;
    updated_at: string;
};
const DRAFT_COLUMNS = 'id, company_id, step, route, title, "values", fill, created_at, updated_at';
const toDraft = (d: DraftRow): SetupDraftRecord => ({
    id: d.id,
    companyId: d.company_id,
    step: d.step,
    route: d.route,
    title: d.title,
    values: d.values,
    fill: d.fill,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
});

const DRAFT_DAYS = 30;

/** ProjectRepository backed by Supabase. Row level security limits rows to the user's companies. */
export class SupabaseProjectRepository implements ProjectRepository {
    constructor(private readonly db: SupabaseClient) {}

    async listByCompany(companyId: string): Promise<ProjectRecord[]> {
        const { data, error } = await this.db.from("projects").select(PROJECT_COLUMNS).eq("company_id", companyId).order("updated_at", { ascending: false });
        return error || !data ? [] : (data as ProjectRow[]).map(toRecord);
    }

    async listRows(companyId: string): Promise<ProjectListRow[]> {
        const { data, error } = await this.db.rpc("project_rows", { p_company: companyId });
        if (error || !Array.isArray(data)) return [];
        return data.map((r) => ({
            id: r.id,
            name: r.name,
            kind: r.kind,
            status: r.status,
            clientName: r.client_name,
            clientOrgId: r.client_org_id,
            startDate: r.start_date,
            endDate: r.end_date,
            updatedAt: r.updated_at,
            archivedAt: r.archived_at,
            pmIds: r.pm_ids ?? [],
            pmNames: r.pm_names ?? [],
            hasBaseline: Boolean(r.has_baseline),
            nextMilestone: r.next_milestone && r.next_milestone_date ? { title: r.next_milestone, date: r.next_milestone_date } : null,
        }));
    }

    async findById(projectId: string): Promise<ProjectRecord | null> {
        const { data, error } = await this.db.from("projects").select(PROJECT_COLUMNS).eq("id", projectId).maybeSingle();
        return error || !data ? null : toRecord(data as ProjectRow);
    }

    async create(input: NewProjectRecord): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("projects")
            .insert({ ...toRow(input), company_id: input.companyId, created_by: input.createdBy, status: "active" })
            .select("id")
            .single();
        if (error?.message?.includes("project_limit")) return fail("limit", "Your workspace has reached its active project limit.");
        if (error?.code === "42501") return fail("not_allowed", "Only Admins and the people they choose can create projects in this workspace.");
        if (error || !data) return fail("create_failed", "We couldn't create the project. Nothing was lost.");
        return ok({ id: data.id as string });
    }

    async update(projectId: string, patch: Partial<Omit<NewProjectRecord, "companyId" | "createdBy">>): Promise<Result<null>> {
        const { error } = await this.db.from("projects").update(toRow(patch)).eq("id", projectId);
        return error ? fail("update_failed", "We couldn't save your changes. Please try again.") : ok(null);
    }

    async setStatus(projectId: string, status: ProjectRecord["status"]): Promise<Result<null>> {
        const { error } = await this.db.from("projects").update({ status }).eq("id", projectId);
        return error ? fail("update_failed", "We couldn't update the project status.") : ok(null);
    }

    async setMarks(projectId: string, marks: SetupMarks): Promise<Result<null>> {
        const { error } = await this.db.from("projects").update({ setup_marks: marks }).eq("id", projectId);
        return error ? fail("update_failed", "We couldn't save that. Please try again.") : ok(null);
    }

    async setupFacts(projectId: string): Promise<SetupFacts | null> {
        const { data, error } = await this.db.rpc("project_setup_facts", { p_project: projectId });
        if (error || !data) return null;
        const d = data as Record<string, unknown>;
        return {
            hasStart: d.has_start === true,
            documents: Number(d.documents) || 0,
            team: Number(d.team) || 0,
            clientPeople: Number(d.client_people) || 0,
            hasBaseline: d.has_baseline === true,
            marks: marksOf(d.marks),
        };
    }

    async listContacts(projectId: string) {
        const { data } = await this.db.from("project_contacts").select("id, name, email, role").eq("project_id", projectId).order("created_at");
        return (data ?? []) as (ContactInput & { id: string })[];
    }

    async addContacts(projectId: string, companyId: string, contacts: ContactInput[]): Promise<Result<null>> {
        if (contacts.length === 0) return ok(null);
        const { error } = await this.db.from("project_contacts").insert(contacts.map((c) => ({ ...c, project_id: projectId, company_id: companyId })));
        return error ? fail("contacts_failed", "We couldn't save the contacts. Please try again.") : ok(null);
    }

    async listDocuments(projectId: string): Promise<DocumentRecord[]> {
        const { data } = await this.db
            .from("project_documents")
            .select("id, file_name, mime_type, size_bytes, created_at")
            .eq("project_id", projectId)
            .order("created_at", { ascending: false });
        return (data ?? []).map((d) => ({ id: d.id, fileName: d.file_name, mimeType: d.mime_type, sizeBytes: d.size_bytes, createdAt: d.created_at }));
    }

    async listDocumentFiles(projectId: string): Promise<StoredFile[]> {
        const { data } = await this.db
            .from("project_documents")
            .select("file_name, storage_path, mime_type, size_bytes")
            .eq("project_id", projectId)
            .order("created_at");
        return (data ?? []).map((d) => ({ path: d.storage_path, fileName: d.file_name, mimeType: d.mime_type ?? "", sizeBytes: d.size_bytes ?? 0 }));
    }

    async attachDocuments(projectId: string, companyId: string, uploadedBy: string, documents: StoredFile[]): Promise<Result<{ path: string; id: string }[]>> {
        if (documents.length === 0) return ok([]);
        const { data, error } = await this.db
            .from("project_documents")
            .insert(
                documents.map((d) => ({
                    project_id: projectId,
                    company_id: companyId,
                    uploaded_by: uploadedBy,
                    file_name: d.fileName,
                    storage_path: d.path,
                    mime_type: d.mimeType,
                    size_bytes: d.sizeBytes,
                })),
            )
            .select("id, storage_path");
        if (error || !data) return fail("documents_failed", "We couldn't attach the documents. Please try again.");
        return ok(data.map((d) => ({ id: d.id as string, path: d.storage_path as string })));
    }

    /* ------------------------------- Drafts (M05.04) ------------------------------- */

    async listDrafts(companyId: string): Promise<SetupDraftRecord[]> {
        const since = new Date(Date.now() - DRAFT_DAYS * 86_400_000).toISOString();
        const { data } = await this.db
            .from("project_setup_drafts")
            .select(DRAFT_COLUMNS)
            .eq("company_id", companyId)
            .gte("updated_at", since)
            .order("updated_at", { ascending: false });
        return ((data ?? []) as DraftRow[]).map(toDraft);
    }

    async findDraft(draftId: string): Promise<SetupDraftRecord | null> {
        const since = new Date(Date.now() - DRAFT_DAYS * 86_400_000).toISOString();
        const { data } = await this.db.from("project_setup_drafts").select(DRAFT_COLUMNS).eq("id", draftId).gte("updated_at", since).maybeSingle();
        return data ? toDraft(data as DraftRow) : null;
    }

    async createDraft(companyId: string, input: { step: string; route: "manual" | "documents"; title: string | null; values: unknown }): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("project_setup_drafts")
            .insert({ company_id: companyId, step: input.step, route: input.route, title: input.title, values: input.values })
            .select("id")
            .single();
        if (error?.code === "42501") return fail("not_allowed", "Only Admins and the people they choose can create projects in this workspace.");
        return error || !data ? fail("draft_failed", "We couldn't start the project. Please try again.") : ok({ id: data.id as string });
    }

    async saveDraft(draftId: string, patch: { step?: string; title?: string | null; values?: unknown; fill?: unknown; route?: "manual" | "documents" }): Promise<Result<null>> {
        const row: Record<string, unknown> = {};
        if (patch.step !== undefined) row.step = patch.step;
        if (patch.title !== undefined) row.title = patch.title;
        if (patch.values !== undefined) row.values = patch.values;
        if (patch.fill !== undefined) row.fill = patch.fill;
        if (patch.route !== undefined) row.route = patch.route;
        const { data, error } = await this.db.from("project_setup_drafts").update(row).eq("id", draftId).select("id");
        if (error) return fail("draft_failed", "We couldn't save your draft. Your details are still on screen.");
        return data && data.length ? ok(null) : fail("not_found", "This draft no longer exists.");
    }

    async deleteDraft(draftId: string): Promise<Result<null>> {
        const { error } = await this.db.from("project_setup_drafts").delete().eq("id", draftId);
        return error ? fail("draft_failed", "We couldn't remove the draft.") : ok(null);
    }

    async setupPeople(companyId: string): Promise<SetupPeople | null> {
        const { data, error } = await this.db.rpc("project_setup_people", { p_company: companyId });
        if (error || !data) return null;
        const d = data as { members?: Record<string, string>[]; clients?: Record<string, string>[] };
        return {
            members: (d.members ?? []).map((m) => ({ userId: m.user_id, name: m.name ?? null, email: m.email, role: m.role })),
            clients: (d.clients ?? []).map((c) => ({ orgId: c.org_id, userId: c.user_id, name: c.name ?? null, email: c.email, role: c.role })),
        };
    }

    /* ------------------------------- Readings ------------------------------- */

    async saveReading(r: NewReading): Promise<Result<{ id: string }>> {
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
            })
            .select("id")
            .single();
        return error || !data ? fail("reading_failed", "We couldn't keep what was read.") : ok({ id: data.id as string });
    }

    async readingsForDraft(draftId: string) {
        const { data } = await this.db
            .from("document_readings")
            .select("id, file_name, storage_path, outcome, reading, created_at")
            .eq("draft_id", draftId)
            .order("created_at", { ascending: false });
        // Newest reading per file wins.
        const seen = new Set<string>();
        const out: { id: string; fileName: string; storagePath: string; outcome: "read" | "not_project" | "unreadable"; reading: Reading | null }[] = [];
        for (const d of data ?? []) {
            if (seen.has(d.storage_path)) continue;
            seen.add(d.storage_path);
            const parsed = d.outcome === "read" ? readingSchema.safeParse(d.reading) : null;
            out.push({ id: d.id, fileName: d.file_name, storagePath: d.storage_path, outcome: d.outcome, reading: parsed?.success ? parsed.data : null });
        }
        return out;
    }

    async linkReadings(draftId: string, projectId: string, documentIds: Map<string, string>): Promise<Result<null>> {
        const rows = await this.readingsForDraft(draftId);
        for (const r of rows) {
            const { error } = await this.db
                .from("document_readings")
                .update({ project_id: projectId, document_id: documentIds.get(r.storagePath) ?? null })
                .eq("id", r.id);
            if (error) return fail("reading_failed", "We couldn't move what was read to the project.");
        }
        return ok(null);
    }
}
