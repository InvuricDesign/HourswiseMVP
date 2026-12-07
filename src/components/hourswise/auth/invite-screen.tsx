"use client";

import { useState, useTransition } from "react";
import { Building07, Mail01, XCircle } from "@untitledui/icons";
import { signOutAndContinueAction } from "@/app/(auth)/actions";
import { acceptInviteAction, askForNewInviteAction, declineInviteAction, signUpFromInviteAction } from "@/app/(auth)/invite/actions";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { AuthHeading } from "@/components/hourswise/auth/auth-layout";
import { Field, FormAlert, PasswordField, useFormAction } from "@/components/hourswise/forms";
import { possessive } from "@/lib/countries";
import { FIELD_CHECKS, PASSWORD_RULES } from "@/lib/validation/auth";
import { type Invitation, ROLE_LABELS } from "@/server/domain/invitation";

/**
 * Accept invitation (Spec A, M01.06). Signed in with the invited email: Accept or Decline.
 * No account: sign up with the email filled in and locked. Account, signed out: sign in.
 * Every end state says what happened and what to do next.
 */

const Tile = ({ children }: { children: React.ReactNode }) => (
    <span className="mb-6 flex size-12 items-center justify-center rounded-xl bg-primary text-fg-brand-primary shadow-md ring-1 ring-secondary">
        {children}
    </span>
);

const roleOf = (invite: Invitation) => ROLE_LABELS[(invite.kind === "client" ? invite.clientRole : invite.role) ?? "member"] ?? "Team Member";

const placeOf = (invite: Invitation) =>
    invite.kind === "client"
        ? `${possessive(invite.workspaceName ?? "")} project portal for ${invite.clientOrgName ?? "your organisation"}`
        : (invite.workspaceName ?? "the workspace");

const Summary = ({ invite }: { invite: Invitation }) => (
    <div className="mb-6 flex flex-col gap-3 rounded-xl border border-secondary p-4">
        <div className="flex items-center gap-3">
            {invite.workspaceLogo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={invite.workspaceLogo} alt="" className="size-10 rounded-lg object-contain ring-1 ring-secondary" />
            ) : (
                <span className="flex size-10 items-center justify-center rounded-lg bg-secondary text-sm font-semibold text-tertiary">
                    {(invite.workspaceName ?? "?").slice(0, 1).toUpperCase()}
                </span>
            )}
            <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-semibold text-primary">{invite.workspaceName}</span>
                <span className="text-sm text-tertiary">
                    {roleOf(invite)}
                    {invite.kind === "client" && invite.clientOrgName ? `, ${invite.clientOrgName}` : ""}
                </span>
            </div>
        </div>
        {invite.projects.length > 0 && (
            <p className="text-sm text-tertiary">
                Projects: <span className="text-secondary">{invite.projects.join(", ")}</span>
            </p>
        )}
        {invite.inviterName && <p className="text-sm text-tertiary">Invited by {invite.inviterName}</p>}
    </div>
);

export const InviteScreen = ({ token, invite, signedInEmail }: { token: string; invite: Invitation | null; signedInEmail: string | null }) => {
    const [pending, startTransition] = useTransition();
    const [message, setMessage] = useState<string | null>(null);
    const [done, setDone] = useState<"declined" | "asked" | null>(null);

    if (!invite) {
        return (
            <>
                <Tile>
                    <XCircle className="size-6" />
                </Tile>
                <AuthHeading
                    title="This invite link isn't valid"
                    description="Check that you opened the whole link, or ask the person who invited you to send a new one."
                />
            </>
        );
    }

    const inviter = invite.inviterName ?? "the person who invited you";

    if (invite.status === "workspace_gone")
        return <AuthHeading title="This workspace no longer exists" description="There's nothing to join. You can set up your own workspace instead." />;
    if (invite.status === "revoked") return <AuthHeading title="This invite is no longer valid" description={`Contact ${inviter} if you still need access.`} />;
    if (invite.status === "removed")
        return (
            <AuthHeading title={`You no longer have access to ${invite.workspaceName}`} description={`Contact ${inviter} if you think this is a mistake.`} />
        );
    if (invite.status === "declined" || done === "declined")
        return <AuthHeading title="You declined this invite" description={`We've let ${inviter} know. If you change your mind, ask them for a new invite.`} />;

    if (invite.status === "expired") {
        return (
            <>
                <Tile>
                    <Mail01 className="size-6" />
                </Tile>
                <AuthHeading
                    title="This invite has expired"
                    description={
                        done === "asked" ? `We've asked ${inviter} to send you a new one.` : "Invites work for 7 days. Ask for a new one in one click."
                    }
                />
                {message && <FormAlert>{message}</FormAlert>}
                {done !== "asked" && (
                    <Button
                        size="lg"
                        className="w-full"
                        isLoading={pending}
                        showTextWhileLoading
                        onClick={() =>
                            startTransition(async () => {
                                const r = await askForNewInviteAction(token);
                                if (r.ok) setDone("asked");
                                else setMessage(r.message ?? "Try again.");
                            })
                        }
                    >
                        Ask {invite.inviterName ?? "them"} for a new one
                    </Button>
                )}
            </>
        );
    }

    const isInvitee = signedInEmail?.toLowerCase() === invite.email;

    // Signed in as someone else: cannot accept in this account.
    if (signedInEmail && !isInvitee) {
        return (
            <>
                <AuthHeading title={`Join ${placeOf(invite)}`} />
                <FormAlert title="This invite is for a different email">
                    This invite is for {invite.email}. You're signed in as {signedInEmail}.
                </FormAlert>
                <div className="mt-6 flex flex-col gap-3">
                    <Button size="lg" isLoading={pending} showTextWhileLoading onClick={() => startTransition(() => signOutAndContinueAction(token))}>
                        Sign out and continue
                    </Button>
                    <Button size="lg" color="secondary" href="/start">
                        Cancel
                    </Button>
                </div>
            </>
        );
    }

    // Signed in with the invited email, or the invite was already accepted.
    if (isInvitee) {
        return (
            <>
                <AuthHeading
                    title={invite.status === "accepted" ? `You're already in ${invite.workspaceName}` : `Join ${placeOf(invite)}`}
                    description={`As ${roleOf(invite)}.`}
                />
                <Summary invite={invite} />
                {message && <FormAlert>{message}</FormAlert>}
                <div className="mt-2 flex flex-col gap-3">
                    <Button
                        size="lg"
                        iconLeading={Building07}
                        isLoading={pending}
                        showTextWhileLoading
                        onClick={() =>
                            startTransition(async () => {
                                const r = await acceptInviteAction(token);
                                if (r?.message) setMessage(r.message);
                            })
                        }
                    >
                        {invite.status === "accepted" ? `Open ${invite.workspaceName}` : "Accept"}
                    </Button>
                    {invite.status === "sent" && (
                        <Button
                            size="lg"
                            color="secondary"
                            isDisabled={pending}
                            onClick={() =>
                                startTransition(async () => {
                                    const r = await declineInviteAction(token);
                                    if (r.ok) setDone("declined");
                                    else setMessage(r.message ?? "Try again.");
                                })
                            }
                        >
                            Decline
                        </Button>
                    )}
                </div>
            </>
        );
    }

    // Signed out with an account: sign in with the email filled in.
    if (invite.hasAccount || invite.status === "accepted") {
        return (
            <>
                <AuthHeading title={`Join ${placeOf(invite)}`} description={`Sign in as ${invite.email} to continue.`} />
                <Summary invite={invite} />
                <Button size="lg" className="w-full" href={`/log-in?email=${encodeURIComponent(invite.email)}&next=${encodeURIComponent(`/invite/${token}`)}`}>
                    Sign in to accept
                </Button>
            </>
        );
    }

    return <InviteSignUp token={token} invite={invite} />;
};

/** No account yet: name and password only. The invite proves the email, so there is no verification email. */
const InviteSignUp = ({ token, invite }: { token: string; invite: Invitation }) => {
    const [state, action, pending] = useFormAction(signUpFromInviteAction.bind(null, token));
    return (
        <>
            <AuthHeading title={`Join ${placeOf(invite)}`} description={`Create your account to join as ${roleOf(invite)}.`} />
            <Summary invite={invite} />
            <form action={action} className="flex flex-col gap-5" noValidate>
                {state.message && <FormAlert>{state.message}</FormAlert>}
                <Input label="Email" value={invite.email} isReadOnly isDisabled hint="Set by your invite" />
                <Field name="fullName" label="Full name" autoComplete="name" placeholder="Your name" state={state} autoFocus validate={FIELD_CHECKS.fullName} />
                <PasswordField
                    state={state}
                    autoComplete="new-password"
                    rules={PASSWORD_RULES}
                    placeholder="Create a password"
                    validate={FIELD_CHECKS.newPassword}
                />
                <Button type="submit" size="lg" isLoading={pending} showTextWhileLoading>
                    {pending ? "Joining" : "Create account and join"}
                </Button>
            </form>
        </>
    );
};
