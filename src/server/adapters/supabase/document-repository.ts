import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { mentionsMoney } from "@/server/domain/document-reading";
import {
    type Comparison,
    type DocType,
    type DocumentVersion,
    type Gap,
    type PartValue,
    type ProjectDocument,
    type Requirement,
    type SummaryCorrection,
    type SummaryPart,
    comparisonSchema,
    isDocType,
} from "@/server/domain/documents";
import type { DocAnswer, DocumentRepository, NewGap, NewRequirement, StoredFile } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

type VersionRow = {
    id: string;
    document_id: string;
    project_id: string;
    company_id: string;
    version: number;
    file_name: string;
    mime_type: string | null;
    size_bytes: number | null;
    storage_path: string;
    note: string | null;
    uploaded_by: string | null;
    created_at: string;
};
type DocRow = {
    id: string;
    project_id: string;
    title: string;
    doc_type: string;
    visibility: "internal" | "client" | "restricted";
    from_client: boolean;
    created_by: string | null;
    created_at: string;
    deleted_at: string | null;
};
const VERSION_COLUMNS = "id, document_id, project_id, company_id, version, file_name, mime_type, size_bytes, storage_path, note, uploaded_by, created_at";
const DOC_COLUMNS = "id, project_id, title, doc_type, visibility, from_client, created_by, created_at, deleted_at";

const toVersion = (v: VersionRow, names: Map<string, string>): DocumentVersion => ({
    id: v.id,
    version: v.version,
    fileName: v.file_name,
    mimeType: v.mime_type ?? "",
    sizeBytes: v.size_bytes ?? 0,
    storagePath: v.storage_path,
    note: v.note,
    uploadedBy: v.uploaded_by,
    uploadedByName: v.uploaded_by ? (names.get(v.uploaded_by) ?? null) : null,
    createdAt: v.created_at,
});

const answer = (data: unknown, error: unknown): DocAnswer => {
    if (error || !data) return { ok: false, reason: "failed" };
    const d = data as { ok: boolean; reason?: string; project_id?: string; company_id?: string; before?: unknown };
    return d.ok ? { ok: true, projectId: d.project_id!, companyId: d.company_id!, before: d.before } : { ok: false, reason: d.reason ?? "failed" };
};

type GapRow = {
    id: string;
    gap_type: Gap["type"];
    text: string;
    sources: unknown;
    importance: Gap["importance"];
    status: Gap["status"];
    origin: Gap["origin"];
    question: string | null;
    asked_at: string | null;
    asked_how: Gap["askedHow"];
    client_answer: string | null;
    answer: string | null;
    resolved_field: Gap["resolvedField"];
    requirement_id: string | null;
    dismiss_reason: string | null;
    created_at: string;
};
const toGap = (g: GapRow): Gap => ({
    id: g.id,
    type: g.gap_type,
    text: g.text,
    sources: Array.isArray(g.sources) ? (g.sources as unknown[]).filter((s): s is string => typeof s === "string") : [],
    importance: g.importance,
    status: g.status,
    origin: g.origin,
    question: g.question,
    askedAt: g.asked_at,
    askedHow: g.asked_how,
    clientAnswer: g.client_answer,
    answer: g.answer,
    resolvedField: g.resolved_field,
    requirementId: g.requirement_id,
    dismissReason: g.dismiss_reason,
    createdAt: g.created_at,
});

/** Documents and Requirements backed by Supabase. Row level security limits rows to people on the project. */
export class SupabaseDocumentRepository implements DocumentRepository {
    constructor(private readonly db: SupabaseClient) {}

    private async names(ids: (string | null)[]) {
        const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
        if (unique.length === 0) return new Map<string, string>();
        const { data } = await this.db.from("profiles").select("id, full_name, email").in("id", unique);
        return new Map((data ?? []).map((p) => [p.id as string, (p.full_name as string | null) ?? (p.email as string)]));
    }

    private async build(docs: DocRow[]): Promise<ProjectDocument[]> {
        if (docs.length === 0) return [];
        const { data } = await this.db
            .from("project_documents")
            .select(VERSION_COLUMNS)
            .in(
                "document_id",
                docs.map((d) => d.id),
            )
            .order("version", { ascending: false });
        const versions = (data ?? []) as VersionRow[];
        const names = await this.names(versions.map((v) => v.uploaded_by));
        const byDoc = new Map<string, DocumentVersion[]>();
        for (const v of versions) byDoc.set(v.document_id, [...(byDoc.get(v.document_id) ?? []), toVersion(v, names)]);
        return docs.map((d) => ({
            id: d.id,
            projectId: d.project_id,
            title: d.title,
            docType: isDocType(d.doc_type) ? d.doc_type : "other",
            visibility: d.visibility,
            fromClient: d.from_client,
            createdBy: d.created_by,
            createdAt: d.created_at,
            deletedAt: d.deleted_at,
            versions: byDoc.get(d.id) ?? [],
        }));
    }

    async list(projectId: string, includeDeleted = false): Promise<ProjectDocument[]> {
        let q = this.db.from("documents").select(DOC_COLUMNS).eq("project_id", projectId).order("created_at", { ascending: false });
        if (!includeDeleted) q = q.is("deleted_at", null);
        const { data } = await q;
        return this.build((data ?? []) as DocRow[]);
    }

    async restrictedSources(projectId: string) {
        const { data } = await this.db.rpc("restricted_document_sources", { p_project: projectId });
        return ((data ?? []) as { document_id: string; title: string; doc_type: DocType; version_id: string; version_created_at: string }[]).map((r) => ({
            documentId: r.document_id,
            title: r.title,
            docType: r.doc_type,
            versionId: r.version_id,
            createdAt: r.version_created_at,
        }));
    }

    async find(documentId: string): Promise<ProjectDocument | null> {
        const { data } = await this.db.from("documents").select(DOC_COLUMNS).eq("id", documentId).maybeSingle();
        return data ? ((await this.build([data as DocRow]))[0] ?? null) : null;
    }

    async findVersion(versionId: string) {
        const { data } = await this.db.from("project_documents").select(VERSION_COLUMNS).eq("id", versionId).maybeSingle();
        if (!data) return null;
        const v = data as VersionRow;
        return { ...toVersion(v, await this.names([v.uploaded_by])), documentId: v.document_id, projectId: v.project_id, companyId: v.company_id };
    }

    async create(
        input: { projectId: string; companyId: string; title: string; docType: DocType; visibility: "internal" | "client"; createdBy: string },
        file: StoredFile,
        note: string | null,
    ): Promise<Result<{ documentId: string; versionId: string }>> {
        const { data: doc, error } = await this.db
            .from("documents")
            .insert({
                project_id: input.projectId,
                company_id: input.companyId,
                title: input.title.slice(0, 255),
                doc_type: input.docType,
                visibility: input.visibility,
                created_by: input.createdBy,
            })
            .select("id")
            .single();
        if (error?.code === "42501") return fail("not_allowed", "Only PMs can upload documents to this project.");
        if (error || !doc) return fail("upload_failed", `We couldn't add ${file.fileName}. Try again.`);
        const version = await this.addVersion(doc.id as string, input.projectId, input.companyId, input.createdBy, file, note);
        if (!version.ok) {
            await this.db.from("documents").delete().eq("id", doc.id);
            return version;
        }
        return ok({ documentId: doc.id as string, versionId: version.data.versionId });
    }

    async addVersion(documentId: string, projectId: string, companyId: string, uploadedBy: string, file: StoredFile, note: string | null) {
        // Two uploads at once could pick the same number: the unique index refuses one, which is retried once.
        for (let attempt = 0; attempt < 2; attempt++) {
            const { data: last } = await this.db
                .from("project_documents")
                .select("version")
                .eq("document_id", documentId)
                .order("version", { ascending: false })
                .limit(1)
                .maybeSingle();
            const version = ((last?.version as number | undefined) ?? 0) + 1;
            const { data, error } = await this.db
                .from("project_documents")
                .insert({
                    document_id: documentId,
                    project_id: projectId,
                    company_id: companyId,
                    uploaded_by: uploadedBy,
                    file_name: file.fileName,
                    storage_path: file.path,
                    mime_type: file.mimeType,
                    size_bytes: file.sizeBytes,
                    version,
                    note: note?.slice(0, 300) || null,
                })
                .select("id")
                .single();
            if (!error && data) return ok({ versionId: data.id as string, version });
            if (error?.code !== "23505") return fail("upload_failed", `We couldn't add ${file.fileName}. Try again.`);
        }
        return fail("upload_failed", `We couldn't add ${file.fileName}. Try again.`);
    }

    async setDetails(documentId: string, title: string | null, docType: DocType | null) {
        const { data, error } = await this.db.rpc("set_document_details", { p_document: documentId, p_title: title, p_type: docType });
        return answer(data, error);
    }
    async setVisibility(documentId: string, visibility: "internal" | "client" | "restricted") {
        const { data, error } = await this.db.rpc("set_document_visibility", { p_document: documentId, p_visibility: visibility });
        return answer(data, error);
    }
    async remove(documentId: string) {
        const { data, error } = await this.db.rpc("delete_document", { p_document: documentId });
        return answer(data, error);
    }
    async restore(documentId: string) {
        const { data, error } = await this.db.rpc("restore_document", { p_document: documentId });
        return answer(data, error);
    }
    async canUpload(projectId: string) {
        const { data } = await this.db.rpc("can_upload_document", { target_project: projectId });
        return data === true;
    }
    async canManage(projectId: string) {
        const { data } = await this.db.rpc("can_manage_project", { target_project: projectId });
        return data === true;
    }
    async audience(projectId: string) {
        const { data } = await this.db.rpc("document_audience", { p_project: projectId });
        return Array.isArray(data) ? (data as string[]) : [];
    }
    async setUploaders(projectId: string, uploaders: "pms_and_members" | "pms_only" | null) {
        const { data, error } = await this.db.from("projects").update({ document_uploaders: uploaders }).eq("id", projectId).select("id");
        return error || !data?.length ? fail("not_allowed", "Only PMs can change this.") : ok(null);
    }

    /* ------------------------------ Summary corrections ------------------------------ */

    async corrections(projectId: string): Promise<SummaryCorrection[]> {
        const { data } = await this.db.from("summary_corrections").select("part, value, ai_value, corrected_by, corrected_at").eq("project_id", projectId);
        return (data ?? []).map((c) => ({
            part: c.part as SummaryPart,
            value: c.value as PartValue,
            aiValue: (c.ai_value as PartValue | null) ?? null,
            correctedBy: c.corrected_by as string | null,
            correctedAt: c.corrected_at as string,
        }));
    }
    async saveCorrection(projectId: string, companyId: string, c: { part: SummaryPart; value: PartValue; aiValue: PartValue | null; correctedBy: string }) {
        const { error } = await this.db.from("summary_corrections").upsert({
            project_id: projectId,
            company_id: companyId,
            part: c.part,
            value: c.value,
            ai_value: c.aiValue,
            corrected_by: c.correctedBy,
            corrected_at: new Date().toISOString(),
        });
        return error
            ? fail(
                  error.code === "42501" ? "not_allowed" : "save_failed",
                  error.code === "42501" ? "Only PMs can correct the summary." : "We couldn't save that. Try again.",
              )
            : ok(null);
    }
    async removeCorrection(projectId: string, part: SummaryPart) {
        const { error } = await this.db.from("summary_corrections").delete().eq("project_id", projectId).eq("part", part);
        return error ? fail("save_failed", "We couldn't save that. Try again.") : ok(null);
    }

    /* ----------------------------------- Gaps ----------------------------------- */

    async gaps(projectId: string): Promise<Gap[]> {
        const { data } = await this.db
            .from("project_gaps")
            .select(
                "id, gap_type, text, sources, importance, status, origin, question, asked_at, asked_how, client_answer, answer, resolved_field, requirement_id, dismiss_reason, created_at",
            )
            .eq("project_id", projectId)
            .order("created_at");
        return ((data ?? []) as GapRow[]).map(toGap);
    }
    async addGaps(projectId: string, companyId: string, createdBy: string, gaps: NewGap[]) {
        if (gaps.length === 0) return ok([]);
        const rows = gaps.map((g) => ({
            project_id: projectId,
            company_id: companyId,
            created_by: createdBy,
            gap_type: g.type,
            text: g.text.slice(0, 600),
            sources: g.sources,
            importance: g.importance,
            status: g.status,
            origin: g.origin,
            reading_id: g.readingId ?? null,
        }));
        // Money gaps are kept for budget holders only; the person adding one may not see it back, so it isn't read back.
        const money = rows.filter((r) => mentionsMoney(r.text));
        const plain = rows.filter((r) => !mentionsMoney(r.text));
        if (money.length) {
            const { error } = await this.db.from("project_gaps").insert(money);
            if (error) return fail("save_failed", "We couldn't save the gaps. Try again.");
        }
        if (plain.length === 0) return ok([]);
        const { data, error } = await this.db.from("project_gaps").insert(plain).select("id");
        return error || !data ? fail("save_failed", "We couldn't save the gaps. Try again.") : ok(data.map((d) => d.id as string));
    }
    async updateGap(gapId: string, patch: Parameters<DocumentRepository["updateGap"]>[1]) {
        const row: Record<string, unknown> = {};
        if (patch.status !== undefined) row.status = patch.status;
        if (patch.question !== undefined) row.question = patch.question;
        if (patch.askedAt !== undefined) row.asked_at = patch.askedAt;
        if (patch.askedHow !== undefined) row.asked_how = patch.askedHow;
        if (patch.answer !== undefined) row.answer = patch.answer;
        if (patch.resolvedField !== undefined) row.resolved_field = patch.resolvedField;
        if (patch.requirementId !== undefined) row.requirement_id = patch.requirementId;
        if (patch.dismissReason !== undefined) row.dismiss_reason = patch.dismissReason;
        if (patch.importance !== undefined) row.importance = patch.importance;
        if (patch.text !== undefined) row.text = patch.text;
        if (patch.type !== undefined) row.gap_type = patch.type;
        if (patch.resolvedBy !== undefined) {
            row.resolved_by = patch.resolvedBy;
            row.resolved_at = patch.resolvedBy ? new Date().toISOString() : null;
        }
        const { data, error } = await this.db.from("project_gaps").update(row).eq("id", gapId).select("id");
        if (error) return fail("save_failed", "We couldn't save that. Try again.");
        return data?.length ? ok(null) : fail("not_allowed", "You can't change gaps on this project.");
    }

    /* -------------------------------- Requirements -------------------------------- */

    async requirements(projectId: string): Promise<Requirement[]> {
        const [{ data }, { data: links }] = await Promise.all([
            this.db
                .from("project_requirements")
                .select("id, number, statement, source, priority, status, suggested, origin, resolved_from_gap, created_at")
                .eq("project_id", projectId)
                .order("number"),
            this.db.from("requirement_links").select("requirement_id, plan_item_id").eq("project_id", projectId),
        ]);
        const byReq = new Map<string, string[]>();
        for (const l of links ?? []) byReq.set(l.requirement_id as string, [...(byReq.get(l.requirement_id as string) ?? []), l.plan_item_id as string]);
        return (data ?? []).map((r) => ({
            id: r.id as string,
            number: r.number as number,
            statement: r.statement as string,
            source: r.source as string | null,
            priority: r.priority as Requirement["priority"],
            status: r.status as Requirement["status"],
            suggested: r.suggested as boolean,
            origin: r.origin as Requirement["origin"],
            resolvedFromGap: r.resolved_from_gap as string | null,
            taskIds: byReq.get(r.id as string) ?? [],
            createdAt: r.created_at as string,
        }));
    }
    async addRequirements(projectId: string, companyId: string, createdBy: string, reqs: NewRequirement[]) {
        const ids: string[] = [];
        // One at a time: the database numbers each in order (R01, R02...).
        for (const r of reqs) {
            const { data, error } = await this.db
                .from("project_requirements")
                .insert({
                    project_id: projectId,
                    company_id: companyId,
                    created_by: createdBy,
                    number: 0,
                    statement: r.statement.slice(0, 1000),
                    source: r.source,
                    priority: r.priority,
                    suggested: r.suggested,
                    origin: r.origin,
                    reading_id: r.readingId ?? null,
                    resolved_from_gap: r.resolvedFromGap ?? null,
                })
                .select("id")
                .single();
            if (error || !data) return fail(error?.code === "42501" ? "not_allowed" : "save_failed", "We couldn't save the requirements. Try again.");
            ids.push(data.id as string);
        }
        return ok(ids);
    }
    async updateRequirement(id: string, patch: Partial<Pick<Requirement, "statement" | "priority" | "status" | "suggested" | "resolvedFromGap">>) {
        const row: Record<string, unknown> = {};
        if (patch.statement !== undefined) row.statement = patch.statement;
        if (patch.priority !== undefined) row.priority = patch.priority;
        if (patch.status !== undefined) row.status = patch.status;
        if (patch.suggested !== undefined) row.suggested = patch.suggested;
        if (patch.resolvedFromGap !== undefined) row.resolved_from_gap = patch.resolvedFromGap;
        const { data, error } = await this.db.from("project_requirements").update(row).eq("id", id).select("id");
        if (error) return fail("save_failed", "We couldn't save that. Try again.");
        return data?.length ? ok(null) : fail("not_allowed", "You can't change requirements on this project.");
    }
    async removeRequirement(id: string) {
        const { data, error } = await this.db.from("project_requirements").delete().eq("id", id).select("id");
        if (error) return fail("save_failed", "We couldn't remove that. Try again.");
        return data?.length ? ok(null) : fail("not_allowed", "Only PMs can remove requirements.");
    }
    async link(requirementId: string, planItemId: string, projectId: string, companyId: string) {
        const { error } = await this.db
            .from("requirement_links")
            .upsert({ requirement_id: requirementId, plan_item_id: planItemId, project_id: projectId, company_id: companyId }, { ignoreDuplicates: true });
        return error ? fail("save_failed", "We couldn't link that task. Try again.") : ok(null);
    }
    async unlink(requirementId: string, planItemId: string) {
        const { error } = await this.db.from("requirement_links").delete().eq("requirement_id", requirementId).eq("plan_item_id", planItemId);
        return error ? fail("save_failed", "We couldn't unlink that task. Try again.") : ok(null);
    }

    /* -------------------------------- Comparisons -------------------------------- */

    async comparison(fromVersion: string, toVersion: string): Promise<Comparison | null> {
        const [{ data }, money] = await Promise.all([
            this.db.from("document_comparisons").select("result").eq("from_version", fromVersion).eq("to_version", toVersion).maybeSingle(),
            this.db.from("comparison_budgets").select("differences").eq("from_version", fromVersion).eq("to_version", toVersion).maybeSingle(),
        ]);
        const parsed = data ? comparisonSchema.safeParse(data.result) : null;
        if (!parsed?.success) return null;
        // Money differences come back only to people who see the budget.
        const extra = comparisonSchema.safeParse({ differences: (money.data?.differences as unknown[]) ?? [] });
        return { differences: [...parsed.data.differences, ...(extra.success ? extra.data.differences : [])] };
    }
    async saveComparison(fromVersion: string, toVersion: string, projectId: string, companyId: string, createdBy: string, result: Comparison) {
        const money = result.differences.filter((d) => d.area === "budget");
        const { error } = await this.db
            .from("document_comparisons")
            .upsert({
                from_version: fromVersion,
                to_version: toVersion,
                project_id: projectId,
                company_id: companyId,
                created_by: createdBy,
                result: { differences: result.differences.filter((d) => d.area !== "budget") },
            });
        if (!error && money.length)
            await this.db
                .from("comparison_budgets")
                .insert({ from_version: fromVersion, to_version: toVersion, project_id: projectId, company_id: companyId, differences: money });
        return error ? fail("save_failed", "We couldn't keep the comparison.") : ok(null);
    }
}
