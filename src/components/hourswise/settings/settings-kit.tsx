"use client";

import { type ReactNode, createContext, useContext, useEffect, useState, useTransition } from "react";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { cx } from "@/utils/cx";

/**
 * Shared pieces for the Settings tabs (Spec A, M02): a section card, a save bar per tab,
 * and the unsaved changes guard (leaving a tab or the page with unsaved changes warns first).
 */

type DirtyRegistry = { setDirty: (tab: string, dirty: boolean) => void };
export const DirtyContext = createContext<DirtyRegistry>({ setDirty: () => undefined });

export type SaveOutcome = { ok: true; message?: string } | { ok: false; message: string; fieldErrors?: Record<string, string> };

/** Form state for one tab: the edited value, whether it differs from what was saved, and saving with errors kept. */
export function useTabForm<T>(tab: string, saved: T, save: (value: T) => Promise<SaveOutcome>) {
    const [value, setValue] = useState<T>(saved);
    const [base, setBase] = useState<T>(saved);
    const [pending, start] = useTransition();
    const [outcome, setOutcome] = useState<SaveOutcome | null>(null);
    const dirty = JSON.stringify(value) !== JSON.stringify(base);
    const { setDirty } = useContext(DirtyContext);

    useEffect(() => setDirty(tab, dirty), [tab, dirty, setDirty]);

    const submit = () =>
        start(async () => {
            const r = await save(value).catch(() => ({ ok: false as const, message: "We couldn't reach Hourswise. Nothing was lost. Try again." }));
            setOutcome(r);
            if (r.ok) setBase(value);
        });

    return {
        value,
        set: (next: T | ((v: T) => T)) => {
            setOutcome(null);
            setValue(next);
        },
        dirty,
        pending,
        outcome,
        errors: outcome && !outcome.ok ? (outcome.fieldErrors ?? {}) : {},
        submit,
        reset: () => {
            setValue(base);
            setOutcome(null);
        },
    };
}

export const Section = ({ title, description, children, className }: { title: string; description?: ReactNode; children: ReactNode; className?: string }) => (
    <section className={cx("flex hw-rise flex-col gap-5 rounded-xl border border-secondary p-5", className)}>
        <div className="flex flex-col gap-1">
            <h2 className="font-display text-md font-semibold text-primary">{title}</h2>
            {description && <p className="text-sm text-tertiary">{description}</p>}
        </div>
        {children}
    </section>
);

/** Each tab saves with its own button. */
export const SaveBar = ({
    dirty,
    pending,
    outcome,
    onSave,
    onReset,
    label = "Save",
}: {
    dirty: boolean;
    pending: boolean;
    outcome: SaveOutcome | null;
    onSave: () => void;
    onReset: () => void;
    label?: string;
}) => (
    <div className="flex flex-col gap-3">
        {outcome && !outcome.ok && <FormAlert>{outcome.message}</FormAlert>}
        {outcome?.ok && outcome.message && !dirty && <FormAlert tone="success">{outcome.message}</FormAlert>}
        <div className="flex items-center justify-end gap-3">
            {dirty && <span className="mr-auto text-sm text-tertiary">You have unsaved changes.</span>}
            {dirty && (
                <Button color="secondary" size="md" onClick={onReset} isDisabled={pending}>
                    Discard
                </Button>
            )}
            <Button size="md" onClick={onSave} isLoading={pending} showTextWhileLoading isDisabled={!dirty}>
                {pending ? "Saving" : outcome && !outcome.ok ? "Try again" : label}
            </Button>
        </div>
    </div>
);

export const FieldError = ({ message }: { message?: string }) => (message ? <p className="text-sm text-error-primary">{message}</p> : null);

export const DAYS = [
    { id: "mon", label: "Mon", long: "Monday" },
    { id: "tue", label: "Tue", long: "Tuesday" },
    { id: "wed", label: "Wed", long: "Wednesday" },
    { id: "thu", label: "Thu", long: "Thursday" },
    { id: "fri", label: "Fri", long: "Friday" },
    { id: "sat", label: "Sat", long: "Saturday" },
    { id: "sun", label: "Sun", long: "Sunday" },
] as const;

export const DayPicker = ({ value, onChange, label }: { value: string[]; onChange: (days: string[]) => void; label: string }) => (
    <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium text-secondary">{label}</legend>
        <div className="flex flex-wrap gap-2">
            {DAYS.map((d) => {
                const on = value.includes(d.id);
                return (
                    <button
                        key={d.id}
                        type="button"
                        aria-pressed={on}
                        aria-label={d.long}
                        onClick={() => {
                            const next = on ? value.filter((x) => x !== d.id) : [...value, d.id];
                            onChange(DAYS.map((x) => x.id as string).filter((x) => next.includes(x)));
                        }}
                        className={cx(
                            "h-10 w-14 rounded-lg text-sm font-semibold ring-1 outline-focus-ring transition ring-inset focus-visible:outline-2 active:scale-[0.98]",
                            on ? "bg-brand-solid text-white ring-brand-solid" : "bg-primary text-tertiary ring-primary hover:bg-primary_hover",
                        )}
                    >
                        {d.label}
                    </button>
                );
            })}
        </div>
        {value.length === 0 && <p className="text-sm text-error-primary">Pick at least one working day.</p>}
    </fieldset>
);

export const TIMES = Array.from({ length: 48 }, (_, i) => {
    const v = `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`;
    return { value: v, label: v };
});

export const timeOptions = (value: string) => (TIMES.some((t) => t.value === value) ? TIMES : [{ value, label: value }, ...TIMES]);

/** A labelled choice between a few options, as buttons (radio semantics). */
export const Choice = <T extends string>({
    label,
    value,
    options,
    onChange,
}: {
    label: string;
    value: T;
    options: { value: T; label: string; hint?: string }[];
    onChange: (v: T) => void;
}) => (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
        <span className="text-sm font-medium text-secondary">{label}</span>
        <div className="flex flex-col gap-2">
            {options.map((o) => (
                <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={value === o.value}
                    onClick={() => onChange(o.value)}
                    className={cx(
                        "flex items-start gap-3 rounded-lg p-3 text-left ring-1 outline-focus-ring transition ring-inset focus-visible:outline-2",
                        value === o.value ? "bg-brand-primary/40 ring-brand-300" : "ring-secondary hover:bg-primary_hover",
                    )}
                >
                    <span
                        className={cx(
                            "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full ring-1 ring-inset",
                            value === o.value ? "bg-brand-solid ring-brand-solid" : "ring-primary",
                        )}
                    >
                        {value === o.value && <span className="size-1.5 rounded-full bg-white" />}
                    </span>
                    <span className="flex flex-col gap-0.5">
                        <span className="text-sm font-medium text-primary">{o.label}</span>
                        {o.hint && <span className="text-sm text-tertiary">{o.hint}</span>}
                    </span>
                </button>
            ))}
        </div>
    </div>
);
