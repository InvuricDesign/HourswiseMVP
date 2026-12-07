"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { FormState } from "@/lib/form-state";
import { emailOnlySchema, fieldErrorsOf, logInSchema, resetPasswordSchema, safeNextPath, signUpSchema } from "@/lib/validation/auth";
import { services } from "@/server/container";

/**
 * Server actions for sign up, sign in, verification and password reset (Spec A, M01.01 to M01.04).
 * Each returns a FormState so the form shows inline errors and keeps what the person typed.
 */

const str = (form: FormData, key: string) => String(form.get(key) ?? "");

/** A device fingerprint for the sign up limit: network address and browser. Hashed before it is stored. */
async function deviceKey() {
    const h = await headers();
    const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
    return `${ip}|${h.get("user-agent") ?? ""}`;
}

export async function signUpAction(_prev: FormState, form: FormData): Promise<FormState> {
    const values = { fullName: str(form, "fullName"), email: str(form, "email") };
    const parsed = signUpSchema.safeParse({ ...values, password: str(form, "password") });
    if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };

    const result = await (await services()).auth.signUp(parsed.data, await deviceKey());
    if (!result.ok) return { status: "error", code: result.error.code, message: result.error.message, fieldErrors: result.error.fieldErrors, values };

    if (!result.data.needsVerification) redirect("/start");
    redirect(`/verify-email?email=${encodeURIComponent(parsed.data.email)}&name=${encodeURIComponent(parsed.data.fullName)}`);
}

export async function logInAction(_prev: FormState, form: FormData): Promise<FormState> {
    const values = { email: str(form, "email") };
    const parsed = logInSchema.safeParse({ ...values, password: str(form, "password") });
    if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };

    const result = await (await services()).auth.signIn(parsed.data);
    if (!result.ok) {
        // M01.02: an unverified person sees Check your email with Resend, not an error.
        if (result.error.code === "email_not_confirmed") redirect(`/verify-email?email=${encodeURIComponent(parsed.data.email)}&status=unverified`);
        return { status: "error", code: result.error.code, message: result.error.message, values: { ...values, retryAfter: String(result.retryAfter ?? 0) } };
    }

    redirect(safeNextPath(str(form, "next"), "/start"));
}

export async function resendVerificationAction(_prev: FormState, form: FormData): Promise<FormState> {
    const values = { email: str(form, "email") };
    const parsed = emailOnlySchema.safeParse(values);
    if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };

    const result = await (await services()).auth.resendVerification(parsed.data.email, "/start");
    if (!result.ok) return { status: "error", code: result.error.code, message: result.error.message, values };
    return { status: "success", message: "We've sent a new link. It can take a minute to arrive.", values };
}

export async function forgotPasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
    const values = { email: str(form, "email") };
    const parsed = emailOnlySchema.safeParse(values);
    if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };

    await (await services()).auth.requestPasswordReset(parsed.data.email);
    // M01.04: always the same answer, so the screen never says whether an account exists.
    return { status: "success", values };
}

export async function resetPasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
    // The reset link signs the person in for this one purpose. No session means the link expired or was used.
    const { auth } = await services();
    if (!(await auth.currentUser())) {
        return { status: "error", code: "link_invalid", message: "This link has expired." };
    }

    const parsed = resetPasswordSchema.safeParse({ password: str(form, "password"), confirm: str(form, "confirm") });
    if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error) };

    const result = await auth.updatePassword(parsed.data.password);
    if (!result.ok) return { status: "error", code: result.error.code, message: result.error.message, fieldErrors: result.error.fieldErrors };
    redirect("/start");
}

/** Leaving an invite screen signed in as someone else: sign out and come back to the invite (M01.06). */
export async function signOutAndContinueAction(token: string) {
    await (await services()).auth.signOut();
    const store = await cookies();
    store.delete("hw_ws");
    redirect(`/invite/${encodeURIComponent(token)}`);
}
