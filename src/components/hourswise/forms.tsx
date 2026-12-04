"use client";

import { type ReactNode, useActionState, useState } from "react";
import { AlertCircle, CheckCircle, Eye, EyeOff, InfoCircle } from "@untitledui/icons";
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
}) => {
    const error = state.fieldErrors?.[name];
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
}: {
    name?: string;
    label?: string;
    state: FormState;
    autoComplete?: string;
    rules?: readonly { id: string; label: string; test: (p: string) => boolean }[];
    placeholder?: string;
}) => {
    const [visible, setVisible] = useState(false);
    const [value, setValue] = useState("");
    const error = state.fieldErrors?.[name];

    return (
        <div className="flex flex-col gap-2.5">
            <div className="relative">
                <Input
                    name={name}
                    label={label}
                    type={visible ? "text" : "password"}
                    size="md"
                    autoComplete={autoComplete}
                    placeholder={placeholder}
                    isRequired
                    hideRequiredIndicator
                    value={value}
                    onChange={setValue}
                    isInvalid={Boolean(error)}
                    hint={error}
                    validationBehavior="aria"
                    inputClassName="pr-10"
                />
                <button
                    type="button"
                    onClick={() => setVisible((v) => !v)}
                    aria-label={visible ? "Hide password" : "Show password"}
                    className="absolute top-[34px] right-2.5 rounded p-1 text-fg-quaternary outline-focus-ring transition hover:text-fg-tertiary focus-visible:outline-2"
                >
                    {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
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
