"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Suggestion } from "@/server/services/capacity-service";
import { requireWorkspace } from "@/server/session";

/**
 * Spec C Part 3 actions: One-Click Reassignment (M09.03) and AI resource suggestions (M12.05).
 * Failures answer with a plain message; nothing typed is lost on the screen.
 */

export type Done = { ok: true; message?: string } | { ok: false; message: string };
const uuid = z.string().uuid();
const bad: Done = { ok: false, message: "Something in that request wasn't valid. Refresh and try again." };

async function projectMembers(projectId: string) {
    const ws = await requireWorkspace();
    const team = await ws.services.people.team(projectId);
    const members = (team?.members ?? []).filter((m) => m.role !== "client" && m.active).map((m) => ({ userId: m.userId, name: m.name ?? m.email }));
    return { ...ws, members };
}

export async function reassignAction(projectId: string, itemIds: string[], toUserId: string, note: string | null): Promise<Done> {
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(toUserId).success || !z.array(uuid).min(1).max(200).safeParse(itemIds).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.plans.reassign({ user, company }, projectId, itemIds, toUserId, typeof note === "string" ? note : null);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/", "layout");
    return { ok: true, message: `${r.data.moved === 1 ? "Reassigned" : `${r.data.moved} items reassigned`}. The previous and new owner were told.` };
}

export async function suggestFixesAction(
    projectId: string,
): Promise<{ ok: true; suggestions: Suggestion[]; message: string | null } | { ok: false; message: string; aiUnavailable?: boolean }> {
    if (!uuid.safeParse(projectId).success) return bad as { ok: false; message: string };
    const { user, company, services, members } = await projectMembers(projectId);
    const r = await services.workload.suggest({ user, company }, projectId, members);
    if (!r.ok) return { ok: false, message: r.error.message, aiUnavailable: true };
    return { ok: true, ...r.data };
}

export async function applyFixAction(projectId: string, key: string): Promise<Done> {
    if (!uuid.safeParse(projectId).success || typeof key !== "string" || key.length > 120) return bad;
    const { user, company, services, members } = await projectMembers(projectId);
    const r = await services.workload.apply({ user, company }, projectId, members, key);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/", "layout");
    return { ok: true, message: r.data.message };
}
