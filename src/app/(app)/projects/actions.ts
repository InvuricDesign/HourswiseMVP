"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/lib/form-state";
import type { FillResult } from "@/server/domain/document-reading";
import { type SetupKey, type SetupStep, type SetupValues, emptySetupValues, isSetupStep, projectDetailsSchema, readSetupValues } from "@/server/domain/project";
import type { StoredFile } from "@/server/ports";
import { requireWorkspace } from "@/server/session";

/** Server actions for the Projects list and step by step creation (Spec B, M05.00 to M05.04). */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fieldErrorsOf = (issues: { path: PropertyKey[]; message: string }[]) => {
    const out: Record<string, string> = {};
    for (const i of issues) out[String(i.path[0] ?? "form")] ??= i.message;
    return out;
};

const filesIn = (form: FormData) => form.getAll("documents").filter((f): f is File => f instanceof File && f.size > 0);
const publicFile = (f: StoredFile) => ({ path: f.path, fileName: f.fileName, sizeBytes: f.sizeBytes });

async function creator() {
    const ws = await requireWorkspace();
    if (!ws.canCreateProjects) redirect("/projects/new");
    return ws;
}

/** Set up manually: a draft is created at once, so nothing typed is ever lost (M05.04). */
export async function startManualAction(prefill: Partial<SetupValues> = {}): Promise<void> {
    const { company, services } = await creator();
    const values = readSetupValues({ ...emptySetupValues(), timezone: company.timezone ?? "", ...prefill });
    const step: SetupStep = values.kind && (values.kind === "internal" || values.clientOrgId || values.newClient) ? "details" : "client";
    const draft = await services.projects.startDraft(company.id, "manual", values, step);
    if (!draft.ok) redirect(`/projects/new?error=${encodeURIComponent(draft.error.message)}`);
    redirect(`/projects/new/${draft.data.id}?step=${step}`);
}

/** Start from documents (the Start screen and the Home start box): store the files first, then offer Fill details. */
export async function startFromDocumentsAction(_prev: FormState, form: FormData): Promise<FormState> {
    const { company, services } = await creator();
    const files = filesIn(form);
    if (files.length === 0) return { status: "error", message: "Choose at least one document, or set the project up manually." };

    const values = readSetupValues({ ...emptySetupValues(), timezone: company.timezone ?? "" });
    const draft = await services.projects.startDraft(company.id, "documents", values, "documents");
    if (!draft.ok) return { status: "error", message: draft.error.message };
    const { stored, errors } = await services.projects.uploadToDraft(company.id, draft.data.id, files);
    if (stored.length === 0) {
        await services.projects.discardDraft(company.id, draft.data.id);
        return { status: "error", message: errors[0] ?? "We couldn't upload your documents. Please try again." };
    }
    const params = new URLSearchParams({ step: "documents" });
    if (errors.length) params.set("skipped", errors.join(" "));
    redirect(`/projects/new/${draft.data.id}?${params.toString()}`);
}

export type SaveDraftResult = { ok: true; savedAt: string } | { ok: false; message: string };

/** Autosave while the PM types. */
export async function saveDraftAction(draftId: string, step: SetupStep, values: SetupValues): Promise<SaveDraftResult> {
    if (!UUID.test(draftId) || !isSetupStep(step)) return { ok: false, message: "This draft can't be saved." };
    const { services } = await requireWorkspace();
    const saved = await services.projects.saveDraft(draftId, step, readSetupValues(values));
    return saved.ok ? { ok: true, savedAt: new Date().toISOString() } : { ok: false, message: saved.error.message };
}

export type DraftFilesResult = { files: { path: string; fileName: string; sizeBytes: number }[]; errors: string[] };

export async function uploadDraftFilesAction(draftId: string, form: FormData): Promise<DraftFilesResult> {
    const { company, services } = await requireWorkspace();
    if (!UUID.test(draftId) || !(await services.projects.draft(company.id, draftId))) return { files: [], errors: ["This draft no longer exists."] };
    const { errors } = await services.projects.uploadToDraft(company.id, draftId, filesIn(form));
    const draft = await services.projects.draft(company.id, draftId);
    return { files: (draft?.files ?? []).map(publicFile), errors };
}

export async function removeDraftFileAction(draftId: string, path: string): Promise<DraftFilesResult> {
    const { company, services } = await requireWorkspace();
    if (!UUID.test(draftId)) return { files: [], errors: ["This draft no longer exists."] };
    const removed = await services.projects.removeDraftFile(company.id, draftId, path);
    const draft = await services.projects.draft(company.id, draftId);
    return { files: (draft?.files ?? []).map(publicFile), errors: removed.ok ? [] : [removed.error.message] };
}

export type FillActionResult = { ok: true; fill: FillResult; values: SetupValues; filled: string[] } | { ok: false; reason: string; message: string };

/** Fill details from these documents (M05.01.S2): offered, never automatic. */
export async function fillDraftAction(draftId: string, values: SetupValues): Promise<FillActionResult> {
    const { user, company, services } = await requireWorkspace();
    if (!UUID.test(draftId)) return { ok: false, reason: "invalid", message: "This draft no longer exists." };
    // Save what's on screen first, so Fill sees every field the PM typed.
    await services.projects.saveDraft(draftId, "documents", readSetupValues(values));
    const result = await services.projects.fillFromDocuments(user, company, draftId);
    return result.ok ? { ok: true, ...result.data } : { ok: false, reason: result.error.code, message: result.error.message };
}

export type CreateResult = { ok: false; code: string; message: string; step?: SetupStep; nearMatch?: { id: string; name: string } } | { ok: true };

/** Review, Create project. Failures keep the draft: "We couldn't create the project. Nothing was lost." */
export async function createFromDraftAction(draftId: string, values: SetupValues): Promise<CreateResult> {
    const { user, company, services } = await requireWorkspace();
    if (!UUID.test(draftId)) return { ok: false, code: "invalid", message: "This draft no longer exists." };
    const saved = await services.projects.saveDraft(draftId, "review", readSetupValues(values));
    if (!saved.ok) return { ok: false, code: saved.error.code, message: saved.error.message };
    const created = await services.projects.create(user, company, draftId);
    if (!created.ok) {
        const step = created.error.fieldErrors?.step;
        const near = created.error.code === "near_match" && created.error.fieldErrors?.name;
        const org = near ? (await services.clients.list(company.id)).find((c) => c.id === near) : null;
        return {
            ok: false,
            code: created.error.code,
            message: created.error.message,
            step: isSetupStep(step) ? step : undefined,
            nearMatch: org ? { id: org.id, name: org.name } : undefined,
        };
    }
    revalidatePath("/", "layout");
    const params = new URLSearchParams({ created: "1" });
    if (created.data.warnings.length) params.set("warn", created.data.warnings.slice(0, 3).join(" "));
    redirect(`/projects/${created.data.id}?${params.toString()}`);
}

export async function discardDraftAction(draftId: string): Promise<void> {
    const { company, services } = await requireWorkspace();
    if (UUID.test(draftId)) await services.projects.discardDraft(company.id, draftId);
    revalidatePath("/projects");
    redirect("/projects?tab=drafts");
}

/* ------------------------------ After creation ------------------------------ */

export async function markSetupAction(projectId: string, key: SetupKey, on: boolean): Promise<{ ok: boolean; message?: string }> {
    const { user, services } = await requireWorkspace();
    const r = await services.projects.markSetup(user, projectId, key, on);
    if (r.ok) revalidatePath(`/projects/${projectId}`);
    return r.ok ? { ok: true } : { ok: false, message: r.error.message };
}

export async function updateProjectAction(projectId: string, _prev: FormState, form: FormData): Promise<FormState> {
    const { user, services } = await requireWorkspace();
    let payload: unknown;
    try {
        payload = JSON.parse(String(form.get("payload") ?? "{}"));
    } catch {
        return { status: "error", message: "Something went wrong reading the form. Please try again." };
    }
    const parsed = projectDetailsSchema.safeParse(payload);
    if (!parsed.success) return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error.issues) };

    const result = await services.projects.updateDetails(user, projectId, parsed.data);
    if (!result.ok) return { status: "error", message: result.error.message };
    revalidatePath("/", "layout");
    redirect(`/projects/${projectId}?updated=1`);
}

export async function addProjectDocumentsAction(projectId: string, _prev: FormState, form: FormData): Promise<FormState> {
    const { user, services } = await requireWorkspace();
    const files = filesIn(form);
    if (files.length === 0) return { status: "error", message: "Choose at least one document." };

    const result = await services.projects.addDocuments(user, projectId, files);
    if (!result.ok) return { status: "error", message: result.error.message };
    revalidatePath(`/projects/${projectId}`);
    return result.data.errors.length
        ? { status: "error", message: `Some files weren't added: ${result.data.errors.join(" ")}` }
        : { status: "success", message: files.length === 1 ? "Document added." : `${files.length} documents added.` };
}
