"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Mail01 } from "@untitledui/icons";
import { forgotPasswordAction, logInAction, resendVerificationAction, resetPasswordAction, signUpAction } from "@/app/(auth)/actions";
import { Button } from "@/components/base/buttons/button";
import { AuthHeading } from "@/components/hourswise/auth/auth-layout";
import { Field, FormAlert, PasswordField, TextLink, useFormAction } from "@/components/hourswise/forms";
import { PASSWORD_RULES } from "@/lib/validation/auth";

/**
 * W01 TF01 screens. Every error from the SOW's acceptance criteria has a visible,
 * recoverable state here.
 */

const MicrosoftButton = () =>
    process.env.NEXT_PUBLIC_ENABLE_MICROSOFT_SIGN_IN === "true" ? (
        <>
            <a
                href="/auth/microsoft"
                className="flex h-11 items-center justify-center gap-3 rounded-lg bg-primary text-md font-semibold text-secondary shadow-xs ring-1 ring-primary transition hover:bg-primary_hover"
            >
                <svg viewBox="0 0 21 21" className="size-5" aria-hidden>
                    <path fill="#f25022" d="M1 1h9v9H1z" />
                    <path fill="#00a4ef" d="M1 11h9v9H1z" />
                    <path fill="#7fba00" d="M11 1h9v9h-9z" />
                    <path fill="#ffb900" d="M11 11h9v9h-9z" />
                </svg>
                Continue with Microsoft
            </a>
            <div className="flex items-center gap-3 text-sm text-quaternary">
                <span className="h-px flex-1 bg-border-secondary" /> or <span className="h-px flex-1 bg-border-secondary" />
            </div>
        </>
    ) : null;

/* ---------------------------------- Sign up --------------------------------- */

export const SignUpForm = ({ email: initialEmail }: { email?: string }) => {
    const [state, action, pending] = useFormAction(signUpAction, { status: "idle", values: initialEmail ? { email: initialEmail } : undefined });
    const emailInUse = state.code === "email_in_use";
    const email = state.values?.email ?? "";

    return (
        <>
            <AuthHeading title="Create your account" description="Set up Hourswise for your team in a couple of minutes." />
            <form action={action} className="flex flex-col gap-5" noValidate>
                <MicrosoftButton />
                {state.message && state.code !== "email_in_use" && <FormAlert>{state.message}</FormAlert>}
                {emailInUse && (
                    <FormAlert
                        tone="info"
                        title="You already have an account"
                        action={
                            <span className="flex gap-4">
                                <TextLink href={`/log-in?email=${encodeURIComponent(email)}`}>Log in</TextLink>
                                <TextLink href={`/forgot-password?email=${encodeURIComponent(email)}`}>Reset password</TextLink>
                            </span>
                        }
                    >
                        {email} is already registered.
                    </FormAlert>
                )}
                <Field name="fullName" label="Full name" autoComplete="name" placeholder="Your name" state={state} autoFocus />
                <Field name="email" label="Work email" type="email" autoComplete="email" placeholder="name@company.com" state={state} />
                <PasswordField state={state} autoComplete="new-password" rules={PASSWORD_RULES} placeholder="Create a password" />
                <Button type="submit" size="lg" isLoading={pending} showTextWhileLoading className="mt-1">
                    {pending ? "Creating account" : "Create account"}
                </Button>
                <p className="text-center text-sm text-tertiary">
                    Already have an account? <TextLink href="/log-in">Log in</TextLink>
                </p>
            </form>
        </>
    );
};

/* ---------------------------------- Log in ---------------------------------- */

export const LogInForm = ({ next, status, email }: { next?: string; status?: string; email?: string }) => {
    const [state, action, pending] = useFormAction(logInAction, { status: "idle", values: email ? { email } : undefined });
    const typedEmail = state.values?.email ?? email ?? "";
    const [failures, setFailures] = useState(0);
    useEffect(() => {
        if (state.code === "invalid_credentials") setFailures((n) => n + 1);
    }, [state]);
    const forgotHref = `/forgot-password${typedEmail ? `?email=${encodeURIComponent(typedEmail)}` : ""}`;

    return (
        <>
            <AuthHeading title="Welcome back" description="Log in to pick up where you left off." />
            <form action={action} className="flex flex-col gap-5" noValidate>
                <input type="hidden" name="next" value={next ?? ""} />
                <MicrosoftButton />
                {status === "verified" && state.status === "idle" && (
                    <FormAlert tone="success" title="Your email is verified">
                        Log in to finish setting up your account.
                    </FormAlert>
                )}
                {status === "reset" && state.status === "idle" && (
                    <FormAlert tone="success">Your password is updated. Log in with your new password.</FormAlert>
                )}
                {state.code === "email_not_confirmed" ? (
                    <FormAlert
                        tone="info"
                        title="Verify your email first"
                        action={<TextLink href={`/verify-email?email=${encodeURIComponent(typedEmail)}`}>Send a new verification link</TextLink>}
                    >
                        We sent a link to {typedEmail}. Open it to activate your account.
                    </FormAlert>
                ) : state.code === "invalid_credentials" ? (
                    <FormAlert title={failures >= 2 ? "Still not matching" : "That email and password don't match"}>
                        {failures >= 2 ? (
                            <>
                                Reset your password to get back in quickly. <TextLink href={forgotHref}>Reset password</TextLink>
                            </>
                        ) : (
                            <>
                                Check the password, or <TextLink href={forgotHref}>reset it</TextLink>. Don't have an account with this email?{" "}
                                <TextLink href={`/sign-up${typedEmail ? `?email=${encodeURIComponent(typedEmail)}` : ""}`}>Create one</TextLink>
                            </>
                        )}
                    </FormAlert>
                ) : (
                    state.message && <FormAlert>{state.message}</FormAlert>
                )}
                <Field name="email" label="Email" type="email" autoComplete="email" placeholder="name@company.com" state={state} autoFocus={!typedEmail} />
                <div className="flex flex-col gap-2">
                    <PasswordField state={state} placeholder="Your password" />
                    <div className="flex justify-end">
                        <TextLink href={forgotHref}>Forgot password?</TextLink>
                    </div>
                </div>
                <Button type="submit" size="lg" isLoading={pending} showTextWhileLoading>
                    {pending ? "Logging in" : "Log in"}
                </Button>
                <p className="text-center text-sm text-tertiary">
                    New to Hourswise? <TextLink href="/sign-up">Create an account</TextLink>
                </p>
            </form>
        </>
    );
};

/* ------------------------------- Verify email ------------------------------- */

const RESEND_COOLDOWN = 60;

/** Counts down so people don't hammer the resend button (and hit email limits). */
function useCooldown(seconds: number) {
    const [left, setLeft] = useState(0);
    useEffect(() => {
        if (left <= 0) return;
        const t = setTimeout(() => setLeft((l) => l - 1), 1000);
        return () => clearTimeout(t);
    }, [left]);
    return { left, start: () => setLeft(seconds) };
}

export const VerifyEmailPanel = ({ email, status }: { email?: string; status?: string }) => {
    const [state, action, pending] = useFormAction(resendVerificationAction, { status: "idle", values: email ? { email } : undefined });
    const cooldown = useCooldown(RESEND_COOLDOWN);
    const expired = status === "link_invalid";
    const knownEmail = state.values?.email ?? email;

    useEffect(() => {
        if (state.status === "success") cooldown.start();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state]);

    return (
        <>
            <span className="mb-6 flex size-12 items-center justify-center rounded-xl bg-primary text-fg-brand-primary shadow-md ring-1 ring-secondary">
                <Mail01 className="size-6" />
            </span>
            <AuthHeading
                title={expired ? "This link has expired" : "Check your inbox"}
                description={
                    expired ? (
                        "Verification links work once and expire after a while. Enter your email and we'll send a fresh one."
                    ) : knownEmail ? (
                        <>
                            We sent a verification link to <span className="font-semibold text-secondary">{knownEmail}</span>. Open it to activate your account.
                        </>
                    ) : (
                        "We sent you a verification link. Open it to activate your account."
                    )
                }
            />
            <form action={action} className="flex flex-col gap-5" noValidate>
                {state.status === "success" && <FormAlert tone="success">{state.message}</FormAlert>}
                {state.status === "error" && state.message && <FormAlert>{state.message}</FormAlert>}

                {expired || !email ? (
                    <Field name="email" label="Email" type="email" autoComplete="email" placeholder="name@company.com" state={state} />
                ) : (
                    <input type="hidden" name="email" value={email} />
                )}

                <Button
                    type="submit"
                    size="lg"
                    color={expired ? "primary" : "secondary"}
                    isLoading={pending}
                    isDisabled={cooldown.left > 0}
                    showTextWhileLoading
                >
                    {pending ? "Sending" : cooldown.left > 0 ? `Resend in ${cooldown.left}s` : expired ? "Send a new link" : "Resend the email"}
                </Button>

                {!expired && (
                    <div className="rounded-xl bg-secondary p-4 text-sm text-tertiary">
                        <p className="font-semibold text-secondary">Can't find it?</p>
                        <p>Check your spam or promotions folder. The email comes from Supabase Auth while we're in testing.</p>
                    </div>
                )}

                <p className="text-center text-sm text-tertiary">
                    Wrong email? <TextLink href="/sign-up">Sign up again</TextLink> or <TextLink href="/log-in">log in</TextLink>
                </p>
            </form>
        </>
    );
};

/* ------------------------------ Forgot password ----------------------------- */

export const ForgotPasswordForm = ({ email, status }: { email?: string; status?: string }) => {
    const [state, action, pending] = useFormAction(forgotPasswordAction, { status: "idle", values: email ? { email } : undefined });

    if (state.status === "success") {
        return (
            <>
                <span className="mb-6 flex size-12 items-center justify-center rounded-xl bg-primary text-fg-brand-primary shadow-md ring-1 ring-secondary">
                    <Mail01 className="size-6" />
                </span>
                <AuthHeading
                    title="Check your inbox"
                    description={
                        <>
                            If an account exists for <span className="font-semibold text-secondary">{state.values?.email}</span>, we've sent a link to set a new
                            password. It works once and expires after an hour.
                        </>
                    }
                />
                <a href="/log-in" className="flex items-center justify-center gap-2 text-sm font-semibold text-tertiary transition hover:text-secondary">
                    <ArrowLeft className="size-4" /> Back to log in
                </a>
            </>
        );
    }

    return (
        <>
            <AuthHeading title="Forgot your password?" description="Enter the email you signed up with and we'll send you a link to set a new one." />
            <form action={action} className="flex flex-col gap-5" noValidate>
                {status === "link_invalid" && state.status === "idle" && (
                    <FormAlert tone="info" title="That reset link has expired">
                        Reset links work once and expire after an hour. Ask for a new one below.
                    </FormAlert>
                )}
                {status === "other_browser" && state.status === "idle" && (
                    <FormAlert tone="info" title="Open the link in the same browser">
                        For your security, reset links only work in the browser where you asked for them. Ask for a new one here.
                    </FormAlert>
                )}
                {state.message && <FormAlert>{state.message}</FormAlert>}
                <Field name="email" label="Email" type="email" autoComplete="email" placeholder="name@company.com" state={state} autoFocus />
                <Button type="submit" size="lg" isLoading={pending} showTextWhileLoading>
                    {pending ? "Sending link" : "Send reset link"}
                </Button>
                <a href="/log-in" className="flex items-center justify-center gap-2 text-sm font-semibold text-tertiary transition hover:text-secondary">
                    <ArrowLeft className="size-4" /> Back to log in
                </a>
            </form>
        </>
    );
};

/* ------------------------------ Reset password ------------------------------ */

export const ResetPasswordForm = ({ hasSession }: { hasSession: boolean }) => {
    const [state, action, pending] = useFormAction(resetPasswordAction);

    if (!hasSession || state.code === "link_invalid") {
        return (
            <>
                <AuthHeading
                    title="This reset link has expired"
                    description="Reset links work once and expire after an hour. Ask for a new one and use it in this browser."
                />
                <Button href="/forgot-password" size="lg" className="w-full">
                    Send a new link
                </Button>
            </>
        );
    }

    return (
        <>
            <AuthHeading title="Set a new password" description="Choose something you haven't used before." />
            <form action={action} className="flex flex-col gap-5" noValidate>
                {state.message && <FormAlert>{state.message}</FormAlert>}
                <PasswordField state={state} label="New password" autoComplete="new-password" rules={PASSWORD_RULES} />
                <PasswordField state={state} name="confirm" label="Confirm new password" autoComplete="new-password" />
                <Button type="submit" size="lg" isLoading={pending} showTextWhileLoading>
                    {pending ? "Saving" : "Save new password"}
                </Button>
            </form>
        </>
    );
};
