"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { WORKSPACE_COOKIE } from "@/lib/cookies";
import type { DuplicateMatch } from "@/server/domain/company";
import { type CompanyDetails, type WebsiteSuggestion, companyDetailsSchema } from "@/server/services/workspace-service";
import { requireVerifiedUser } from "@/server/session";

/** Company setup and join requests (Spec A, M01.08 and M01.09). Every action keeps what was typed. */

type FieldErrors = Record<string, string>;

const errorsOf = (issues: { path: PropertyKey[]; message: string }[]): FieldErrors => {
    const out: FieldErrors = {};
    for (const i of issues) out[String(i.path[0] ?? "form")] ??= i.message;
    return out;
};

type DetailsResult =
    | {
          ok: true;
          defaults: { workingDays: string[]; workingHours: { start: string; end: string }; checkInTime: string; reportDay: string };
          settings: unknown | null;
      }
    | { ok: false; fieldErrors?: FieldErrors; message?: string; duplicate?: DuplicateMatch };

/** Step 1: validate, save progress, and look for a workspace that may be the same company. */
export async function submitDetailsAction(input: Record<string, string>, skipDuplicateCheck: boolean): Promise<DetailsResult> {
    const { user, services } = await requireVerifiedUser();
    const parsed = companyDetailsSchema.safeParse(input);
    if (!parsed.success) return { ok: false, fieldErrors: errorsOf(parsed.error.issues) };

    const result = await services.workspaces.submitDetails(user, parsed.data, skipDuplicateCheck);
    if (!result.ok) return { ok: false, message: result.error.message };
    if (result.data.duplicates.length > 0) return { ok: false, duplicate: result.data.duplicates[0] };

    const draft = await services.workspaces.loadDraft();
    return { ok: true, defaults: services.workspaces.defaultsFor(parsed.data.country), settings: draft?.settings ?? null };
}

export type FillResult = { ok: true; suggestion: WebsiteSuggestion } | { ok: false; message: string };

/** M01.08.S2: Fill from website. Optional; nothing typed is ever overwritten (the form decides that). */
export async function fillFromWebsiteAction(website: string): Promise<FillResult> {
    const { user, services } = await requireVerifiedUser();
    const result = await services.workspaces.fillFromWebsite(user, String(website ?? "").slice(0, 200));
    return result.ok ? { ok: true, suggestion: result.data } : { ok: false, message: result.error.message };
}

export type CreateResult = { ok: true } | { ok: false; message: string; fieldErrors?: FieldErrors; step?: 1 | 2 };

/** Step 2: create the workspace on Free. The creator becomes Workspace Admin and lands on Home. */
export async function createWorkspaceAction(input: Record<string, string>, settings: unknown): Promise<CreateResult> {
    const { user, services } = await requireVerifiedUser();
    const parsed = companyDetailsSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: "Some company details need fixing.", fieldErrors: errorsOf(parsed.error.issues), step: 1 };
    const details: CompanyDetails = parsed.data;

    // Keep step 2 as chosen, so a failure or a closed tab loses nothing.
    await services.workspaces.saveSettingsDraft(details, settings);
    const created = await services.workspaces.create(user, details, settings);
    if (!created.ok) return { ok: false, message: created.error.message, fieldErrors: created.error.fieldErrors, step: 2 };

    (await cookies()).set(WORKSPACE_COOKIE, created.data.id, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 400 * 24 * 3600,
    });
    revalidatePath("/", "layout");
    return { ok: true };
}

/** M01.09.S2: ask the Admins of a matching workspace to let me in. */
export async function requestToJoinAction(companyId: string): Promise<{ ok: boolean; message?: string }> {
    const { services } = await requireVerifiedUser();
    if (!/^[0-9a-f-]{36}$/i.test(companyId)) return { ok: false, message: "We couldn't send your request. Try again." };
    const result = await services.workspaces.requestToJoin(companyId);
    revalidatePath("/welcome");
    return result.ok ? { ok: true } : { ok: false, message: result.error.message };
}

export async function cancelJoinRequestAction(id: string): Promise<void> {
    const { services } = await requireVerifiedUser();
    if (!/^[0-9a-f-]{36}$/i.test(id)) return;
    await services.workspaces.cancelJoinRequest(id);
    revalidatePath("/welcome");
}
