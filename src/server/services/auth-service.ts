import { createHash } from "node:crypto";
import type { AuthUser } from "@/server/domain/user";
import type { AuthGateway, OAuthProvider, RateLimiter } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { NotificationService } from "@/server/services/notification-service";

/** Limits from Spec A (all marked Proposed and signed off with the spec). */
export const LIMITS = {
    signUpPerDevicePerHour: 5,
    failedSignInsBeforePause: 5,
    signInPauseSeconds: 15 * 60,
    verificationEmailsPerHour: 5,
    resetEmailsPerHour: 5,
} as const;

const hash = (kind: string, value: string) => `${kind}:${createHash("sha256").update(value.trim().toLowerCase()).digest("hex").slice(0, 40)}`;

export type SignInOutcome = Result<null> & { retryAfter?: number };

/**
 * Accounts and sessions (Spec A, M01.01 to M01.05). Never reveals on screen whether an email
 * has an account: people find out safely through their inbox.
 */
export class AuthService {
    private cachedUser: Promise<AuthUser | null> | null = null;

    constructor(
        private readonly gateway: AuthGateway,
        private readonly limiter: RateLimiter,
        private readonly notifications: NotificationService,
        private readonly siteUrl: string,
        private readonly providers: { microsoft: boolean; google: boolean },
    ) {}

    /** The signed in user, looked up once per request. */
    currentUser(): Promise<AuthUser | null> {
        this.cachedUser ??= this.gateway.currentUser();
        return this.cachedUser;
    }

    get enabledProviders() {
        return this.providers;
    }

    /**
     * M01.01.S1. The screen is the same whether or not the email already has an account. When it has a
     * verified one, its owner gets an email with Sign in and Reset password instead of a second account.
     */
    async signUp(
        input: { fullName: string; email: string; password: string },
        device: string,
        next = "/welcome",
    ): Promise<Result<{ needsVerification: boolean }>> {
        const email = input.email.trim().toLowerCase();
        const limit = await this.limiter.hit(hash("signup", device), LIMITS.signUpPerDevicePerHour, 3600);
        if (!limit.allowed) return fail("rate_limited", "Too many attempts. Try again in a few minutes.");

        const result = await this.gateway.signUp({ ...input, email, redirectTo: this.link(next) });
        if (!result.ok) return result;
        if (result.data.existingVerified) {
            await this.notifications.emailAddress({ companyId: null, workspaceName: "Hourswise", replyTo: null }, email, {
                title: "You already have a Hourswise account",
                body: "Someone tried to create a new Hourswise account with this email. You already have one, so nothing new was created. Sign in, or set a new password if you've forgotten it.",
                actionLabel: "Sign in",
                link: `/log-in?email=${encodeURIComponent(email)}`,
                secondary: { label: "Reset password", link: `/forgot-password?email=${encodeURIComponent(email)}` },
                reason: "someone tried to sign up to Hourswise with this email address. If it wasn't you, you can ignore this email",
            });
            return ok({ needsVerification: true });
        }
        return ok({ needsVerification: result.data.needsVerification });
    }

    /** M01.03.S1. Five wrong passwords on one account pause sign in for 15 minutes. */
    async signIn(input: { email: string; password: string }): Promise<SignInOutcome> {
        const key = hash("signin", input.email);
        const paused = await this.limiter.hit(key, LIMITS.failedSignInsBeforePause, LIMITS.signInPauseSeconds, false);
        if (!paused.allowed) return { ...fail("paused", "Sign in is paused for this account after too many tries."), retryAfter: paused.retryAfter };

        const result = await this.gateway.signIn({ email: input.email.trim().toLowerCase(), password: input.password });
        if (result.ok) {
            await this.limiter.clear(key);
            this.cachedUser = null;
            return result;
        }
        if (result.error.code === "invalid_credentials") {
            const after = await this.limiter.hit(key, LIMITS.failedSignInsBeforePause, LIMITS.signInPauseSeconds, true);
            const now = await this.limiter.hit(key, LIMITS.failedSignInsBeforePause, LIMITS.signInPauseSeconds, false);
            if (!now.allowed)
                return { ...fail("paused", "Sign in is paused for this account after too many tries."), retryAfter: now.retryAfter || after.retryAfter };
        }
        return result;
    }

    async resendVerification(email: string, next = "/welcome"): Promise<Result<null>> {
        const limit = await this.limiter.hit(hash("verify", email), LIMITS.verificationEmailsPerHour, 3600);
        if (!limit.allowed) return fail("rate_limited", "You've asked for 5 emails this hour. Wait a while, then try again.");
        return this.gateway.resendVerification(email.trim().toLowerCase(), this.link(next));
    }

    async requestPasswordReset(email: string): Promise<Result<null>> {
        const limit = await this.limiter.hit(hash("reset", email), LIMITS.resetEmailsPerHour, 3600);
        // Same answer either way: the screen never says whether an account exists.
        if (!limit.allowed) return ok(null);
        return this.gateway.requestPasswordReset(email.trim().toLowerCase(), this.link("/reset-password"));
    }

    /** M01.04. A new password signs the person out everywhere else. */
    async updatePassword(password: string): Promise<Result<null>> {
        const result = await this.gateway.updatePassword(password);
        if (result.ok) await this.gateway.signOutOthers();
        return result;
    }

    completeEmailLink(code: string) {
        this.cachedUser = null;
        return this.gateway.exchangeEmailLinkCode(code);
    }

    signOut() {
        this.cachedUser = null;
        return this.gateway.signOut();
    }

    /** M01.05. Microsoft first, Google right after; each switched on once its app registration exists. */
    startOAuth(provider: OAuthProvider, next: string, from: string): Promise<Result<{ url: string }>> {
        if (!this.providers[provider]) {
            const name = provider === "microsoft" ? "Microsoft" : "Google";
            return Promise.resolve(fail("provider_disabled", `${name} sign in isn't available yet. Use your email instead.`));
        }
        return this.gateway.startOAuth(provider, `${this.link(next)}&via=${provider}&from=${encodeURIComponent(from)}`);
    }

    /** Email and sign in links land on the callback, which then continues to `next`. */
    private link(next: string) {
        return `${this.siteUrl}/auth/callback?next=${encodeURIComponent(next)}`;
    }
}
