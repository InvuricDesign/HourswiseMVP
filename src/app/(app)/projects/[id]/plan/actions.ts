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
    const { company, services } = await requireWorkspace();
    const parsed = planItemInputSchema.partial().safeParse(patch);
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the details." };
    const clean = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => k in (patch as object)));
    const result = await services.plans.updateItem(projectId, itemId, clean, company.settings);
    return result.ok ? done(projectId, shiftedMessage(result.data.shifted)) : { ok: false, message: result.error.message, fieldErrors: result.error.fieldErrors };
}

export async function deletePlanItemAction(projectId: string, itemId: string): Promise<PlanActionResult> {
    const { services } = await requireWorkspace();
    const result = await services.plans.deleteItem(itemId);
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

export async function generatePlanAction(projectId: string, note: string | null): Promise<PlanActionResult & { assumptions?: string[]; code?: string }> {
    const { company, services } = await requireWorkspace();
    const project = await services.projects.overview(projectId);
    if (!project) return { ok: false, message: "We couldn't find that project." };
    const result = await services.plans.generateWithAI(project.project, company.id, company.settings, note?.trim().slice(0, 500) || null);
    if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message };
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true, message: `AI drafted ${result.data.items} items. Review and adjust before approving.`, assumptions: result.data.assumptions };
}

export async function clearPlanAction(projectId: string): Promise<PlanActionResult> {
    const { services } = await requireWorkspace();
    const result = await services.plans.clear(projectId);
    return result.ok ? done(projectId) : { ok: false, message: result.error.message };
}

export async function approvePlanAction(projectId: string): Promise<PlanActionResult> {
    const { user, company, services } = await requireWorkspace();
    const result = await services.plans.approve(user, projectId, company.id, company.settings);
    return result.ok ? done(projectId, `Plan approved as baseline version ${result.data.version}. Progress will be compared against it.`) : { ok: false, message: result.error.message };
}
