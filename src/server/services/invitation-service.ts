import { type Invitation, type InvitationOutcome, looksLikeInviteToken } from "@/server/domain/invitation";
import type { AuthUser } from "@/server/domain/user";
import type { AuthGateway, InvitationRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

const NOT_FOUND = "This invite link isn't valid. Ask the person who invited you to send a new one.";

/** Accepting invitations (Spec A, M01.06). Sending them is M03.01 and M03.04. */
export class InvitationService {
    constructor(
        private readonly invitations: InvitationRepository,
        private readonly gateway: AuthGateway,
    ) {}

    async preview(token: string): Promise<Invitation | null> {
        if (!looksLikeInviteToken(token)) return null;
        const invite = await this.invitations.preview(token);
        return invite.status === "not_found" ? null : invite;
    }

    /** Signed in with the invited email: join. Opening an already accepted invite just opens the workspace. */
    async accept(user: AuthUser, token: string): Promise<InvitationOutcome> {
        if (!looksLikeInviteToken(token)) return { ok: false, reason: "not_found" };
        return this.invitations.accept(token);
    }

    /**
     * No account yet: create one from the invite. The email comes from the invite and cannot be changed,
     * and no verification email is needed because the link proves the address.
     */
    async signUpAndAccept(token: string, input: { fullName: string; password: string }): Promise<Result<InvitationOutcome>> {
        const invite = await this.preview(token);
        if (!invite) return fail("not_found", NOT_FOUND);
        if (invite.status !== "sent") return fail(invite.status, "This invite can't be used any more.");
        if (invite.hasAccount) return fail("has_account", "You already have an account. Sign in to accept.");

        const created = await this.gateway.signUp({ fullName: input.fullName, email: invite.email, password: input.password, redirectTo: "" });
        if (!created.ok) return created;
        if (created.data.existingVerified) return fail("has_account", "You already have an account. Sign in to accept.");

        // A session already exists when the project does not require verification; otherwise confirm, then sign in.
        if (created.data.needsVerification) {
            const confirmed = await this.invitations.confirmInvitedEmail(token);
            if (!confirmed) return fail("confirm_failed", "We couldn't finish creating your account. Try again.");
            const signedIn = await this.gateway.signIn({ email: invite.email, password: input.password });
            if (!signedIn.ok) return fail("signin_failed", "Your account is ready. Sign in to accept the invite.");
        }
        return ok(await this.invitations.accept(token));
    }

    async decline(token: string) {
        if (!looksLikeInviteToken(token)) return { ok: false, reason: "not_found" };
        return this.invitations.respond(token, "decline");
    }

    /** Expired invite: one click asks the inviter for a new one. */
    async askForNew(token: string) {
        if (!looksLikeInviteToken(token)) return { ok: false, reason: "not_found" };
        return this.invitations.respond(token, "ask_again");
    }
}
