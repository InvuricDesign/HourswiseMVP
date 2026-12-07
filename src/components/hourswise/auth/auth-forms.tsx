"use client";

import { type ReactNode, useEffect, useState } from "react";
import { ArrowLeft, Mail01 } from "@untitledui/icons";
import { forgotPasswordAction, logInAction, resendVerificationAction, resetPasswordAction, signUpAction } from "@/app/(auth)/actions";
import { Button } from "@/components/base/buttons/button";
import { AuthHeading } from "@/components/hourswise/auth/auth-layout";
import { Field, FormAlert, PasswordField, TextLink, useFormAction } from "@/components/hourswise/forms";
import { FIELD_CHECKS, PASSWORD_RULES } from "@/lib/validation/auth";

/**
 * Sign up, Check your email, Sign in, Forgot password and Reset password (Spec A, M01.01 to M01.05).
 * Every failure has a visible, recoverable state, and nothing typed is lost.
 */

const q = (params: Record<string, string | undefined>) => {
    const s = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v && s.set(k, v));
    const out = s.toString();
    return out ? `?${out}` : "";
};

/* ------------------------------ Microsoft, Google ----------------------------- */

const PROVIDERS = {
    microsoft: { enabled: process.env.NEXT_PUBLIC_ENABLE_MICROSOFT_SIGN_IN === "true", label: "Continue with Microsoft" },
    google: { enabled: process.env.NEXT_PUBLIC_ENABLE_GOOGLE_SIGN_IN === "true", label: "Continue with Google" },
} as const;

const anyProvider = PROVIDERS.microsoft.enabled || PROVIDERS.google.enabled;

const ProviderIcon = ({ provider }: { provider: keyof typeof PROVIDERS }) =>
    provider === "microsoft" ? (
        <svg viewBox="0 0 21 21" className="size-5" aria-hidden>
            <path fill="#f25022" d="M1 1h9v9H1z" />
            <path fill="#00a4ef" d="M1 11h9v9H1z" />
            <path fill="#7fba00" d="M11 1h9v9h-9z" />
            <path fill="#ffb900" d="M11 11h9v9h-9z" />
        </svg>
    ) : (
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
            <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7Z" />
            <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z" />
            <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
            <path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z" />
        </svg>
    );

/** Continue with Microsoft and Google, shown only once each app registration exists. */
const ProviderButtons = ({ from, next }: { from: string; next?: string }) =>
    anyProvider ? (
        <>
            <div className="flex flex-col gap-3">
                {(Object.keys(PROVIDERS) as (keyof typeof PROVIDERS)[])
                    .filter((p) => PROVIDERS[p].enabled)
                    .map((p) => (
                        <a
                            key={p}
                            href={`/auth/oauth/${p}${q({ from, next })}`}
                            className="flex h-11 items-center justify-center gap-3 rounded-lg bg-primary text-md font-semibold text-secondary shadow-xs ring-1 ring-primary transition ring-inset hover:bg-primary_hover active:bg-secondary"
                        >
                            <ProviderIcon provider={p} />
                            {PROVIDERS[p].label}
                        </a>
                    ))}
            </div>
            <div className="flex items-center gap-3 text-sm text-quaternary">
                <span className="h-px flex-1 bg-border-secondary" /> or <span className="h-px flex-1 bg-border-secondary" />
            </div>
        </>
    ) : null;

const providerName = (p?: string) => (p === "google" ? "Google" : "Microsoft");

/** Messages for coming back from Microsoft or Google (M01.05 edge cases). */
const OAuthStatus = ({ status, provider }: { status?: string; provider?: string }) => {
    if (status === "oauth_cancelled") return <FormAlert tone="info">{providerName(provider)} sign in was cancelled.</FormAlert>;
    if (status === "oauth_failed") return <FormAlert>We couldn't sign you in with {providerName(provider)}. Use your email instead.</FormAlert>;
    if (status === "oauth_unavailable") return <FormAlert tone="info">{providerName(provider)} sign in isn't available yet. Use your email instead.</FormAlert>;
    return null;
};

/** M01.01: continuing means accepting the terms and privacy policy. */
const TermsLine = () => {
    const terms = process.env.NEXT_PUBLIC_TERMS_URL;
    const privacy = process.env.NEXT_PUBLIC_PRIVACY_URL;
    const link = (href: string | undefined, label: string) =>
        href ? (
            <a href={href} target="_blank" rel="noreferrer" className="font-medium text-tertiary underline underline-offset-2 hover:text-secondary">
                {label}
            </a>
        ) : (
            label
        );
    return (
        <p className="text-center text-xs text-quaternary">
            By continuing you accept the {link(terms, "terms")} and {link(privacy, "privacy policy")}.
        </p>
    );
};

const IconTile = ({ children }: { children: ReactNode }) => (
    <span className="mb-6 flex size-12 items-center justify-center rounded-xl bg-primary text-fg-brand-primary shadow-md ring-1 ring-secondary">
        {children}
    </span>
);

/* ---------------------------------- Sign up --------------------------------- */

export const SignUpForm = ({ email, name, status, provider }: { email?: string; name?: string; status?: string; provider?: string }) => {
    const [state, action, pending] = useFormAction(signUpAction, {
        status: "idle",
        values: email || name ? { email: email ?? "", fullName: name ?? "" } : undefined,
    });

    return (
        <>
            <AuthHeading title="Create your account" description="Set up Hourswise for your team in a couple of minutes." />
            <form action={action} className="flex flex-col gap-5" noValidate>
                <ProviderButtons from="/sign-up" />
                <OAuthStatus status={status} provider={provider} />
                {state.message && <FormAlert>{state.message}</FormAlert>}
                <Field name="fullName" label="Full name" autoComplete="name" placeholder="Your name" state={state} autoFocus validate={FIELD_CHECKS.fullName} />
                <Field
                    name="email"
                    label="Work email"
                    type="email"
                    autoComplete="email"
                    placeholder="name@company.com"
                    state={state}
                    validate={FIELD_CHECKS.email}
                />
                <PasswordField
                    state={state}
                    autoComplete="new-password"
                    rules={PASSWORD_RULES}
                    placeholder="Create a password"
                    validate={FIELD_CHECKS.newPassword}
                />
                <Button type="submit" size="lg" isLoading={pending} showTextWhileLoading className="mt-1">
                    {pending ? "Creating account" : state.code === "signup_failed" || state.code === "network" ? "Try again" : "Create account"}
                </Button>
                <TermsLine />
                <p className="text-center text-sm text-tertiary">
                    Already have an account? <TextLink href="/log-in">Sign in</TextLink>
                </p>
            </form>
        </>
    );
};

/* ---------------------------------- Sign in --------------------------------- */

const minutes = (seconds: number) => Math.max(1, Math.ceil(seconds / 60));

export const LogInForm = ({ next, status, email, provider }: { next?: string; status?: string; email?: string; provider?: string }) => {
    const [state, action, pending] = useFormAction(logInAction, { status: "idle", values: email ? { email } : undefined });
    const typedEmail = state.values?.email ?? email ?? "";
    const withEmail = typedEmail ? q({ email: typedEmail }) : "";

    return (
        <>
            <AuthHeading title="Welcome back" description="Sign in to pick up where you left off." />
            <form action={action} className="flex flex-col gap-5" noValidate>
                <input type="hidden" name="next" value={next ?? ""} />
                <ProviderButtons from="/log-in" next={next} />
                {state.status === "idle" && status === "verified" && (
                    <FormAlert tone="success" title="Your email is verified">
                        Sign in to continue.
                    </FormAlert>
                )}
                {state.status === "idle" && status === "already_verified" && (
                    <FormAlert tone="success" title="Your email is already verified">
                        Sign in to continue.
                    </FormAlert>
                )}
                {state.status === "idle" && status === "expired" && <FormAlert tone="info">You were signed out after 14 days away. Sign in again.</FormAlert>}
                {state.status === "idle" && status === "invite_account" && (
                    <FormAlert tone="info">You already have an account with this email. Sign in to accept the invite.</FormAlert>
                )}
                {state.status === "idle" && <OAuthStatus status={status} provider={provider} />}

                {state.code === "invalid_credentials" ? (
                    <FormAlert title="We couldn't sign you in">
                        <p>
                            Either the password is incorrect, or there's no Hourswise account for{" "}
                            <span className="font-semibold text-primary">{typedEmail}</span> yet.
                        </p>
                        <ul className="mt-2 flex flex-col gap-1.5">
                            <li>
                                <TextLink href={`/forgot-password${withEmail}`}>Reset password</TextLink>
                            </li>
                            {PROVIDERS.microsoft.enabled && (
                                <li>
                                    <TextLink href={`/auth/oauth/microsoft${q({ from: "/log-in", next })}`}>Continue with Microsoft</TextLink>
                                </li>
                            )}
                            <li>
                                New to Hourswise? <TextLink href={`/sign-up${withEmail}`}>Create an account</TextLink>
                            </li>
                        </ul>
                    </FormAlert>
                ) : state.code === "paused" ? (
                    <FormAlert title="Sign in is paused">
                        After 5 tries, sign in pauses for 15 minutes. Try again in {minutes(Number(state.values?.retryAfter) || 900)} minutes, or{" "}
                        <TextLink href={`/forgot-password${withEmail}`}>reset your password</TextLink>.
                    </FormAlert>
                ) : (
                    state.message && <FormAlert>{state.message}</FormAlert>
                )}

                <Field
                    name="email"
                    label="Email"
                    type="email"
                    autoComplete="email"
                    placeholder="name@company.com"
                    state={state}
                    autoFocus={!typedEmail}
                    validate={FIELD_CHECKS.email}
                />
                <div className="flex flex-col gap-2">
                    <PasswordField state={state} placeholder="Your password" />
                    <div className="flex justify-end">
                        <TextLink href={`/forgot-password${withEmail}`}>Forgot password?</TextLink>
                    </div>
                </div>
                <Button type="submit" size="lg" isLoading={pending} showTextWhileLoading>
                    {pending ? "Signing in" : "Sign in"}
                </Button>
                <p className="text-center text-sm text-tertiary">
                    New to Hourswise? <TextLink href={`/sign-up${withEmail}`}>Create an account</TextLink>
                </p>
            </form>
        </>
    );
};

/* ---------------------------- Check your email ------------------------------ */

const RESEND_COOLDOWN = 60;

/** Counts down so people can see when Resend works again (M01.02: 60 seconds). */
function useCooldown(seconds: number, startRunning: boolean) {
    const [left, setLeft] = useState(startRunning ? seconds : 0);
    useEffect(() => {
        if (left <= 0) return;
        const t = setTimeout(() => setLeft((l) => l - 1), 1000);
        return () => clearTimeout(t);
    }, [left]);
    return { left, start: () => setLeft(seconds) };
}

export const VerifyEmailPanel = ({ email, name, status, sender }: { email?: string; name?: string; status?: string; sender: string }) => {
    const [state, action, pending] = useFormAction(resendVerificationAction, { status: "idle", values: email ? { email } : undefined });
    const expired = status === "link_invalid";
    // Just signed up: the first email has only now been sent, so Resend starts on its countdown.
    const cooldown = useCooldown(RESEND_COOLDOWN, Boolean(email) && !expired && status !== "unverified");
    const knownEmail = state.values?.email ?? email;

    useEffect(() => {
        if (state.status === "success") cooldown.start();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state]);

    return (
        <>
            <IconTile>
                <Mail01 className="size-6" />
            </IconTile>
            <AuthHeading
                title={expired ? "This link has expired or was already used" : status === "unverified" ? "Verify your email to sign in" : "Check your email"}
                description={
                    expired ? (
                        "Links work once and for 24 hours. Send a new one, or sign in if you've already verified."
                    ) : knownEmail ? (
                        <>
                            We sent a link to <span className="font-semibold text-secondary">{knownEmail}</span>. Open it to verify your email and continue.
                        </>
                    ) : (
                        "We sent you a link. Open it to verify your email and continue."
                    )
                }
            />
            <form action={action} className="flex flex-col gap-5" noValidate>
                {state.status === "success" && <FormAlert tone="success">{state.message}</FormAlert>}
                {state.status === "error" && state.message && <FormAlert>{state.message}</FormAlert>}

                {expired || !email ? (
                    <Field
                        name="email"
                        label="Email"
                        type="email"
                        autoComplete="email"
                        placeholder="name@company.com"
                        state={state}
                        validate={FIELD_CHECKS.email}
                    />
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
                    {pending ? "Sending" : cooldown.left > 0 ? `Resend in ${cooldown.left}s` : expired ? "Send a new link" : "Resend"}
                </Button>

                {expired ? (
                    <Button href="/log-in" size="lg" color="secondary">
                        Sign in
                    </Button>
                ) : (
                    <div className="rounded-xl bg-secondary p-4 text-sm text-tertiary">
                        <p className="font-semibold text-secondary">Can't find it?</p>
                        <p>
                            Check your spam or promotions folder for an email from <span className="font-medium text-secondary">{sender}</span>.
                        </p>
                    </div>
                )}

                {!expired && (
                    <p className="text-center text-sm text-tertiary">
                        Wrong email? <TextLink href={`/sign-up${q({ email: knownEmail, name })}`}>Change it</TextLink>
                    </p>
                )}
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
                <IconTile>
                    <Mail01 className="size-6" />
                </IconTile>
                <AuthHeading
                    title="Check your email"
                    description="If there's an account for this email, we've sent a reset link. It works once and for 24 hours."
                />
                <a href="/log-in" className="flex items-center justify-center gap-2 text-sm font-semibold text-tertiary transition hover:text-secondary">
                    <ArrowLeft className="size-4" /> Back to sign in
                </a>
            </>
        );
    }

    return (
        <>
            <AuthHeading title="Forgot your password?" description="Enter your email and we'll send you a link to set a new one." />
            <form action={action} className="flex flex-col gap-5" noValidate>
                {status === "link_invalid" && state.status === "idle" && (
                    <FormAlert tone="info" title="This link has expired">
                        Reset links work once and for 24 hours. Send a new one below.
                    </FormAlert>
                )}
                {status === "other_browser" && state.status === "idle" && (
                    <FormAlert tone="info" title="Open the link in the same browser">
                        For your security, reset links only work in the browser where you asked for them. Send a new one from here.
                    </FormAlert>
                )}
                {state.message && <FormAlert>{state.message}</FormAlert>}
                <Field
                    name="email"
                    label="Email"
                    type="email"
                    autoComplete="email"
                    placeholder="name@company.com"
                    state={state}
                    autoFocus
                    validate={FIELD_CHECKS.email}
                />
                <Button type="submit" size="lg" isLoading={pending} showTextWhileLoading>
                    {pending ? "Sending link" : status === "link_invalid" ? "Send a new link" : "Send reset link"}
                </Button>
                <a href="/log-in" className="flex items-center justify-center gap-2 text-sm font-semibold text-tertiary transition hover:text-secondary">
                    <ArrowLeft className="size-4" /> Back to sign in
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
                <AuthHeading title="This link has expired" description="Reset links work once and for 24 hours. Send a new one and open it in this browser." />
                <Button href="/forgot-password?status=link_invalid" size="lg" className="w-full">
                    Send a new link
                </Button>
            </>
        );
    }

    return (
        <>
            <AuthHeading title="Set a new password" description="You'll be signed out on your other devices." />
            <form action={action} className="flex flex-col gap-5" noValidate>
                {state.message && <FormAlert>{state.message}</FormAlert>}
                <PasswordField state={state} label="New password" autoComplete="new-password" rules={PASSWORD_RULES} validate={FIELD_CHECKS.newPassword} />
                <PasswordField state={state} name="confirm" label="Confirm password" autoComplete="new-password" />
                <Button type="submit" size="lg" isLoading={pending} showTextWhileLoading>
                    {pending ? "Saving" : "Save and sign in"}
                </Button>
            </form>
        </>
    );
};
