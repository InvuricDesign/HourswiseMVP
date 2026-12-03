import "server-only";
import { cache } from "react";
import { getSupabase } from "@/server/backend/supabase";
import { serverEnv } from "@/server/env";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

export type CurrentUser = {
    id: string;
    email: string;
    fullName: string | null;
    emailVerified: boolean;
};

/** Auth providers the product supports. Microsoft is planned; Google is secondary. */
export type OAuthProvider = "microsoft";

/** The signed in user for this request, or null. Cached per request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
    const supabase = await getSupabase();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;

    const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", data.user.id).maybeSingle();

    return {
        id: data.user.id,
        email: data.user.email ?? "",
        fullName: profile?.full_name ?? (data.user.user_metadata?.full_name as string | undefined) ?? null,
        emailVerified: Boolean(data.user.email_confirmed_at),
    };
});

export async function signUpWithEmail(input: { fullName: string; email: string; password: string }): Promise<Result<{ needsVerification: boolean }>> {
    const supabase = await getSupabase();
    const { data, error } = await supabase.auth.signUp({
        email: input.email,
        password: input.password,
        options: {
            data: { full_name: input.fullName },
            emailRedirectTo: `${serverEnv.siteUrl}/auth/callback?next=/welcome`,
        },
    });

    if (error) {
        if (error.code === "user_already_exists" || /already registered/i.test(error.message)) {
            return fail("email_in_use", "An account with this email already exists.");
        }
        if (error.code === "weak_password") return fail("weak_password", error.message, { password: error.message });
        if (error.code === "over_email_send_rate_limit") {
            return fail("rate_limited", "Too many emails sent. Please wait a few minutes and try again.");
        }
        return fail("signup_failed", GENERIC_ERROR);
    }

    // Supabase returns a user with no identities when the email is already registered (to avoid leaking accounts).
    if (data.user && data.user.identities && data.user.identities.length === 0) {
        return fail("email_in_use", "An account with this email already exists.");
    }

    return ok({ needsVerification: !data.session });
}

export async function signInWithEmail(input: { email: string; password: string }): Promise<Result<null>> {
    const supabase = await getSupabase();
    const { error } = await supabase.auth.signInWithPassword(input);

    if (error) {
        if (error.code === "email_not_confirmed") return fail("email_not_confirmed", "Please verify your email before logging in.");
        if (error.code === "invalid_credentials") return fail("invalid_credentials", "The email or password is incorrect.");
        return fail("signin_failed", GENERIC_ERROR);
    }
    return ok(null);
}

export async function resendVerification(email: string): Promise<Result<null>> {
    const supabase = await getSupabase();
    const { error } = await supabase.auth.resend({
        type: "signup",
        email,
        options: { emailRedirectTo: `${serverEnv.siteUrl}/auth/callback?next=/welcome` },
    });
    if (error) {
        if (error.code === "over_email_send_rate_limit") return fail("rate_limited", "Please wait a minute before asking for another email.");
        return fail("resend_failed", GENERIC_ERROR);
    }
    return ok(null);
}

export async function requestPasswordReset(email: string): Promise<Result<null>> {
    const supabase = await getSupabase();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${serverEnv.siteUrl}/auth/callback?next=/reset-password`,
    });
    if (error && error.code === "over_email_send_rate_limit") return fail("rate_limited", "Please wait a minute before asking for another email.");
    // Always succeed otherwise, so the form never reveals whether an email has an account.
    return ok(null);
}

export async function updatePassword(password: string): Promise<Result<null>> {
    const supabase = await getSupabase();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
        if (error.code === "weak_password") return fail("weak_password", error.message, { password: error.message });
        if (error.code === "same_password") return fail("same_password", "Choose a password you haven't used before.");
        return fail("update_failed", GENERIC_ERROR);
    }
    return ok(null);
}

/** Exchanges the code from an email link (verification or password reset) for a session. */
export async function completeEmailLink(code: string): Promise<Result<null>> {
    const supabase = await getSupabase();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return fail("link_invalid", "This link has expired or was already used.");
    return ok(null);
}

export async function signOut(): Promise<void> {
    const supabase = await getSupabase();
    await supabase.auth.signOut();
}

/** Starts an OAuth sign in. Returns the provider URL to redirect to. */
export async function startOAuthSignIn(provider: OAuthProvider): Promise<Result<{ url: string }>> {
    if (process.env.NEXT_PUBLIC_ENABLE_MICROSOFT_SIGN_IN !== "true") {
        return fail("provider_disabled", "Microsoft sign in isn't available yet.");
    }
    const supabase = await getSupabase();
    const { data, error } = await supabase.auth.signInWithOAuth({
        provider: provider === "microsoft" ? "azure" : provider,
        options: { scopes: "email", redirectTo: `${serverEnv.siteUrl}/auth/callback?next=/welcome` },
    });
    if (error || !data.url) return fail("oauth_failed", GENERIC_ERROR);
    return ok({ url: data.url });
}
