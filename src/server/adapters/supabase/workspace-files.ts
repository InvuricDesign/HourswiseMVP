import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { LogoStorage, WorkspaceData, WorkspaceExportStore } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

const LOGO_BUCKET = "workspace-logos";
const EXPORT_BUCKET = "workspace-exports";
const LOGO_TYPES: ReadonlyMap<string, string> = new Map([
    ["image/png", "png"],
    ["image/jpeg", "jpg"],
    ["image/svg+xml", "svg"],
]);
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;

/** Logos in a public bucket under <company_id>/ (M02.01). Only Admins may write there (row level security). */
export class SupabaseLogoStorage implements LogoStorage {
    constructor(private readonly db: SupabaseClient) {}

    async upload(companyId: string, file: File): Promise<Result<{ url: string }>> {
        const ext = LOGO_TYPES.get(file.type);
        if (!ext) return fail("unsupported_type", "Use a PNG, JPG or SVG image.");
        if (file.size > MAX_LOGO_BYTES) return fail("too_large", "Use an image of 2 MB or less.");
        if (file.size === 0) return fail("empty_file", "That image is empty.");
        const path = `${companyId}/logo-${Date.now()}.${ext}`;
        const { error } = await this.db.storage.from(LOGO_BUCKET).upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
        if (error) return fail("upload_failed", "We couldn't upload the logo. Try again.");
        return ok({ url: this.db.storage.from(LOGO_BUCKET).getPublicUrl(path).data.publicUrl });
    }

    async remove(url: string): Promise<void> {
        const marker = `/object/public/${LOGO_BUCKET}/`;
        const at = url.indexOf(marker);
        if (at < 0) return;
        await this.db.storage.from(LOGO_BUCKET).remove([decodeURIComponent(url.slice(at + marker.length))]);
    }
}

/** Tables in the export and how to select a workspace's rows from each (company_id, or through projects). */
const TABLES: { name: string; select: string; by: "company" | "project" | "id" }[] = [
    { name: "workspace", select: "id, name, website, country, industry, size_band, timezone, settings, ai_enabled, plan_key, created_at", by: "id" },
    { name: "members", select: "user_id, role, status, created_at, profiles(full_name, email)", by: "company" },
    { name: "holidays", select: "day, name", by: "company" },
    { name: "client_organisations", select: "id, name, website, domain, internal_notes, holidays, archived_at, created_at", by: "company" },
    { name: "client_memberships", select: "client_org_id, user_id, role, is_approver, status, created_at", by: "company" },
    { name: "projects", select: "*", by: "company" },
    { name: "project_members", select: "project_id, user_id, role, created_at", by: "project" },
    { name: "project_contacts", select: "*", by: "project" },
    { name: "documents", select: "id, project_id, title, doc_type, visibility, from_client, created_at, deleted_at", by: "company" },
    {
        name: "project_documents",
        select: "id, document_id, version, note, project_id, file_name, storage_path, mime_type, size_bytes, created_at",
        by: "company",
    },
    { name: "document_readings", select: "id, project_id, document_id, file_name, outcome, reading, reason, created_at", by: "company" },
    { name: "summary_corrections", select: "*", by: "company" },
    { name: "project_gaps", select: "*", by: "company" },
    { name: "project_requirements", select: "*", by: "company" },
    { name: "requirement_links", select: "*", by: "company" },
    { name: "plan_items", select: "*", by: "project" },
    { name: "plan_dependencies", select: "*", by: "project" },
    { name: "plan_baselines", select: "*", by: "project" },
    { name: "change_history", select: "*", by: "company" },
    { name: "ai_runs", select: "feature, model, input_tokens, output_tokens, credits, complimentary, outcome, reason, created_at", by: "company" },
    { name: "invitations", select: "email, kind, role, client_role, status, expires_at, created_at", by: "company" },
];

const SOURCE: Record<string, string> = {
    workspace: "companies",
    members: "company_members",
    holidays: "company_holidays",
};

/** Reads everything an Admin can see of their workspace and stores the ZIP privately (M02.07.S1). */
export class SupabaseWorkspaceExportStore implements WorkspaceExportStore {
    constructor(private readonly db: SupabaseClient) {}

    async collect(companyId: string): Promise<Result<WorkspaceData>> {
        const { data: projects, error } = await this.db.from("projects").select("id").eq("company_id", companyId);
        if (error) return fail("export_failed", "We couldn't read the workspace. Try again.");
        const projectIds = (projects ?? []).map((p) => p.id as string);
        const tables: WorkspaceData["tables"] = {};
        const reads = TABLES.map(async (t) => {
            const table = SOURCE[t.name] ?? t.name;
            let query = this.db.from(table).select(t.select);
            if (t.by === "id") query = query.eq("id", companyId);
            else if (t.by === "company") query = query.eq("company_id", companyId);
            else {
                if (projectIds.length === 0) return void (tables[t.name] = []);
                query = query.in("project_id", projectIds);
            }
            const { data } = await query.limit(50_000);
            tables[t.name] = (data ?? []) as unknown as Record<string, unknown>[];
        });
        await Promise.all(reads);
        // A restored version points at an older file: each file is exported once.
        const seen = new Set<string>();
        const files = (tables.project_documents ?? [])
            .filter((d) => !seen.has(String(d.storage_path)) && seen.add(String(d.storage_path)))
            .map((d) => ({ path: String(d.storage_path), name: String(d.file_name) }));
        return ok({ tables, files });
    }

    async readFile(path: string): Promise<Uint8Array | null> {
        const { data, error } = await this.db.storage.from("project-documents").download(path);
        if (error || !data) return null;
        return new Uint8Array(await data.arrayBuffer());
    }

    async save(companyId: string, zip: Uint8Array): Promise<Result<{ url: string; expiresAt: string }>> {
        const path = `${companyId}/hourswise-export-${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}.zip`;
        const { error } = await this.db.storage
            .from(EXPORT_BUCKET)
            .upload(path, new Blob([zip as BlobPart], { type: "application/zip" }), { contentType: "application/zip" });
        if (error) return fail("export_failed", "We couldn't store the export. Try again.");
        const day = 24 * 3600;
        const { data, error: linkError } = await this.db.storage.from(EXPORT_BUCKET).createSignedUrl(path, day, { download: true });
        if (linkError || !data) return fail("export_failed", "We couldn't make a download link. Try again.");
        return ok({ url: data.signedUrl, expiresAt: new Date(Date.now() + day * 1000).toISOString() });
    }
}
