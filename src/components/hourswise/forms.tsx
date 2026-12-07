"use client";

import { type ReactNode, useActionState, useState } from "react";
import { AlertCircle, CheckCircle, InfoCircle } from "@untitledui/icons";
import { unstable_rethrow } from "next/navigation";
import { Input } from "@/components/base/input/input";
import { type FormState, IDLE } from "@/lib/form-state";
import { cx } from "@/utils/cx";

export type { FormState };
export { IDLE };

/**
 * Form building blocks shared by every Hourswise form.
 * They implement the SOW rule "no dead ends": inline errors, a clear banner,
 * and the user's input is kept when something fails.
 */

const NETWORK_MESSAGE = "We couldn't reach Hourswise. Check your connection and try again. Your details are still here.";

/**
 * useActionState plus network safety: if the request never reaches the server,
 * return an error state (keeping typed values) instead of crashing the page.
 */
export function useFormAction(action: (prev: FormState, form: FormData) => Promise<FormState>, initial: FormState = IDLE) {
    return useActionState(async (prev: FormState, form: FormData): Promise<FormState> => {
        try {
            return await action(prev, form);
        } catch (error) {
            unstable_rethrow(error); // let Next.js handle redirects
            const values: Record<string, string> = {};
            form.forEach((v, k) => {
                if (typeof v === "string" && !/password|confirm/i.test(k)) values[k] = v;
            });
            return { status: "error", code: "network", message: NETWORK_MESSAGE, values };
        }
    }, initial);
}

/** Banner for form level messages. */
export const FormAlert = ({
    tone = "error",
    title,
    children,
    action,
}: {
    tone?: "error" | "success" | "info";
    title?: string;
    children?: ReactNode;
    action?: ReactNode;
}) => {
    const Icon = tone === "error" ? AlertCircle : tone === "success" ? CheckCircle : InfoCircle;
    return (
        <div
            role={tone === "error" ? "alert" : "status"}
            className={cx(
                "flex hw-rise gap-3 rounded-xl p-3.5 ring-1 ring-inset",
                tone === "error" && "bg-error-primary ring-error_subtle",
                tone === "success" && "bg-success-primary ring-secondary",
                tone === "info" && "bg-secondary ring-secondary",
            )}
        >
            <Icon
                className={cx(
                    "mt-0.5 size-5 shrink-0",
                    tone === "error" ? "text-fg-error-primary" : tone === "success" ? "text-fg-success-primary" : "text-fg-quaternary",
                )}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
                {title && <p className="font-semibold text-primary">{title}</p>}
                {children && <div className="text-secondary">{children}</div>}
                {action && <div className="mt-1">{action}</div>}
            </div>
        </div>
    );
};

/** Text field wired for server actions: name, default value, and server error. */
export const Field = ({
    name,
    label,
    type = "text",
    autoComplete,
    placeholder,
    state,
    hint,
    isRequired = true,
    defaultValue,
    autoFocus,
    validate,
    isReadOnly,
}: {
    name: string;
    label: string;
    type?: string;
    autoComplete?: string;
    placeholder?: string;
    state: FormState;
    hint?: ReactNode;
    isRequired?: boolean;
    defaultValue?: string;
    autoFocus?: boolean;
    /** Checks the value when the person leaves the field; returns the message to show, or null. */
    validate?: (value: string) => string | null;
    isReadOnly?: boolean;
}) => {
    const [local, setLocal] = useState<{ error: string | null; forState: FormState | null }>({ error: null, forState: null });
    // A new server answer replaces any message from leaving the field.
    const localError = local.forState === state ? local.error : null;
    const error = localError ?? state.fieldErrors?.[name];
    return (
        <Input
            // Remount when the server echoes values so the field shows them.
            key={`${name}:${state.values?.[name] ?? defaultValue ?? ""}`}
            name={name}
            label={label}
            type={type}
            size="md"
            autoComplete={autoComplete}
            placeholder={placeholder}
            defaultValue={state.values?.[name] ?? defaultValue}
            isRequired={isRequired}
            hideRequiredIndicator
            isInvalid={Boolean(error)}
            hint={error ?? hint}
            validationBehavior="aria"
            autoFocus={autoFocus}
            isReadOnly={isReadOnly}
            onBlur={validate ? (e) => setLocal({ error: validate((e.target as HTMLInputElement).value), forState: state }) : undefined}
            onChange={validate && localError ? () => setLocal({ error: null, forState: state }) : undefined}
        />
    );
};

/** Password field with show/hide and, optionally, live rule checks. */
export const PasswordField = ({
    name = "password",
    label = "Password",
    state,
    autoComplete = "current-password",
    rules,
    placeholder,
    validate,
}: {
    name?: string;
    label?: string;
    state: FormState;
    autoComplete?: string;
    rules?: readonly { id: string; label: string; test: (p: string) => boolean }[];
    placeholder?: string;
    /** Checks the password when the person leaves the field. */
    validate?: (value: string) => string | null;
}) => {
    const [value, setValue] = useState("");
    const [blurred, setBlurred] = useState<{ error: string | null; forState: FormState | null }>({ error: null, forState: null });
    const localError = blurred.forState === state ? blurred.error : null;
    const error = localError ?? state.fieldErrors?.[name];

    return (
        <div className="flex flex-col gap-2.5">
            <div className="relative">
                <Input
                    name={name}
                    label={label}
                    type="password"
                    size="md"
                    autoComplete={autoComplete}
                    placeholder={placeholder}
                    isRequired
                    hideRequiredIndicator
                    value={value}
                    onChange={(v) => {
                        setValue(v);
                        if (localError && validate && !validate(v)) setBlurred({ error: null, forState: state });
                    }}
                    onBlur={validate ? () => setBlurred({ error: value ? validate(value) : null, forState: state }) : undefined}
                    isInvalid={Boolean(error)}
                    hint={error}
                    validationBehavior="aria"
                />
            </div>
            {rules && (
                <ul className="flex flex-col gap-1.5" aria-label="Password requirements">
                    {rules.map((rule) => {
                        const met = rule.test(value);
                        return (
                            <li key={rule.id} className={cx("flex items-center gap-2 text-sm transition", met ? "text-success-primary" : "text-tertiary")}>
                                <CheckCircle className={cx("size-4", met ? "text-fg-success-primary" : "text-fg-quaternary")} />
                                {rule.label}
                                <span className="sr-only">{met ? "(done)" : "(not yet)"}</span>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
};

/** Small text link used in auth forms. */
export const TextLink = ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href} className="font-semibold text-brand-secondary outline-focus-ring transition hover:text-brand-secondary_hover focus-visible:outline-2">
        {children}
    </a>
);
