import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { ContactInput, DocumentRecord, NewProjectRecord, ProjectRecord } from "@/server/domain/project";
import type { ProjectRepository, StoredFile } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

const PROJECT_COLUMNS =
    "id, company_id, name, kind, status, description, client_name, client_org_id, start_date, end_date, timezone, scope_summary, deliverables, budget, source, created_at, updated_at";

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
    scope_summary: string | null;
    deliverables: unknown;
    budget: string | null;
    source: ProjectRecord["source"];
    created_at: string;
    updated_at: string;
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
    scopeSummary: r.scope_summary,
    deliverables: Array.isArray(r.deliverables) ? (r.deliverables as unknown[]).filter((d): d is string => typeof d === "string") : [],
    budget: r.budget,
    source: r.source,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
});

const toRow = (p: Partial<Omit<NewProjectRecord, "companyId" | "createdBy">>) => {
    const row: Record<string, unknown> = {};
    if (p.name !== undefined) row.name = p.name;
    if (p.kind !== undefined) row.kind = p.kind;
    if (p.description !== undefined) row.description = p.description;
    if (p.clientName !== undefined) row.client_name = p.clientName;
    if (p.startDate !== undefined) row.start_date = p.startDate;
    if (p.endDate !== undefined) row.end_date = p.endDate;
    if (p.timezone !== undefined) row.timezone = p.timezone;
    if (p.scopeSummary !== undefined) row.scope_summary = p.scopeSummary;
    if (p.deliverables !== undefined) row.deliverables = p.deliverables;
    if (p.budget !== undefined) row.budget = p.budget;
    if (p.source !== undefined) row.source = p.source;
    return row;
};

/** ProjectRepository backed by Supabase. Row level security limits rows to the user's companies. */
export class SupabaseProjectRepository implements ProjectRepository {
    constructor(private readonly db: SupabaseClient) {}

    async listByCompany(companyId: string): Promise<ProjectRecord[]> {
        const { data, error } = await this.db.from("projects").select(PROJECT_COLUMNS).eq("company_id", companyId).order("updated_at", { ascending: false });
        return error || !data ? [] : (data as ProjectRow[]).map(toRecord);
    }

    async findById(projectId: string): Promise<ProjectRecord | null> {
        const { data, error } = await this.db.from("projects").select(PROJECT_COLUMNS).eq("id", projectId).maybeSingle();
        return error || !data ? null : toRecord(data as ProjectRow);
    }

    async create(input: NewProjectRecord): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("projects")
            .insert({ ...toRow(input), company_id: input.companyId, created_by: input.createdBy })
            .select("id")
            .single();
        if (error?.code === "42501") return fail("not_allowed", "Only Admins and the people they choose can create projects in this workspace.");
        if (error || !data) return fail("create_failed", "We couldn't create the project. Your details are still here, so try again.");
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

    async attachDocuments(projectId: string, companyId: string, uploadedBy: string, documents: StoredFile[]): Promise<Result<null>> {
        if (documents.length === 0) return ok(null);
        const { error } = await this.db.from("project_documents").insert(
            documents.map((d) => ({
                project_id: projectId,
                company_id: companyId,
                uploaded_by: uploadedBy,
                file_name: d.fileName,
                storage_path: d.path,
                mime_type: d.mimeType,
                size_bytes: d.sizeBytes,
            })),
        );
        return error ? fail("documents_failed", "We couldn't attach the documents. Please try again.") : ok(null);
    }
}
