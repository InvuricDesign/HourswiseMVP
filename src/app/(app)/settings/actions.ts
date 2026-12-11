"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { WORKSPACE_COOKIE } from "@/lib/cookies";
import type { Result } from "@/server/result";
import { requireWorkspace } from "@/server/session";

/** Workspace Administration (Spec A, M02). Every action keeps what was typed and says what happened. */

type SaveResult = { ok: true; message?: string } | { ok: false; message: string; fieldErrors?: Record<string, string> };

const answer = <T>(r: Result<T>, success?: string): SaveResult => {
    if (r.ok) {
        revalidatePath("/", "layout");
        return { ok: true, message: success };
    }
    return { ok: false, message: r.error.message, fieldErrors: r.error.fieldErrors };
};

const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

export async function saveCompanyAction(input: Record<string, string>): Promise<SaveResult> {
    const { user, company, services } = await requireWorkspace();
    return answer(await services.admin.saveCompany(user, company, input), "Company details saved.");
}

export async function uploadLogoAction(form: FormData): Promise<SaveResult> {
    const { user, company, services } = await requireWorkspace();
    const file = form.get("logo");
    if (!(file instanceof File)) return { ok: false, message: "Choose an image." };
    return answer(await services.admin.uploadLogo(user, company, file), "Logo saved.");
}

export async function removeLogoAction(): Promise<SaveResult> {
    const { user, company, services } = await requireWorkspace();
    return answer(await services.admin.removeLogo(user, company), "Logo removed.");
}

export async function saveWorkingTimeAction(input: unknown): Promise<SaveResult> {
    const { user, company, services } = await requireWorkspace();
    const r = await services.admin.saveWorkingTime(user, company, input);
    if (!r.ok) return answer(r);
    return answer(r, r.data.toldPms > 0 ? "Working time saved. No dates moved; PMs of active projects were told." : "Working time saved.");
}

export async function addHolidayAction(input: { day: string; name: string }): Promise<SaveResult> {
    const { user, company, services } = await requireWorkspace();
    return answer(await services.admin.addHoliday(user, company, input), "Holiday added.");
}

export async function updateHolidayAction(id: string, input: { day: string; name: string }): Promise<SaveResult> {
    if (!isId(id)) return { ok: false, message: "That holiday no longer exists." };
    const { user, company, services } = await requireWorkspace();
    return answer(await services.admin.updateHoliday(user, company, id, input), "Holiday saved.");
}

export async function deleteHolidayAction(id: string): Promise<SaveResult> {
    if (!isId(id)) return { ok: false, message: "That holiday no longer exists." };
    const { user, company, services } = await requireWorkspace();
    return answer(await services.admin.deleteHoliday(user, company, id), "Holiday removed.");
}

type ImportResult = { ok: true; imported: number; problems: { row: number; value: string; reason: string }[] } | { ok: false; message: string };

export async function importHolidaysAction(rows: string[][]): Promise<ImportResult> {
    const { user, company, services } = await requireWorkspace();
    const r = await services.admin.importHolidays(user, company, rows);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/settings");
    return { ok: true, ...r.data };
}

export async function saveCheckInsAction(input: unknown): Promise<SaveResult> {
    const { user, company, services } = await requireWorkspace();
    return answer(await services.admin.saveCheckIns(user, company, input), "Check-in defaults saved. New projects start with them.");
}

export async function saveGovernanceAction(input: unknown): Promise<SaveResult> {
    const { user, company, services } = await requireWorkspace();
    return answer(
        await services.admin.saveGovernance(user, company, input),
        "Governance defaults saved. Every project follows them unless its PM changed that setting.",
    );
}

export async function saveProjectPolicyAction(input: unknown): Promise<SaveResult> {
    const { user, company, services } = await requireWorkspace();
    return answer(await services.admin.saveProjectPolicy(user, company, input), "Project defaults saved.");
}

export async function setAiAction(enabled: boolean): Promise<SaveResult> {
    const { user, company, services } = await requireWorkspace();
    return answer(await services.admin.setAi(user, company, Boolean(enabled)), enabled ? "AI is on." : "AI is off. Everything keeps working manually.");
}

type ExportResult = { ok: true; url: string; expiresAt: string; emailed: boolean } | { ok: false; message: string };

export async function exportWorkspaceAction(): Promise<ExportResult> {
    const { user, company, services } = await requireWorkspace();
    const r = await services.admin.exportWorkspace(user, company);
    return r.ok ? { ok: true, ...r.data } : { ok: false, message: r.error.message };
}

export async function deleteWorkspaceAction(confirmName: string): Promise<SaveResult> {
    const { user, company, services } = await requireWorkspace();
    const r = await services.admin.deleteWorkspace(user, company, String(confirmName ?? ""));
    if (!r.ok) return answer(r);
    (await cookies()).delete(WORKSPACE_COOKIE);
    revalidatePath("/", "layout");
    redirect(`/workspace-deleted/${company.id}`);
}
