import "server-only";
import type { AuthUser } from "@/server/domain/user";
import type { AuthGateway } from "@/server/ports";
import type { Result } from "@/server/result";
import { fail } from "@/server/result";

/** Account creation, login and password recovery (W01 TF01). */
export class AuthService {
    private cachedUser: Promise<AuthUser | null> | null = null;

    constructor(
        private readonly gateway: AuthGateway,
        private readonly siteUrl: string,
        private readonly microsoftEnabled: boolean,
    ) {}

    /** The signed in user, looked up once per request. */
    currentUser(): Promise<AuthUser | null> {
        this.cachedUser ??= this.gateway.currentUser();
        return this.cachedUser;
    }

    signUp(input: { fullName: string; email: string; password: string }) {
        return this.gateway.signUp({ ...input, redirectTo: this.link("/welcome") });
    }

    signIn(input: { email: string; password: string }) {
        return this.gateway.signIn(input);
    }

    resendVerification(email: string) {
        return this.gateway.resendVerification(email, this.link("/welcome"));
    }

    requestPasswordReset(email: string) {
        return this.gateway.requestPasswordReset(email, this.link("/reset-password"));
    }

    updatePassword(password: string) {
        return this.gateway.updatePassword(password);
    }

    completeEmailLink(code: string) {
        return this.gateway.exchangeEmailLinkCode(code);
    }

    signOut() {
        this.cachedUser = null;
        return this.gateway.signOut();
    }

    startMicrosoftSignIn(): Promise<Result<{ url: string }>> {
        if (!this.microsoftEnabled) return Promise.resolve(fail("provider_disabled", "Microsoft sign in isn't available yet."));
        return this.gateway.startOAuth("microsoft", this.link("/welcome"));
    }

    /** Email links land on the callback, which then continues to `next`. */
    private link(next: string) {
        return `${this.siteUrl}/auth/callback?next=${encodeURIComponent(next)}`;
    }
}
