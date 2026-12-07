"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/server/session";

/** Home actions (Spec A, M04). */

export async function snoozeAttentionAction(key: string, level: number, dismiss = false): Promise<{ ok: true } | { ok: false; message: string }> {
    const { company, services } = await requireWorkspace();
    const r = await services.home.snooze(company, String(key ?? ""), Number(level) || 1, Boolean(dismiss));
    revalidatePath("/home");
    return r.ok ? { ok: true } : { ok: false, message: r.error.message };
}

export async function hideChecklistAction(): Promise<{ ok: true } | { ok: false; message: string }> {
    const { company, services } = await requireWorkspace();
    const r = await services.home.hideChecklist(company.id);
    revalidatePath("/home");
    return r.ok ? { ok: true } : { ok: false, message: r.error.message };
}
