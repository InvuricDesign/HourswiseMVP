"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspace } from "@/server/session";

/**
 * Spec C Part 2 actions: answering a check-in signed in (M08.03), Remind all pending (M08.04),
 * project check-in settings (M08.02) and the stale task actions (M08.06). Failures answer with a
 * plain message; the screen keeps what was typed.
 */

export type Done = { ok: true; message?: string } | { ok: false; message: string };
const uuid = z.string().uuid();
const bad: Done = { ok: false, message: "Something in that request wasn't valid. Refresh and try again." };

export async function submitCheckInAction(checkInId: string, answer: unknown): Promise<Done> {
    if (!uuid.safeParse(checkInId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.checkIns.submit({ user, company }, checkInId, answer);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/", "layout");
    return { ok: true, message: r.data.first ? "Thanks. See you tomorrow." : "Your changes are saved." };
}

export async function remindPendingAction(projectId: string): Promise<Done> {
    if (!uuid.safeParse(projectId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.checkIns.remindPending({ user, company }, projectId);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath(`/projects/${projectId}/progress`);
    return { ok: true, message: `Reminder sent to ${r.data.sent} ${r.data.sent === 1 ? "person" : "people"}.` };
}

export async function saveCheckInSettingsAction(projectId: string, settings: unknown): Promise<Done> {
    if (!uuid.safeParse(projectId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.checkIns.saveSettings({ user, company }, projectId, settings);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true, message: "Check-in settings saved." };
}

export async function staleTaskAction(itemId: string, action: "nudge" | "on_track", note: string | null): Promise<Done> {
    if (!uuid.safeParse(itemId).success || (action !== "nudge" && action !== "on_track")) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.checkIns.staleAction({ user, company }, itemId, action, typeof note === "string" ? note.slice(0, 500) : null);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/", "layout");
    return { ok: true, message: action === "nudge" ? "The owner was asked for an update." : "Marked still on track. The clock restarts today." };
}
