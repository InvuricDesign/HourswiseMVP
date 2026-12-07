"use server";

import { revalidatePath } from "next/cache";
import { planItemInputSchema } from "@/server/services/plan-service";
import { requireWorkspace } from "@/server/session";

/** Server actions for the plan screen (W02 TF02). Each returns a small result; the screen refreshes. */

export type PlanActionResult = { ok: true; message?: string; id?: string } | { ok: false; message: string; fieldErrors?: Record<string, string> };

const done = (projectId: string, message?: string, id?: string): PlanActionResult => {
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true, message, id };
};

const shiftedMessage = (n: number) => (n > 0 ? `Moved ${n} dependent item${n > 1 ? "s" : ""} later to keep the order of work.` : undefined);

export async function addPlanItemAction(projectId: string, input: unknown): Promise<PlanActionResult> {
    const { company, services } = await requireWorkspace();
    const parsed = planItemInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the details." };
    const result = await services.plans.addItem(projectId, company.id, parsed.data, company.settings);
    return result.ok ? done(projectId, undefined, result.data.id) : { ok: false, message: result.error.message, fieldErrors: result.error.fieldErrors };
}

export async function updatePlanItemAction(projectId: string, itemId: string, patch: unknown): Promise<PlanActionResult> {
    const { user, company, services } = await requireWorkspace();
    const parsed = planItemInputSchema.partial().safeParse(patch);
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the details." };
    const clean = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => k in (patch as object)));
    const result = await services.plans.updateItem(user, projectId, company.id, itemId, clean, company.settings);
    return result.ok
        ? done(projectId, shiftedMessage(result.data.shifted))
        : { ok: false, message: result.error.message, fieldErrors: result.error.fieldErrors };
}

export async function deletePlanItemAction(projectId: string, itemId: string): Promise<PlanActionResult> {
    const { user, company, services } = await requireWorkspace();
    const result = await services.plans.deleteItem(user, projectId, company.id, itemId);
    return result.ok ? done(projectId) : { ok: false, message: result.error.message };
}

export async function addDependencyAction(projectId: string, predecessorId: string, successorId: string): Promise<PlanActionResult> {
    const { company, services } = await requireWorkspace();
    const result = await services.plans.addDependency(projectId, company.id, predecessorId, successorId, company.settings);
    return result.ok ? done(projectId, shiftedMessage(result.data.shifted)) : { ok: false, message: result.error.message };
}

export async function removeDependencyAction(projectId: string, predecessorId: string, successorId: string): Promise<PlanActionResult> {
    const { services } = await requireWorkspace();
    const result = await services.plans.removeDependency(predecessorId, successorId);
    return result.ok ? done(projectId) : { ok: false, message: result.error.message };
}

export async function fixOrderAction(projectId: string): Promise<PlanActionResult> {
    const { company, services } = await requireWorkspace();
    const result = await services.plans.fixOrder(projectId, company.settings);
    return result.ok ? done(projectId, shiftedMessage(result.data.shifted) ?? "Everything is already in order.") : { ok: false, message: result.error.message };
}

export async function generatePlanAction(projectId: string, note: string | null): Promise<PlanActionResult & { code?: string }> {
    const { user, company, services } = await requireWorkspace();
    const project = await services.projects.overview(projectId);
    if (!project) return { ok: false, message: "We couldn't find that project." };
    const result = await services.plans.generateWithAI(user, project.project, company.id, company.settings, note?.trim().slice(0, 500) || null);
    if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message };
    const { items, suggested } = result.data;
    const fromDocs = items - suggested;
    return done(
        projectId,
        suggested === items
            ? `AI suggested ${items} items. Nothing came from documents, so check each one, then keep or discard the draft.`
            : `AI drafted ${items} items: ${fromDocs} from your documents and ${suggested} suggested. Review them, then keep or discard the draft.`,
    );
}

export async function keepDraftAction(projectId: string): Promise<PlanActionResult> {
    const { services } = await requireWorkspace();
    const result = await services.plans.keepDraft(projectId);
    return result.ok ? done(projectId, "Draft kept. It's now your working plan. Approve it when it's ready.") : { ok: false, message: result.error.message };
}

export async function discardDraftAction(projectId: string): Promise<PlanActionResult> {
    const { company, services } = await requireWorkspace();
    const result = await services.plans.discardDraft(projectId, company.id);
    return result.ok ? done(projectId, "Draft discarded. Your previous plan is back.") : { ok: false, message: result.error.message };
}

export async function addPhasesAction(projectId: string, titles: string[]): Promise<PlanActionResult & { ids?: string[] }> {
    const { company, services } = await requireWorkspace();
    const result = await services.plans.addPhases(projectId, company.id, Array.isArray(titles) ? titles.map(String) : []);
    if (!result.ok) return { ok: false, message: result.error.message };
    return { ...done(projectId), ids: result.data.ids };
}

export async function clearPlanAction(projectId: string): Promise<PlanActionResult> {
    const { services } = await requireWorkspace();
    const result = await services.plans.clear(projectId);
    return result.ok ? done(projectId) : { ok: false, message: result.error.message };
}

export async function approvePlanAction(projectId: string): Promise<PlanActionResult> {
    const { user, company, services } = await requireWorkspace();
    const result = await services.plans.approve(user, projectId, company.id, company.settings);
    return result.ok
        ? done(projectId, `Plan approved as baseline version ${result.data.version}. Progress will be compared against it.`)
        : { ok: false, message: result.error.message };
}
