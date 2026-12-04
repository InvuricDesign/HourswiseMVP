"use client";

import { startTransition, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Building07, Stars02 } from "@untitledui/icons";
import { checkCompanyAction, createWorkspaceAction } from "@/app/(onboarding)/welcome/actions";
import { Button } from "@/components/base/buttons/button";
import { NativeSelect } from "@/components/base/select/select-native";
import { Field, FormAlert, useFormAction } from "@/components/hourswise/forms";
import { HourswiseLogo } from "@/components/hourswise/logo";
import { cx } from "@/utils/cx";

/**
 * W01 TF02: company workspace setup, in two short steps.
 * 1. Company details (with a duplicate workspace check).
 * 2. Working rhythm: AI suggests, the PM reviews, accepts or changes.
 */

type Settings = { workingDays: string[]; checkInTime: string; reportDay: string };
type Suggestion = { settings: Settings; source: "ai" | "standard"; reason: string; aiMessage?: string };

const DAYS = [
    { id: "mon", label: "Mon", long: "Monday" },
    { id: "tue", label: "Tue", long: "Tuesday" },
    { id: "wed", label: "Wed", long: "Wednesday" },
    { id: "thu", label: "Thu", long: "Thursday" },
    { id: "fri", label: "Fri", long: "Friday" },
    { id: "sat", label: "Sat", long: "Saturday" },
    { id: "sun", label: "Sun", long: "Sunday" },
];

const TIMES = Array.from({ length: 28 }, (_, i) => {
    const minutes = 7 * 60 + i * 30; // 07:00 to 20:30
    const h = String(Math.floor(minutes / 60)).padStart(2, "0");
    const m = String(minutes % 60).padStart(2, "0");
    const label = new Date(2000, 0, 1, Number(h), Number(m)).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    return { value: `${h}:${m}`, label };
});

const StepIndicator = ({ step }: { step: 1 | 2 }) => (
    <ol className="flex items-center gap-3 text-sm" aria-label="Setup steps">
        {["Your company", "How you work"].map((label, i) => {
            const n = (i + 1) as 1 | 2;
            const state = n < step ? "done" : n === step ? "current" : "next";
            return (
                <li key={label} className="flex items-center gap-3">
                    {i > 0 && <span className={cx("h-px w-8", step > 1 ? "bg-brand-solid" : "bg-border-secondary")} />}
                    <span
                        className={cx("flex items-center gap-2 font-medium", state === "next" ? "text-quaternary" : "text-secondary")}
                        aria-current={state === "current" ? "step" : undefined}
                    >
                        <span
                            className={cx(
                                "flex size-6 items-center justify-center rounded-full text-xs font-semibold",
                                state === "done" && "bg-brand-solid text-white",
                                state === "current" && "bg-brand-primary text-brand-secondary ring-1 ring-brand-200",
                                state === "next" && "bg-secondary text-quaternary",
                            )}
                        >
                            {n}
                        </span>
                        {label}
                    </span>
                </li>
            );
        })}
    </ol>
);

export const WelcomeFlow = ({
    firstName,
    email,
    sizeBands,
    industries,
}: {
    firstName: string | null;
    email: string;
    sizeBands: string[];
    industries: string[];
}) => {
    const [step, setStep] = useState<1 | 2>(1);
    const [checkState, checkAction, checking] = useFormAction(checkCompanyAction);
    const [createState, createAction, creating] = useFormAction(createWorkspaceAction);
    const [details, setDetails] = useState<Record<string, string>>({ name: "", website: "", sizeBand: "", industry: "", timezone: "" });
    const [settings, setSettings] = useState<Settings | null>(null);
    const [suggestion, setSuggestion] = useState<Suggestion | null>(null);

    const detectedZone = useMemo(() => (typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC"), []);
    const zones = useMemo(() => (typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [detectedZone]), [detectedZone]);

    // Step 1 succeeded: keep the details, take the suggestion, move on.
    useEffect(() => {
        if (checkState.status !== "success" || !checkState.values) return;
        const { suggestion: raw, ...rest } = checkState.values;
        setDetails(rest);
        try {
            const s = JSON.parse(raw ?? "") as Suggestion;
            setSuggestion(s);
            setSettings(s.settings);
        } catch {
            setSettings({ workingDays: ["mon", "tue", "wed", "thu", "fri"], checkInTime: "10:00", reportDay: "fri" });
        }
        setStep(2);
    }, [checkState]);

    const values = checkState.values ?? details;
    const duplicate = checkState.code === "possible_duplicate";

    const submitDetails = (confirmDuplicate: boolean) => (form: FormData) => {
        if (confirmDuplicate) form.set("confirmDuplicate", "1");
        startTransition(() => checkAction(form));
    };

    const confirmDuplicate = () => {
        const form = new FormData();
        Object.entries(values).forEach(([k, v]) => k !== "suggestion" && form.set(k, v));
        form.set("confirmDuplicate", "1");
        startTransition(() => checkAction(form));
    };

    const create = () => {
        if (!settings) return;
        const form = new FormData();
        Object.entries(details).forEach(([k, v]) => form.set(k, v));
        form.set("settings", JSON.stringify(settings));
        startTransition(() => createAction(form));
    };

    const toggleDay = (id: string) =>
        setSettings((s) => (s ? { ...s, workingDays: s.workingDays.includes(id) ? s.workingDays.filter((d) => d !== id) : [...s.workingDays, id] } : s));

    return (
        <div className="flex min-h-dvh flex-col bg-secondary">
            <header className="flex items-center justify-between px-6 py-5 lg:px-10">
                <HourswiseLogo className="h-6" />
                <span className="hidden text-sm text-tertiary sm:block">Signed in as {email}</span>
            </header>

            <main className="flex flex-1 items-start justify-center px-4 pt-4 pb-16 sm:pt-10">
                <div className="w-full max-w-xl hw-rise rounded-2xl border border-secondary bg-primary p-6 shadow-sm sm:p-10">
                    <StepIndicator step={step} />

                    {step === 1 ? (
                        <>
                            <div className="mt-8 mb-8 flex flex-col gap-2">
                                <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">
                                    {firstName ? `Welcome, ${firstName}.` : "Welcome."} Let's set up your workspace.
                                </h1>
                                <p className="text-md text-tertiary">Your workspace is where your team's projects live. You'll be its admin.</p>
                            </div>

                            <form action={submitDetails(false)} className="flex flex-col gap-5" noValidate>
                                {duplicate && (
                                    <FormAlert
                                        tone="info"
                                        title="This company may already have a workspace"
                                        action={
                                            <div className="flex flex-wrap gap-3">
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    color="secondary"
                                                    onClick={confirmDuplicate}
                                                    isLoading={checking}
                                                    showTextWhileLoading
                                                >
                                                    Create a separate workspace
                                                </Button>
                                            </div>
                                        }
                                    >
                                        We found <span className="font-semibold">{checkState.message}</span>. If you work with that team, ask its admin to
                                        invite you instead. Otherwise you can create your own.
                                    </FormAlert>
                                )}
                                {checkState.status === "error" && !duplicate && checkState.message && <FormAlert>{checkState.message}</FormAlert>}

                                <Field
                                    name="name"
                                    label="Company name"
                                    placeholder="e.g. Invuric Technologies"
                                    autoComplete="organization"
                                    state={{ ...checkState, values }}
                                    autoFocus
                                />
                                <Field
                                    name="website"
                                    label="Website"
                                    placeholder="acme.com"
                                    autoComplete="url"
                                    isRequired={false}
                                    hint="Optional"
                                    state={{ ...checkState, values }}
                                />

                                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                                    <div className="flex flex-col gap-1.5">
                                        <NativeSelect
                                            label="Team size"
                                            name="sizeBand"
                                            defaultValue={values.sizeBand ?? ""}
                                            options={[{ label: "Choose", value: "", disabled: true }, ...sizeBands.map((s) => ({ label: s, value: s }))]}
                                            aria-invalid={!!checkState.fieldErrors?.sizeBand}
                                        />
                                        {checkState.fieldErrors?.sizeBand && <p className="text-sm text-error-primary">{checkState.fieldErrors.sizeBand}</p>}
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                        <NativeSelect
                                            label="Industry"
                                            name="industry"
                                            defaultValue={values.industry ?? ""}
                                            options={[{ label: "Choose", value: "", disabled: true }, ...industries.map((s) => ({ label: s, value: s }))]}
                                            aria-invalid={!!checkState.fieldErrors?.industry}
                                        />
                                        {checkState.fieldErrors?.industry && <p className="text-sm text-error-primary">{checkState.fieldErrors.industry}</p>}
                                    </div>
                                </div>

                                <NativeSelect
                                    label="Time zone"
                                    name="timezone"
                                    defaultValue={values.timezone || detectedZone}
                                    options={zones.map((z) => ({ label: z.replace(/_/g, " "), value: z }))}
                                    hint="We detected this from your browser."
                                />

                                <Button type="submit" size="lg" isLoading={checking && !duplicate} showTextWhileLoading className="mt-2">
                                    {checking ? "Checking" : "Continue"}
                                </Button>
                            </form>
                        </>
                    ) : (
                        settings && (
                            <>
                                <div className="mt-8 mb-6 flex flex-col gap-2">
                                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">
                                        How does your team work?
                                    </h1>
                                    <p className="text-md text-tertiary">
                                        Hourswise uses this to time daily check-ins and weekly reports. You can change it any time.
                                    </p>
                                </div>

                                {suggestion?.source === "ai" ? (
                                    <div className="mb-6 flex gap-3 rounded-xl bg-brand-primary/40 p-4 ring-1 ring-brand-200 ring-inset">
                                        <Stars02 className="mt-0.5 size-5 shrink-0 text-fg-brand-primary" />
                                        <div className="text-sm">
                                            <p className="font-semibold text-brand-secondary">Suggested for {details.name}</p>
                                            <p className="text-secondary">{suggestion.reason}</p>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="mb-6 flex gap-3 rounded-xl bg-secondary p-4 ring-1 ring-secondary ring-inset">
                                        <Building07 className="mt-0.5 size-5 shrink-0 text-fg-quaternary" />
                                        <div className="text-sm">
                                            <p className="font-semibold text-secondary">Standard settings</p>
                                            <p className="text-tertiary">
                                                {suggestion?.aiMessage ? "AI suggestions aren't available right now, so we've filled in common settings. " : ""}
                                                Change anything that doesn't fit.
                                            </p>
                                        </div>
                                    </div>
                                )}

                                <div className="flex flex-col gap-6">
                                    {createState.status === "error" && createState.message && <FormAlert>{createState.message}</FormAlert>}

                                    <fieldset className="flex flex-col gap-2">
                                        <legend className="mb-2 text-sm font-medium text-secondary">Working days</legend>
                                        <div className="flex flex-wrap gap-2">
                                            {DAYS.map((d) => {
                                                const on = settings.workingDays.includes(d.id);
                                                return (
                                                    <button
                                                        key={d.id}
                                                        type="button"
                                                        aria-pressed={on}
                                                        aria-label={d.long}
                                                        onClick={() => toggleDay(d.id)}
                                                        className={cx(
                                                            "h-10 w-14 rounded-lg text-sm font-semibold ring-1 outline-focus-ring transition ring-inset focus-visible:outline-2",
                                                            on
                                                                ? "bg-brand-solid text-white ring-brand-solid"
                                                                : "bg-primary text-tertiary ring-primary hover:bg-primary_hover",
                                                        )}
                                                    >
                                                        {d.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        {(settings.workingDays.length === 0 || createState.fieldErrors?.workingDays) && (
                                            <p className="text-sm text-error-primary">
                                                {createState.fieldErrors?.workingDays ?? "Pick at least one working day."}
                                            </p>
                                        )}
                                    </fieldset>

                                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                                        <NativeSelect
                                            label="Daily check-in goes out at"
                                            value={settings.checkInTime}
                                            onChange={(e) => setSettings({ ...settings, checkInTime: e.target.value })}
                                            options={
                                                TIMES.some((t) => t.value === settings.checkInTime)
                                                    ? TIMES
                                                    : [{ value: settings.checkInTime, label: settings.checkInTime }, ...TIMES]
                                            }
                                            hint={`In ${details.timezone.replace(/_/g, " ")}`}
                                        />
                                        <NativeSelect
                                            label="Weekly report day"
                                            value={settings.reportDay}
                                            onChange={(e) => setSettings({ ...settings, reportDay: e.target.value })}
                                            options={DAYS.map((d) => ({ value: d.id, label: d.long }))}
                                        />
                                    </div>

                                    <div className="mt-2 flex items-center justify-between gap-3">
                                        <Button type="button" color="tertiary" size="md" iconLeading={ArrowLeft} onClick={() => setStep(1)}>
                                            Back
                                        </Button>
                                        <Button
                                            type="button"
                                            size="lg"
                                            onClick={create}
                                            isLoading={creating}
                                            isDisabled={settings.workingDays.length === 0}
                                            showTextWhileLoading
                                        >
                                            {creating ? "Creating workspace" : "Create workspace"}
                                        </Button>
                                    </div>
                                </div>
                            </>
                        )
                    )}
                </div>
            </main>
        </div>
    );
};
