import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { suggestDocType } from "@/server/domain/document-reading";
import type { ContactInput, DocumentRecord, NewProjectRecord, ProjectRecord, SetupFacts, SetupMarks } from "@/server/domain/project";
import type { ProjectListRow, ProjectRepository, SetupDraftRecord, SetupPeople, StoredFile } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

const LIFECYCLE_REASONS: Record<string, string> = {
    not_found: "We couldn't find that project. It may have been deleted.",
    not_pm: "Only the project's PM or an Admin can do that.",
    not_admin: "Only Admins can restore a deleted project.",
    name_mismatch: "Type the project's name exactly to delete it.",
    too_late: "It was deleted more than 30 days ago and can't be restored.",
    limit: "Your workspace is at its active project limit. Archive or delete another project first, or ask an Admin about the plan.",
};

const PROJECT_COLUMNS =
    "id, company_id, name, kind, status, description, client_name, client_org_id, start_date, end_date, timezone, client_timezone, scope_summary, deliverables, budget_visibility, setup_marks, document_uploaders, plan_changes, archived_at, closed_at, closed_without_acceptance, health_note, health_note_by, health_note_at, health_settings, client_status_hidden, source, created_at, updated_at";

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
    budget_visibility: ProjectRecord["budgetVisibility"];
    setup_marks: unknown;
    document_uploaders: ProjectRecord["documentUploaders"];
    plan_changes: ProjectRecord["planChanges"];
    health_note: string | null;
    health_note_by: string | null;
    health_note_at: string | null;
    health_settings: unknown;
    client_status_hidden: boolean | null;
    archived_at: string | null;
    closed_at?: string | null;
    closed_without_acceptance?: string | null;
    source: ProjectRecord["source"];
    created_at: string;
    updated_at: string;
};

const marksOf = (v: unknown): SetupMarks => {
    const m = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    return { no_documents: m.no_documents === true, no_checkins: m.no_checkins === true };
};

type BudgetRow = { amount: number | string | null; currency: string | null; note: string | null };

/** The budget comes from project_budgets, which the database only returns to those who may see it. */
const toRecord = (r: ProjectRow, budget: BudgetRow | null = null, canSeeBudget = false): ProjectRecord => ({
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
    budgetAmount: canSeeBudget && budget?.amount != null ? Number(budget.amount) : null,
    budgetCurrency: canSeeBudget ? (budget?.currency ?? null) : null,
    budgetNote: canSeeBudget ? (budget?.note ?? null) : null,
    budgetVisibility: r.budget_visibility ?? null,
    canSeeBudget,
    setupMarks: marksOf(r.setup_marks),
    documentUploaders: r.document_uploaders ?? null,
    planChanges: r.plan_changes ?? null,
    healthNote: r.health_note ? { text: r.health_note, by: r.health_note_by, at: r.health_note_at ?? r.updated_at } : null,
    healthSettings: r.health_settings ?? {},
    clientStatusHidden: Boolean(r.client_status_hidden),
    archivedAt: r.archived_at,
    closedAt: r.closed_at ?? null,
    closedWithoutAcceptance: r.closed_without_acceptance ?? null,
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
        return error || !data ? [] : (data as ProjectRow[]).map((r) => toRecord(r));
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
            healthSettings: r.health_settings ?? {},
        }));
    }

    async findById(projectId: string): Promise<ProjectRecord | null> {
        const [row, budget, can] = await Promise.all([
            this.db.from("projects").select(PROJECT_COLUMNS).eq("id", projectId).maybeSingle(),
            this.db.from("project_budgets").select("amount, currency, note").eq("project_id", projectId).maybeSingle(),
            this.db.rpc("can_see_budget", { p_project: projectId }),
        ]);
        return row.error || !row.data ? null : toRecord(row.data as ProjectRow, (budget.data as BudgetRow | null) ?? null, can.data === true);
    }

    /** Saves the budget when this person may; otherwise nothing is written and the database would refuse anyway. */
    async saveBudget(
        projectId: string,
        companyId: string,
        b: { amount: number | null; currency: string | null; note: string | null },
        by: string,
    ): Promise<Result<null>> {
        const { data: can } = await this.db.rpc("can_see_budget", { p_project: projectId });
        if (can !== true) return ok(null);
        const empty = b.amount === null && !b.note;
        const { error } = empty
            ? await this.db.from("project_budgets").delete().eq("project_id", projectId)
            : await this.db.from("project_budgets").upsert({
                  project_id: projectId,
                  company_id: companyId,
                  amount: b.amount,
                  currency: b.amount === null ? null : b.currency,
                  note: b.note,
                  updated_by: by,
                  updated_at: new Date().toISOString(),
              });
        return error ? fail("update_failed", "We couldn't save the budget. Please try again.") : ok(null);
    }

    /** A single budget read from the project's documents becomes its budget, even when the PM can't see it. */
    async adoptReadingBudget(projectId: string): Promise<void> {
        await this.db.rpc("adopt_reading_budget", { p_project: projectId });
    }

    async canSeeDraftBudget(companyId: string): Promise<boolean> {
        const { data } = await this.db.rpc("can_see_draft_budget", { p_company: companyId });
        return data === true;
    }

    async setBudgetVisibility(projectId: string, rule: ProjectRecord["budgetVisibility"]): Promise<Result<null>> {
        const { data, error } = await this.db.rpc("set_budget_visibility", { p_project: projectId, p_rule: rule });
        const r = data as { ok?: boolean; reason?: string } | null;
        if (error || !r) return fail("error", "We couldn't save that. Please try again.");
        if (r.ok) return ok(null);
        return r.reason === "not_budget_holder"
            ? fail("not_budget_holder", "Only people who already see the budget can change who sees it.")
            : fail("not_pm", "Only the project's PM or an Admin can change this.");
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

    async setHealthNote(projectId: string, note: string | null, by: string): Promise<Result<null>> {
        const { data, error } = await this.db
            .from("projects")
            .update({ health_note: note, health_note_by: note ? by : null, health_note_at: note ? new Date().toISOString() : null })
            .eq("id", projectId)
            .select("id");
        if (!error && !data?.length) return fail("forbidden", "Only the project's PM can add a health note.");
        return error ? fail("update_failed", "We couldn't save the note. Please try again.") : ok(null);
    }

    async setHealthSettings(projectId: string, settings: Record<string, number>): Promise<Result<null>> {
        const { data, error } = await this.db.from("projects").update({ health_settings: settings }).eq("id", projectId).select("id");
        if (!error && !data?.length) return fail("forbidden", "Only the project's PM can change this.");
        return error ? fail("update_failed", "We couldn't save that. Please try again.") : ok(null);
    }

    async setClientStatusHidden(projectId: string, hidden: boolean): Promise<Result<null>> {
        const { data, error } = await this.db.from("projects").update({ client_status_hidden: hidden }).eq("id", projectId).select("id");
        if (!error && !data?.length) return fail("forbidden", "Only the project's PM can change this.");
        return error ? fail("update_failed", "We couldn't save that. Please try again.") : ok(null);
    }

    async lifecycle(action: "archive" | "restore" | "delete" | "restore_deleted", projectId: string, typedName?: string): Promise<Result<null>> {
        const fn = { archive: "archive_project", restore: "restore_project", delete: "delete_project", restore_deleted: "restore_deleted_project" }[action];
        const args = action === "delete" ? { target_project: projectId, typed_name: typedName ?? "" } : { target_project: projectId };
        const { data, error } = await this.db.rpc(fn, args);
        const r = data as { ok?: boolean; reason?: string } | null;
        if (error || !r) return fail("error", "We couldn't do that. Please try again.");
        if (!r.ok) return fail(r.reason ?? "error", LIFECYCLE_REASONS[r.reason ?? ""] ?? "We couldn't do that. Please try again.");
        return ok(null);
    }

    async deletedProjects(companyId: string) {
        const { data } = await this.db.rpc("deleted_projects", { p_company: companyId });
        return ((data ?? []) as { id: string; name: string; client_name: string | null; deleted_at: string; deleted_by_name: string | null }[]).map((r) => ({
            id: r.id,
            name: r.name,
            clientName: r.client_name,
            deletedAt: r.deleted_at,
            deletedByName: r.deleted_by_name,
        }));
    }

    async availability(projectId: string): Promise<"ok" | "deleted" | "none"> {
        const { data } = await this.db.rpc("project_availability", { target_project: projectId });
        return data === "ok" || data === "deleted" ? data : "none";
    }

    async setPlanChanges(projectId: string, value: ProjectRecord["planChanges"]): Promise<Result<null>> {
        const { data, error } = await this.db.from("projects").update({ plan_changes: value }).eq("id", projectId).select("id");
        if (!error && !data?.length) return fail("forbidden", "Only the project's PM can change this.");
        return error ? fail("update_failed", "We couldn't save that. Please try again.") : ok(null);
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
            checkInsOn: d.check_ins_on === true,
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

    /** The current version of each live document. */
    private async currentVersions(projectId: string) {
        const { data } = await this.db
            .from("project_documents")
            .select("id, document_id, file_name, storage_path, mime_type, size_bytes, created_at, version, documents!inner(deleted_at)")
            .eq("project_id", projectId)
            .is("documents.deleted_at", null)
            .order("version", { ascending: false });
        const seen = new Set<string>();
        return (data ?? []).filter((d) => !seen.has(d.document_id as string) && seen.add(d.document_id as string));
    }

    async listDocuments(projectId: string): Promise<DocumentRecord[]> {
        const rows = await this.currentVersions(projectId);
        return rows
            .map((d) => ({
                id: d.document_id as string,
                fileName: d.file_name as string,
                mimeType: d.mime_type as string | null,
                sizeBytes: d.size_bytes as number | null,
                createdAt: d.created_at as string,
            }))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    async listDocumentFiles(projectId: string): Promise<StoredFile[]> {
        const rows = await this.currentVersions(projectId);
        return rows.map((d) => ({
            path: d.storage_path as string,
            fileName: d.file_name as string,
            mimeType: (d.mime_type as string) ?? "",
            sizeBytes: (d.size_bytes as number) ?? 0,
        }));
    }

    /** Files from project creation become documents, version 1 each, typed from their names (M06.01). */
    async attachDocuments(
        projectId: string,
        companyId: string,
        uploadedBy: string,
        documents: StoredFile[],
        visibility: "internal" | "client" = "internal",
    ): Promise<Result<{ path: string; id: string }[]>> {
        const out: { path: string; id: string }[] = [];
        for (const d of documents) {
            const { data: doc, error } = await this.db
                .from("documents")
                .insert({
                    project_id: projectId,
                    company_id: companyId,
                    title: d.fileName.slice(0, 255),
                    doc_type: suggestDocType(d.fileName),
                    visibility,
                    created_by: uploadedBy,
                })
                .select("id")
                .single();
            if (error || !doc) return fail("documents_failed", "We couldn't attach the documents. Please try again.");
            const { data, error: vError } = await this.db
                .from("project_documents")
                .insert({
                    document_id: doc.id,
                    version: 1,
                    project_id: projectId,
                    company_id: companyId,
                    uploaded_by: uploadedBy,
                    file_name: d.fileName,
                    storage_path: d.path,
                    mime_type: d.mimeType,
                    size_bytes: d.sizeBytes,
                })
                .select("id, storage_path")
                .single();
            if (vError || !data) return fail("documents_failed", "We couldn't attach the documents. Please try again.");
            out.push({ id: data.id as string, path: data.storage_path as string });
        }
        return ok(out);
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

    async createDraft(
        companyId: string,
        input: { step: string; route: "manual" | "documents"; title: string | null; values: unknown },
    ): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("project_setup_drafts")
            .insert({ company_id: companyId, step: input.step, route: input.route, title: input.title, values: input.values })
            .select("id")
            .single();
        if (error?.code === "42501") return fail("not_allowed", "Only Admins and the people they choose can create projects in this workspace.");
        return error || !data ? fail("draft_failed", "We couldn't start the project. Please try again.") : ok({ id: data.id as string });
    }

    async saveDraft(
        draftId: string,
        patch: { step?: string; title?: string | null; values?: unknown; fill?: unknown; route?: "manual" | "documents" },
    ): Promise<Result<null>> {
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
}
