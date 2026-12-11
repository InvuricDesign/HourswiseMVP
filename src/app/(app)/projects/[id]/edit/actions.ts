"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { readHealthSettings } from "@/server/domain/health";
import { projectDetailsSchema } from "@/server/domain/project";
import { PlanService, decisionSchema } from "@/server/services/plan-service";
import { requireWorkspace } from "@/server/session";

/**
 * Project settings (Spec B M05.09, M05.10). Changing dates after a baseline returns needsDecision and
 * saves nothing until the PM chooses Apply now or a change request (M07.07.S2).
 */

type SettingsResult =
    | { ok: true }
    | { ok: false; needsDecision: { changes: string[]; policy: "pm_decides" | "change_request" | "inform_only" } }
    | { ok: false; message: string; fieldErrors?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad: SettingsResult = { ok: false, message: "We couldn't find that project." };

const fieldErrorsOf = (issues: { path: PropertyKey[]; message: string }[]) => {
    const out: Record<string, string> = {};
    for (const i of issues) out[String(i.path[0] ?? "form")] ??= i.message;
    return out;
};

export async function saveDetailsAction(projectId: string, payload: unknown, decision: unknown = null): Promise<SettingsResult> {
    if (!UUID.test(projectId)) return bad;
    const { user, company, services } = await requireWorkspace();
    const parsed = projectDetailsSchema.safeParse(payload);
    if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error.issues) };
    const project = await services.projects.overview(projectId);
    if (!project) return bad;

    const changes = await services.plans.projectDateChanges(projectId, { startDate: parsed.data.startDate || null, endDate: parsed.data.endDate || null });
    if (changes.length) {
        const policy = PlanService.policy(project.project, company.settings);
        if (decision === null) return { ok: false, needsDecision: { changes, policy } };
        const d = decisionSchema.safeParse(decision);
        if (!d.success) return { ok: false, message: d.error.issues[0]?.message ?? "Check the decision." };
        const applied = await services.plans.applyProjectDates({ user, company }, projectId, changes, d.data);
        if (!applied.ok) return { ok: false, message: applied.error.message };
    }
    const saved = await services.projects.updateDetails(user, projectId, parsed.data);
    if (!saved.ok) return { ok: false, message: saved.error.message };
    revalidatePath("/", "layout");
    return { ok: true };
}

const thresholds = z.object({
    endSlipDays: z.number(),
    progressGapPoints: z.number(),
    stalePercent: z.number(),
    redBlockerDays: z.number().default(2),
    staleDays: z.number().default(3),
    notStartedDays: z.number().default(1),
});

export async function saveHealthSettingsAction(projectId: string, value: unknown): Promise<SettingsResult> {
    if (!UUID.test(projectId)) return bad;
    const parsed = thresholds.safeParse(value);
    if (!parsed.success) return { ok: false, message: "Enter whole numbers." };
    const { user, services } = await requireWorkspace();
    const r = await services.projects.setHealthSettings(user, projectId, readHealthSettings(parsed.data));
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true };
}

export async function setClientStatusHiddenAction(projectId: string, hidden: boolean): Promise<SettingsResult> {
    if (!UUID.test(projectId)) return bad;
    const { user, services } = await requireWorkspace();
    const r = await services.projects.setClientStatusHidden(user, projectId, hidden === true);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true };
}

export async function setBudgetVisibilityAction(projectId: string, rule: string | null): Promise<SettingsResult> {
    if (!UUID.test(projectId)) return bad;
    const v = rule === "admins" || rule === "pms" || rule === "team" ? rule : null;
    const { user, services } = await requireWorkspace();
    const r = await services.projects.setBudgetVisibility(user, projectId, v);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true };
}

export async function archiveAction(projectId: string, restore: boolean): Promise<SettingsResult> {
    if (!UUID.test(projectId)) return bad;
    const { user, services } = await requireWorkspace();
    const r = await services.projects.archive(user, projectId, restore);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/", "layout");
    return { ok: true };
}

export async function deleteProjectAction(projectId: string, typedName: string): Promise<SettingsResult> {
    if (!UUID.test(projectId)) return bad;
    const { user, services } = await requireWorkspace();
    const r = await services.projects.remove(user, projectId, String(typedName ?? ""));
    if (!r.ok) return { ok: false, message: r.error.message, fieldErrors: r.error.fieldErrors };
    revalidatePath("/", "layout");
    return { ok: true };
}

export async function restoreDeletedAction(projectId: string): Promise<SettingsResult> {
    if (!UUID.test(projectId)) return bad;
    const { user, company, services } = await requireWorkspace();
    if (company.role !== "admin") return { ok: false, message: "Only Admins can restore a deleted project." };
    const r = await services.projects.restoreDeleted(user, company.id, projectId);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/", "layout");
    return { ok: true };
}
