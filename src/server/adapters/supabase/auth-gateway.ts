import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { AuthUser } from "@/server/domain/user";
import type { AuthGateway, OAuthProvider } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

/** AuthGateway backed by Supabase Auth. */
export class SupabaseAuthGateway implements AuthGateway {
    constructor(private readonly db: SupabaseClient) {}

    async currentUser(): Promise<AuthUser | null> {
        const { data, error } = await this.db.auth.getUser();
        if (error || !data.user) return null;
        const { data: profile } = await this.db.from("profiles").select("full_name").eq("id", data.user.id).maybeSingle();
        return {
            id: data.user.id,
            email: data.user.email ?? "",
            fullName: profile?.full_name ?? (data.user.user_metadata?.full_name as string | undefined) ?? null,
            emailVerified: Boolean(data.user.email_confirmed_at),
        };
    }

    async signUp(input: { fullName: string; email: string; password: string; redirectTo: string }) {
        const { data, error } = await this.db.auth.signUp({
            email: input.email,
            password: input.password,
            options: { data: { full_name: input.fullName }, emailRedirectTo: input.redirectTo },
        });
        if (error) {
            // Never reveal an existing account on screen (M01.01): treat it as success, the caller emails the owner.
            if (error.code === "user_already_exists" || /already registered/i.test(error.message))
                return ok({ needsVerification: true, existingVerified: true });
            if (error.code === "weak_password") return fail("weak_password", error.message, { password: error.message });
            if (error.code === "over_email_send_rate_limit") return fail("rate_limited", "Too many attempts. Try again in a few minutes.");
            return fail("signup_failed", "We couldn't create your account. Nothing you typed was lost. Try again.");
        }
        // Supabase hides an existing verified account by returning a user with no identities.
        const existingVerified = Boolean(data.user && data.user.identities && data.user.identities.length === 0);
        return ok({ needsVerification: !data.session, existingVerified });
    }

    async signIn(input: { email: string; password: string }): Promise<Result<null>> {
        const { error } = await this.db.auth.signInWithPassword(input);
        if (!error) return ok(null);
        if (error.code === "email_not_confirmed") return fail("email_not_confirmed", "Verify your email to sign in.");
        if (error.code === "invalid_credentials") return fail("invalid_credentials", "Incorrect email or password.");
        if (error.code === "over_request_rate_limit") return fail("rate_limited", "Too many attempts. Try again in a few minutes.");
        return fail("signin_failed", GENERIC_ERROR);
    }

    async resendVerification(email: string, redirectTo: string): Promise<Result<null>> {
        const { error } = await this.db.auth.resend({ type: "signup", email, options: { emailRedirectTo: redirectTo } });
        if (!error) return ok(null);
        if (error.code === "over_email_send_rate_limit") return fail("rate_limited", "Please wait a minute before asking for another email.");
        return fail("resend_failed", GENERIC_ERROR);
    }

    async requestPasswordReset(email: string, redirectTo: string): Promise<Result<null>> {
        const { error } = await this.db.auth.resetPasswordForEmail(email, { redirectTo });
        if (error?.code === "over_email_send_rate_limit") return fail("rate_limited", "Please wait a minute before asking for another email.");
        // Otherwise always succeed, so the form never reveals whether an account exists.
        return ok(null);
    }

    async updatePassword(password: string): Promise<Result<null>> {
        const { error } = await this.db.auth.updateUser({ password });
        if (!error) return ok(null);
        if (error.code === "weak_password") return fail("weak_password", error.message, { password: error.message });
        if (error.code === "same_password")
            return fail("same_password", "Choose a password you haven't used before.", { password: "Choose a password you haven't used before." });
        return fail("update_failed", GENERIC_ERROR);
    }

    async exchangeEmailLinkCode(code: string): Promise<Result<null>> {
        const { error } = await this.db.auth.exchangeCodeForSession(code);
        return error ? fail("link_invalid", "This link has expired or was already used.") : ok(null);
    }

    async signOut(): Promise<void> {
        await this.db.auth.signOut();
    }

    async signOutOthers(): Promise<void> {
        await this.db.auth.signOut({ scope: "others" });
    }

    async startOAuth(provider: OAuthProvider, redirectTo: string): Promise<Result<{ url: string }>> {
        const { data, error } = await this.db.auth.signInWithOAuth({
            provider: provider === "microsoft" ? "azure" : "google",
            options: { scopes: provider === "microsoft" ? "email" : undefined, redirectTo },
        });
        if (error || !data.url) return fail("oauth_failed", GENERIC_ERROR);
        return ok({ url: data.url });
    }
}
