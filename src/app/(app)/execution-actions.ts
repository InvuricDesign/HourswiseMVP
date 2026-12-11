"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { LEAVE_KINDS } from "@/server/domain/availability";
import { LEVELS, RISK_STATUSES, RISK_TYPES, SEVERITIES, WAITING_ON } from "@/server/domain/risk";
import { requireWorkspace } from "@/server/session";

/**
 * Spec C Part 1 actions: task progress (M08.01), the register (M10) and availability and leave (M12.01).
 * Each answers with a plain message on failure; nothing typed is lost on the screen.
 */

export type Done = { ok: true; id?: string; message?: string } | { ok: false; message: string };
const uuid = z.string().uuid();
const bad: Done = { ok: false, message: "Something in that request wasn't valid. Refresh and try again." };
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const blockedSchema = z.object({
    reason: z.string().trim().min(1, "Say what is blocking it.").max(200),
    waitingOn: z.enum(WAITING_ON),
    waitingOnText: z.string().trim().max(200).nullable().optional(),
    waitingOnUserId: uuid.nullable().optional(),
    severity: z.enum(SEVERITIES).optional(),
});
const progressSchema = z.object({
    status: z.enum(["not_started", "in_progress", "done", "blocked", "cancelled"]),
    percent: z.number().int().min(0).max(100).nullable().optional(),
    source: z.enum(["task", "my_work", "check_in", "pm"]),
    note: z.string().max(1000).nullable().optional(),
    blocked: blockedSchema.optional(),
});

export async function updateProgressAction(itemId: string, input: unknown): Promise<Done> {
    const parsed = progressSchema.safeParse(input);
    if (!uuid.safeParse(itemId).success || !parsed.success)
        return parsed.success ? bad : { ok: false, message: parsed.error.issues[0]?.message ?? bad.message };
    const { user, company, services } = await requireWorkspace();
    const r = await services.progress.update({ user, company }, itemId, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/", "layout");
    return {
        ok: true,
        id: r.data.blockerId ?? undefined,
        message: r.data.blockerId ? "Marked Blocked. A blocker was raised and your PM was told." : undefined,
    };
}

const riskSchema = z.object({
    type: z.enum(RISK_TYPES),
    title: z.string().trim().min(1, "Give it a short title.").max(200),
    description: z.string().trim().max(4000).nullable().optional(),
    ownerId: uuid.nullable().optional(),
    likelihood: z.enum(LEVELS).nullable().optional(),
    impact: z.enum(LEVELS).nullable().optional(),
    severity: z.enum(SEVERITIES).nullable().optional(),
    waitingOn: z.enum(WAITING_ON).nullable().optional(),
    waitingOnUserId: uuid.nullable().optional(),
    waitingOnText: z.string().trim().max(200).nullable().optional(),
    targetDate: iso.nullable().optional().or(z.literal("")),
    linkedItemIds: z.array(uuid).max(50).optional(),
});

export async function raiseRiskAction(projectId: string, input: unknown): Promise<Done> {
    const parsed = riskSchema.safeParse(input);
    if (!uuid.safeParse(projectId).success || !parsed.success)
        return parsed.success ? bad : { ok: false, message: parsed.error.issues[0]?.message ?? bad.message };
    const { user, company, services } = await requireWorkspace();
    const r = await services.risks.raise({ user, company }, projectId, { ...parsed.data, targetDate: parsed.data.targetDate || null });
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true, id: r.data.id };
}

export async function updateRiskAction(projectId: string, riskId: string, input: unknown): Promise<Done> {
    const parsed = riskSchema.partial().omit({ type: true }).safeParse(input);
    if (!uuid.safeParse(riskId).success || !parsed.success)
        return parsed.success ? bad : { ok: false, message: parsed.error.issues[0]?.message ?? bad.message };
    const { user, company, services } = await requireWorkspace();
    const patch = { ...parsed.data, targetDate: parsed.data.targetDate === "" ? null : parsed.data.targetDate };
    const r = await services.risks.update({ user, company }, riskId, patch);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true };
}

export async function setRiskStatusAction(projectId: string, riskId: string, status: string, outcome: string | null): Promise<Done> {
    const s = z.enum(RISK_STATUSES).safeParse(status);
    if (!uuid.safeParse(riskId).success || !s.success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.risks.setStatus({ user, company }, riskId, s.data, outcome);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true };
}

export async function deleteRiskAction(projectId: string, riskId: string): Promise<Done> {
    if (!uuid.safeParse(riskId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.risks.remove({ user, company }, riskId);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true };
}

export async function riskToIssueAction(projectId: string, riskId: string, severity: string): Promise<Done> {
    const s = z.enum(SEVERITIES).safeParse(severity);
    if (!uuid.safeParse(riskId).success || !s.success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.risks.convertToIssue({ user, company }, riskId, s.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true, id: r.data.id };
}

const availabilitySchema = z.object({
    userId: uuid,
    workingDays: z.array(z.number().int().min(0).max(6)).min(1, "Choose at least one working day.").max(7).nullable(),
    hoursPerDay: z.number().min(0.5).max(24).nullable(),
    timezone: z.string().max(64).nullable(),
    roleTitle: z.string().trim().max(80).nullable(),
});

export async function saveAvailabilityAction(input: unknown): Promise<Done> {
    const parsed = availabilitySchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? bad.message };
    const { user, company, services } = await requireWorkspace();
    const r = await services.availability.save({ user, company }, { ...parsed.data, roleTitle: parsed.data.roleTitle || null });
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/my-availability");
    return { ok: true };
}

const leaveSchema = z.object({
    userId: uuid,
    fromDate: iso,
    toDate: iso,
    halfDay: z.boolean(),
    kind: z.enum(LEAVE_KINDS),
    note: z.string().trim().max(300).nullable(),
});

export async function addLeaveAction(input: unknown): Promise<Done> {
    const parsed = leaveSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: "Pick the dates." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.availability.addLeave({ user, company }, { ...parsed.data, note: parsed.data.note || null });
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/", "layout");
    return {
        ok: true,
        id: r.data.id,
        message: r.data.dueTasks
            ? `Saved. ${r.data.dueTasks} task${r.data.dueTasks > 1 ? "s are" : " is"} due during this time; the PM${r.data.dueTasks > 1 ? "s were" : " was"} told.`
            : "Saved.",
    };
}

export async function removeLeaveAction(leaveId: string): Promise<Done> {
    if (!uuid.safeParse(leaveId).success) return bad;
    const { services } = await requireWorkspace();
    const r = await services.availability.removeLeave(leaveId);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/", "layout");
    return { ok: true };
}
