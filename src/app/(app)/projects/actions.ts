"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/lib/form-state";
import { projectDraftSchema } from "@/server/domain/project";
import type { Extraction } from "@/server/services/project-service";
import { requireWorkspace } from "@/server/session";

/** Server actions for project creation and setup (W02 TF01). */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fieldErrorsOf = (issues: { path: PropertyKey[]; message: string }[]) => {
    const out: Record<string, string> = {};
    for (const i of issues) out[String(i.path[0] ?? "form")] ??= i.message;
    return out;
};

/** Step 1 of the document route: store the files first (never lost), then go to review. */
export async function startFromDocumentsAction(_prev: FormState, form: FormData): Promise<FormState> {
    const { company, services } = await requireWorkspace();
    const files = form.getAll("documents").filter((f): f is File => f instanceof File && f.size > 0);
    const brief = String(form.get("brief") ?? "")
        .trim()
        .slice(0, 500);
    if (files.length === 0) return { status: "error", message: "Choose at least one document, or set the project up manually.", values: { brief } };

    const draftId = crypto.randomUUID();
    const { stored, errors } = await services.projects.uploadDocuments(company.id, `drafts/${draftId}`, files);
    if (stored.length === 0) return { status: "error", message: errors[0] ?? "We couldn't upload your documents. Please try again.", values: { brief } };

    const params = new URLSearchParams({ draft: draftId });
    if (brief) params.set("brief", brief);
    if (errors.length) params.set("skipped", String(errors.length));
    redirect(`/projects/new/review?${params.toString()}`);
}

export type ExtractResult =
    | { ok: true; extraction: Extraction; files: { name: string; sizeBytes: number }[] }
    | { ok: false; reason: string; message: string; files: { name: string; sizeBytes: number }[] };

/** Step 2: AI reads the stored documents. Runs from the review screen so we can show progress. */
export async function extractAction(draftId: string, brief: string | null): Promise<ExtractResult> {
    const { user, company, services } = await requireWorkspace();
    if (!UUID.test(draftId)) return { ok: false, reason: "invalid", message: "This upload has expired. Start again.", files: [] };

    const stored = await services.projects.draftDocuments(company.id, draftId);
    const files = stored.map((f) => ({ name: f.fileName, sizeBytes: f.sizeBytes }));
    if (stored.length === 0) return { ok: false, reason: "invalid", message: "We couldn't find those documents. Upload them again.", files };

    const result = await services.projects.extractFromDocuments(user, company.id, draftId, stored, brief);
    return result.ok ? { ok: true, extraction: result.data, files } : { ok: false, reason: result.reason, message: result.message, files };
}

/** Final step for every route: create the project (even with setup items outstanding). */
export async function createProjectAction(_prev: FormState, form: FormData): Promise<FormState> {
    const { user, company, services } = await requireWorkspace();
    const raw = String(form.get("payload") ?? "{}");
    const draftId = String(form.get("draftId") ?? "");

    let payload: unknown;
    try {
        payload = JSON.parse(raw);
    } catch {
        return { status: "error", message: "Something went wrong reading the form. Please try again." };
    }
    const parsed = projectDraftSchema.safeParse(payload);
    if (!parsed.success) return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error.issues) };

    const documents = UUID.test(draftId) ? await services.projects.draftDocuments(company.id, draftId) : [];
    const created = await services.projects.create(user, company.id, parsed.data, documents, documents.length ? "documents" : "manual");
    if (!created.ok) return { status: "error", code: created.error.code, message: created.error.message };

    revalidatePath("/", "layout");
    const params = new URLSearchParams({ created: "1" });
    if (created.data.warnings.length) params.set("warn", created.data.warnings.join(" "));
    redirect(`/projects/${created.data.id}?${params.toString()}`);
}

export async function updateProjectAction(projectId: string, _prev: FormState, form: FormData): Promise<FormState> {
    const { user, services } = await requireWorkspace();
    let payload: unknown;
    try {
        payload = JSON.parse(String(form.get("payload") ?? "{}"));
    } catch {
        return { status: "error", message: "Something went wrong reading the form. Please try again." };
    }
    const parsed = projectDraftSchema.safeParse(payload);
    if (!parsed.success) return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error.issues) };

    const result = await services.projects.updateDetails(user, projectId, parsed.data);
    if (!result.ok) return { status: "error", message: result.error.message };
    revalidatePath("/", "layout");
    redirect(`/projects/${projectId}?updated=1`);
}

export async function addProjectDocumentsAction(projectId: string, _prev: FormState, form: FormData): Promise<FormState> {
    const { user, services } = await requireWorkspace();
    const files = form.getAll("documents").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length === 0) return { status: "error", message: "Choose at least one document." };

    const result = await services.projects.addDocuments(user, projectId, files);
    if (!result.ok) return { status: "error", message: result.error.message };
    revalidatePath(`/projects/${projectId}`);
    return result.data.errors.length
        ? { status: "error", message: `Some files weren't added: ${result.data.errors.join(" ")}` }
        : { status: "success", message: files.length === 1 ? "Document added." : `${files.length} documents added.` };
}
