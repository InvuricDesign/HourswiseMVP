"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Result } from "@/server/result";
import {
    type BaselineDecision,
    type ChangeOutcome,
    decisionSchema,
    draftRequestSchema,
    planItemInputSchema,
    planItemPatchSchema,
} from "@/server/services/plan-service";
import { requireWorkspace } from "@/server/session";

/**
 * Server actions for the plan (Spec B M07). Each returns a small result the screen can show;
 * a change to the agreed plan comes back as `needsDecision` and is saved only when called
 * again with the PM's choice (M07.07.S2).
 */

export type PlanActionResult =
    | { ok: true; message?: string; id?: string; flagged?: number; version?: number }
    | { ok: false; needsDecision: { changes: string[]; policy: "pm_decides" | "change_request" | "inform_only" } }
    /** Raised as a change request (Spec C M11.01): nothing saved; open the request. */
    | { ok: false; changeRequest: { id: string; number: number } }
    | { ok: false; message: string; code?: string; fieldErrors?: Record<string, string> };

const refresh = (projectId: string) => revalidatePath(`/projects/${projectId}`, "layout");

const answer = (projectId: string, r: Result<ChangeOutcome & { id?: string; shifted?: number }>, fallback?: string): PlanActionResult => {
    if (!r.ok) return { ok: false, message: r.error.message, code: r.error.code, fieldErrors: r.error.fieldErrors };
    if (!r.data.saved)
        return "changeRequestId" in r.data
            ? { ok: false, changeRequest: { id: r.data.changeRequestId, number: r.data.number } }
            : { ok: false, needsDecision: { changes: r.data.changes, policy: r.data.policy } };
    refresh(projectId);
    const flagged = r.data.flagged;
    const message =
        r.data.message ??
        (flagged > 0
            ? `${flagged} item${flagged > 1 ? "s now start" : " now starts"} before the work ${flagged > 1 ? "they wait" : "it waits"} on. Use Shift dependents to move ${flagged > 1 ? "them" : "it"}.`
            : fallback);
    return { ok: true, message, id: r.data.id, flagged, version: r.data.version };
};

const parseDecision = (raw: unknown): BaselineDecision | null | { error: string } => {
    if (raw === null || raw === undefined) return null;
    const d = decisionSchema.safeParse(raw);
    if (!d.success) return { error: d.error.issues[0]?.message ?? "Fill in why, who agreed, how and when." };
    if (d.data.kind === "apply_now" && !d.data.agreedByUser && !d.data.agreedByName) return { error: "Say who agreed." };
    return d.data;
};

async function ctx() {
    const { user, company, services } = await requireWorkspace();
    return { c: { user, company }, services };
}

export async function addPlanItemAction(projectId: string, input: unknown, decision: unknown = null): Promise<PlanActionResult> {
    const { c, services } = await ctx();
    const parsed = planItemInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the details." };
    const d = parseDecision(decision);
    if (d && "error" in d) return { ok: false, message: d.error };
    return answer(projectId, await services.plans.addItem(c, projectId, parsed.data, d));
}

export async function updatePlanItemAction(projectId: string, itemId: string, patch: unknown, decision: unknown = null): Promise<PlanActionResult> {
    const { c, services } = await ctx();
    const parsed = planItemPatchSchema.safeParse(patch);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return { ok: false, message: issue?.message ?? "Check the details.", fieldErrors: issue ? { [String(issue.path[0])]: issue.message } : undefined };
    }
    // Only the fields sent are changed.
    const clean = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => k in (patch as object)));
    const d = parseDecision(decision);
    if (d && "error" in d) return { ok: false, message: d.error };
    return answer(projectId, await services.plans.updateItem(c, projectId, itemId, clean, d));
}

export async function movePlanItemAction(projectId: string, itemId: string, parentId: string | null, index: number): Promise<PlanActionResult> {
    const { c, services } = await ctx();
    return answer(projectId, await services.plans.moveItem(c, projectId, itemId, { parentId, index: Math.max(0, Math.floor(Number(index) || 0)) }));
}

export async function deletePlanItemAction(
    projectId: string,
    itemId: string,
    children: { moveTo: string } | "delete" | null = null,
    decision: unknown = null,
): Promise<PlanActionResult> {
    const { c, services } = await ctx();
    const d = parseDecision(decision);
    if (d && "error" in d) return { ok: false, message: d.error };
    return answer(projectId, await services.plans.deleteItem(c, projectId, itemId, children, d));
}

export async function addDependencyAction(projectId: string, predecessorId: string, successorId: string, lagDays = 0): Promise<PlanActionResult> {
    const { c, services } = await ctx();
    return answer(projectId, await services.plans.addDependency(c, projectId, predecessorId, successorId, Number(lagDays) || 0), "Linked.");
}

export async function setLagAction(projectId: string, predecessorId: string, successorId: string, lagDays: number): Promise<PlanActionResult> {
    const { c, services } = await ctx();
    return answer(projectId, await services.plans.setLag(c, projectId, predecessorId, successorId, Number(lagDays) || 0));
}

export async function removeDependencyAction(projectId: string, predecessorId: string, successorId: string): Promise<PlanActionResult> {
    const { c, services } = await ctx();
    const r = await services.plans.removeDependency(c, projectId, predecessorId, successorId);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh(projectId);
    return { ok: true };
}

export async function shiftDependentsAction(projectId: string, fromId: string | null, decision: unknown = null): Promise<PlanActionResult> {
    const { c, services } = await ctx();
    const d = parseDecision(decision);
    if (d && "error" in d) return { ok: false, message: d.error };
    return answer(projectId, await services.plans.shiftDependents(c, projectId, fromId, d));
}

export async function addPhasesAction(projectId: string, titles: string[]): Promise<PlanActionResult & { ids?: string[] }> {
    const { c, services } = await ctx();
    const r = await services.plans.addPhases(c, projectId, Array.isArray(titles) ? titles.map(String) : []);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh(projectId);
    return { ok: true, ids: r.data.ids } as PlanActionResult & { ids?: string[] };
}

/* ----------------------------------- AI draft ----------------------------------- */

export async function draftPlanAction(projectId: string, request: unknown, typical = false): Promise<PlanActionResult> {
    const { c, services } = await ctx();
    const parsed = draftRequestSchema.safeParse(request);
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the start date." };
    const r = await services.plans.draft(c, projectId, parsed.data, Boolean(typical));
    if (!r.ok) return { ok: false, message: r.error.message, code: r.error.code };
    refresh(projectId);
    const { items, suggested } = r.data;
    return {
        ok: true,
        message:
            suggested === items
                ? `AI suggested ${items} items. Nothing came from documents, so check each one.`
                : `AI drafted ${items} items: ${items - suggested} from your documents and ${suggested} suggested. Keep, edit or remove each one.`,
    };
}

const decideSchema = z.object({ ids: z.array(z.string()).max(500), decision: z.enum(["keep", "remove"]).nullable() });

export async function decideDraftAction(projectId: string, ids: string[], decision: "keep" | "remove" | null): Promise<PlanActionResult> {
    const { services } = await ctx();
    const parsed = decideSchema.safeParse({ ids, decision });
    if (!parsed.success) return { ok: false, message: "Check the items." };
    const r = await services.plans.decide(projectId, parsed.data.ids, parsed.data.decision);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh(projectId);
    return { ok: true };
}

export async function keepAllDraftAction(projectId: string): Promise<PlanActionResult> {
    const { services } = await ctx();
    const r = await services.plans.keepAll(projectId);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh(projectId);
    return { ok: true };
}

export async function markAssumptionAction(projectId: string, index: number, state: "accepted" | "wrong" | null): Promise<PlanActionResult> {
    const { services } = await ctx();
    if (state !== null && state !== "accepted" && state !== "wrong") return { ok: false, message: "Check the choice." };
    const r = await services.plans.markAssumption(projectId, Math.floor(Number(index)), state);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh(projectId);
    return { ok: true };
}

export async function reviewCountsAction(projectId: string) {
    const { services } = await ctx();
    return services.plans.reviewCounts(projectId);
}

export async function finishReviewAction(projectId: string, decision: unknown = null): Promise<PlanActionResult> {
    const { c, services } = await ctx();
    const d = parseDecision(decision);
    if (d && "error" in d) return { ok: false, message: d.error };
    const r = await services.plans.finishReview(c, projectId, d);
    if (r.ok && r.data.saved) {
        const kept = r.data.kept ?? 0;
        return answer(projectId, r, kept ? `${kept} item${kept > 1 ? "s" : ""} added to the plan.` : "The draft is closed. Nothing was added.");
    }
    return answer(projectId, r);
}

export async function discardDraftAction(projectId: string): Promise<PlanActionResult> {
    const { services } = await ctx();
    const r = await services.plans.discardDraft(projectId);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh(projectId);
    return { ok: true, message: "Draft discarded. Your plan is as it was." };
}

/* -------------------------------- Approve and baselines -------------------------------- */

export async function approvePlanAction(projectId: string): Promise<PlanActionResult> {
    const { c, services } = await ctx();
    const r = await services.plans.approve(c, projectId);
    if (!r.ok) return { ok: false, message: r.error.message, code: r.error.code };
    refresh(projectId);
    return { ok: true, version: r.data.version, message: `Plan approved as baseline v${r.data.version}.` };
}

export async function compareBaselinesAction(projectId: string, from: number, to: number) {
    const { company, services } = await requireWorkspace();
    return services.plans.compare(projectId, Math.floor(Number(from)), Math.floor(Number(to)), company.settings);
}

export async function versionBarsAction(projectId: string, version: number) {
    const { services } = await requireWorkspace();
    return services.plans.versionBars(projectId, Math.floor(Number(version)));
}

export async function setPlanChangesAction(projectId: string, value: string | null): Promise<PlanActionResult> {
    const { user, services } = await requireWorkspace();
    const allowed = ["pm_decides", "change_request", "inform_only"] as const;
    const v = value === null || value === "" ? null : allowed.find((a) => a === value);
    if (v === undefined) return { ok: false, message: "Pick one of the options." };
    const r = await services.projects.setPlanChanges(user, projectId, v);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh(projectId);
    return { ok: true, message: "Saved." };
}
