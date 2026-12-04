"use server";

import { redirect } from "next/navigation";
import type { FormState } from "@/lib/form-state";
import { emailOnlySchema, fieldErrorsOf, logInSchema, resetPasswordSchema, safeNextPath, signUpSchema } from "@/lib/validation/auth";
import { services } from "@/server/container";

/**
 * Server actions for W01 TF01. Each returns a FormState so the form can show
 * inline errors and keep what the user typed (never a dead end).
 */

const str = (form: FormData, key: string) => String(form.get(key) ?? "");

export async function signUpAction(_prev: FormState, form: FormData): Promise<FormState> {
    const values = { fullName: str(form, "fullName"), email: str(form, "email") };
    const parsed = signUpSchema.safeParse({ ...values, password: str(form, "password") });
    if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };

    const result = await (await services()).auth.signUp(parsed.data);
    if (!result.ok) {
        if (result.error.code === "email_in_use") {
            return { status: "error", code: "email_in_use", fieldErrors: { email: result.error.message }, values };
        }
        return { status: "error", code: result.error.code, message: result.error.message, fieldErrors: result.error.fieldErrors, values };
    }

    if (!result.data.needsVerification) redirect("/welcome");
    redirect(`/verify-email?email=${encodeURIComponent(parsed.data.email)}`);
}

export async function logInAction(_prev: FormState, form: FormData): Promise<FormState> {
    const values = { email: str(form, "email") };
    const parsed = logInSchema.safeParse({ ...values, password: str(form, "password") });
    if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };

    const result = await (await services()).auth.signIn(parsed.data);
    if (!result.ok) return { status: "error", code: result.error.code, message: result.error.message, values };

    redirect(safeNextPath(str(form, "next")));
}

export async function resendVerificationAction(_prev: FormState, form: FormData): Promise<FormState> {
    const values = { email: str(form, "email") };
    const parsed = emailOnlySchema.safeParse(values);
    if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };

    const result = await (await services()).auth.resendVerification(parsed.data.email);
    if (!result.ok) return { status: "error", code: result.error.code, message: result.error.message, values };
    return { status: "success", message: "We've sent a new link. It can take a minute to arrive.", values };
}

export async function forgotPasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
    const values = { email: str(form, "email") };
    const parsed = emailOnlySchema.safeParse(values);
    if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };

    const result = await (await services()).auth.requestPasswordReset(parsed.data.email);
    if (!result.ok) return { status: "error", code: result.error.code, message: result.error.message, values };
    return { status: "success", values };
}

export async function resetPasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
    // The reset link signs the user in for this one purpose. No session means the link expired or was opened elsewhere.
    const { auth } = await services();
    if (!(await auth.currentUser())) {
        return { status: "error", code: "link_invalid", message: "This reset link has expired. Ask for a new one." };
    }

    const parsed = resetPasswordSchema.safeParse({ password: str(form, "password"), confirm: str(form, "confirm") });
    if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error) };

    const result = await auth.updatePassword(parsed.data.password);
    if (!result.ok) return { status: "error", code: result.error.code, message: result.error.message, fieldErrors: result.error.fieldErrors };
    redirect("/home");
}
