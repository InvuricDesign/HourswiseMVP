"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { WORKSPACE_COOKIE } from "@/lib/cookies";
import type { FormState } from "@/lib/form-state";
import { fieldErrorsOf, inviteSignUpSchema } from "@/lib/validation/auth";
import { services } from "@/server/container";
import type { InvitationOutcome } from "@/server/domain/invitation";

/** Accepting, declining and renewing invitations (Spec A, M01.06). */

const REASONS: Record<string, string> = {
    wrong_account: "This invite is for a different email than the one you're signed in with.",
    removed: "You no longer have access to this workspace.",
    expired: "This invite has expired.",
    revoked: "This invite is no longer valid.",
    declined: "You declined this invite.",
    not_found: "This invite link isn't valid.",
};

async function land(outcome: InvitationOutcome & { ok: true }): Promise<never> {
    (await cookies()).set(WORKSPACE_COOKIE, outcome.companyId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 400 * 24 * 3600,
    });
    revalidatePath("/", "layout");
    redirect(outcome.kind === "client" ? "/portal" : "/home");
}

export async function acceptInviteAction(token: string): Promise<{ message: string }> {
    const svc = await services();
    const user = await svc.auth.currentUser();
    if (!user) redirect(`/log-in?next=${encodeURIComponent(`/invite/${token}`)}`);
    const outcome = await svc.invitations.accept(user, token);
    if (outcome.ok) return land(outcome);
    return { message: REASONS[outcome.reason] ?? "We couldn't accept the invite. Try again." };
}

export async function signUpFromInviteAction(token: string, _prev: FormState, form: FormData): Promise<FormState> {
    const values = { fullName: String(form.get("fullName") ?? "") };
    const parsed = inviteSignUpSchema.safeParse({ ...values, password: String(form.get("password") ?? "") });
    if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };

    const result = await (await services()).invitations.signUpAndAccept(token, parsed.data);
    if (!result.ok) {
        if (result.error.code === "has_account" || result.error.code === "signin_failed") {
            redirect(`/log-in?next=${encodeURIComponent(`/invite/${token}`)}&status=invite_account`);
        }
        return { status: "error", code: result.error.code, message: result.error.message, values };
    }
    if (result.data.ok) return land(result.data);
    return { status: "error", message: REASONS[result.data.reason] ?? "We couldn't accept the invite. Try again.", values };
}

export async function declineInviteAction(token: string): Promise<{ ok: boolean; message?: string }> {
    const result = await (await services()).invitations.decline(token);
    revalidatePath(`/invite/${token}`);
    return result.ok ? { ok: true } : { ok: false, message: REASONS[result.reason ?? ""] ?? "We couldn't decline the invite. Try again." };
}

export async function askForNewInviteAction(token: string): Promise<{ ok: boolean; message?: string }> {
    const result = await (await services()).invitations.askForNew(token);
    return result.ok ? { ok: true } : { ok: false, message: "We couldn't reach the person who invited you. Try again." };
}
