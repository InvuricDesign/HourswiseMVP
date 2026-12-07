"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowLeft, ArrowRight, Building07, Check, Clock, Globe02, Stars02, Users01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { createWorkspaceAction, fillFromWebsiteAction, requestToJoinAction, submitDetailsAction } from "@/app/(onboarding)/welcome/actions";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { NativeSelect } from "@/components/base/select/select-native";
import { FormAlert } from "@/components/hourswise/forms";
import { HourswiseLogo } from "@/components/hourswise/logo";
import { countryFromTimezone, workspaceDefaultsFor } from "@/lib/countries";
import { cx } from "@/utils/cx";

/**
 * Company setup (Spec A, M01.07 owner welcome, M01.08 two steps, M01.09 possible duplicate).
 * Step 2 defaults come from the country, never from AI. AI only appears in the optional Fill from website.
 */

type Details = { name: string; website: string; country: string; timezone: string; industry: string; sizeBand: string; logoUrl: string };
type Settings = { workingDays: string[]; workingHours: { start: string; end: string }; checkInTime: string; reportDay: string };
type Phase = "welcome" | "details" | "duplicate" | "how";

const DAYS = [
    { id: "mon", label: "Mon", long: "Monday" },
    { id: "tue", label: "Tue", long: "Tuesday" },
    { id: "wed", label: "Wed", long: "Wednesday" },
    { id: "thu", label: "Thu", long: "Thursday" },
    { id: "fri", label: "Fri", long: "Friday" },
    { id: "sat", label: "Sat", long: "Saturday" },
    { id: "sun", label: "Sun", long: "Sunday" },
];

const TIMES = Array.from({ length: 48 }, (_, i) => {
    const h = String(Math.floor(i / 2)).padStart(2, "0");
    const m = i % 2 ? "30" : "00";
    const label = new Date(2000, 0, 1, Number(h), Number(m)).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    return { value: `${h}:${m}`, label };
});

const timeOptions = (value: string) => (TIMES.some((t) => t.value === value) ? TIMES : [{ value, label: value }, ...TIMES]);

const DETAIL_ORDER: (keyof Details)[] = ["website", "name", "country", "timezone", "industry", "sizeBand"];

const StepIndicator = ({ step }: { step: 1 | 2 }) => (
    <ol className="flex items-center gap-3 text-sm" aria-label="Setup steps">
        {["Company details", "How you work"].map((label, i) => {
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
                            {state === "done" ? <Check className="size-3.5" /> : n}
                        </span>
                        {label}
                    </span>
                </li>
            );
        })}
    </ol>
);

const SuggestedMark = () => (
    <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-brand-primary px-1.5 py-0.5 text-xs font-medium text-brand-secondary">
        <Stars02 className="size-3" /> Suggested
    </span>
);

const Heading = ({ title, description }: { title: string; description: string }) => (
    <div className="mt-8 mb-8 flex flex-col gap-2">
        <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">{title}</h1>
        <p className="text-md text-tertiary">{description}</p>
    </div>
);

export const WelcomeFlow = ({
    firstName,
    email,
    countries,
    sizeBands,
    industries,
    draft,
    showIntro,
    initialPhase,
    initialDuplicate,
}: {
    firstName: string | null;
    email: string;
    countries: { code: string; name: string }[];
    sizeBands: string[];
    industries: string[];
    draft: { step: 1 | 2; details: Partial<Details>; settings?: Settings | null } | null;
    showIntro: boolean;
    /** Design review gallery only: open on a given screen. */
    initialPhase?: Phase;
    initialDuplicate?: { companyId: string; name: string };
}) => {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const [filling, startFill] = useTransition();
    const detectedZone = useMemo(() => (typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC"), []);
    const zones = useMemo(() => (typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [detectedZone]), [detectedZone]);

    const [details, setDetails] = useState<Details>(() => ({
        name: "",
        website: "",
        country: countryFromTimezone(detectedZone) ?? "",
        timezone: detectedZone,
        industry: "",
        sizeBand: "",
        logoUrl: "",
        ...Object.fromEntries(Object.entries(draft?.details ?? {}).filter(([, v]) => v)),
    }));
    const [settings, setSettings] = useState<Settings>(() => draft?.settings ?? (workspaceDefaultsFor(details.country) as Settings));
    const [phase, setPhase] = useState<Phase>(() => initialPhase ?? (draft?.step === 2 ? "how" : showIntro && !draft ? "welcome" : "details"));
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [message, setMessage] = useState<string | null>(null);
    const [duplicate, setDuplicate] = useState<{ companyId: string; name: string } | null>(initialDuplicate ?? null);
    const [suggested, setSuggested] = useState<Set<string>>(new Set());
    const typed = useRef<Set<string>>(new Set(Object.keys(draft?.details ?? {})));
    const [fillMessage, setFillMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
    const formRef = useRef<HTMLDivElement>(null);

    const set = (key: keyof Details, value: string) => {
        typed.current.add(key);
        setDetails((d) => ({ ...d, [key]: value }));
        setSuggested((s) => {
            if (!s.has(key)) return s;
            const next = new Set(s);
            next.delete(key);
            return next;
        });
        if (errors[key]) setErrors(({ [key]: _, ...rest }) => rest);
    };

    // Point to the first problem (M01.08: Continue stays available and points to it).
    useEffect(() => {
        const first = DETAIL_ORDER.find((k) => errors[k]) ?? (errors.workingDays ? "workingDays" : errors.workingHours ? "workingHours" : null);
        if (!first) return;
        const el = formRef.current?.querySelector<HTMLElement>(`[name="${first}"], [data-field="${first}"]`);
        el?.focus();
        el?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, [errors]);

    const fill = () => {
        setFillMessage(null);
        startFill(async () => {
            const result = await fillFromWebsiteAction(details.website);
            if (!result.ok) {
                setFillMessage({ tone: "error", text: result.message });
                return;
            }
            const filled = new Set<string>();
            setDetails((d) => {
                const next = { ...d };
                (["name", "industry", "country", "sizeBand", "logoUrl"] as const).forEach((key) => {
                    const value = result.suggestion[key];
                    // Fields the person already typed are never overwritten.
                    if (value && !typed.current.has(key) && !d[key]) {
                        next[key] = value;
                        filled.add(key);
                    } else if (value && key === "country" && !typed.current.has("country") && d.country !== value) {
                        next.country = value;
                        filled.add(key);
                    }
                });
                return next;
            });
            setSuggested(filled);
            setFillMessage(
                filled.size > 0
                    ? { tone: "info", text: "Check the suggested details and change anything that isn't right." }
                    : { tone: "info", text: "We couldn't find anything certain. Fill the details in below." },
            );
        });
    };

    const continueToStep2 = (skipDuplicateCheck: boolean) => {
        setMessage(null);
        startTransition(async () => {
            const result = await submitDetailsAction(details, skipDuplicateCheck).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Your details are still here. Try again.",
            }));
            if (!result.ok) {
                if ("duplicate" in result && result.duplicate) {
                    setDuplicate({ companyId: result.duplicate.companyId, name: result.duplicate.name });
                    setPhase("duplicate");
                    return;
                }
                setErrors(("fieldErrors" in result && result.fieldErrors) || {});
                if (result.message) setMessage(result.message);
                return;
            }
            setSuggested(new Set());
            setSettings((current) => (result.settings as Settings | null) ?? (draft?.details?.country === details.country ? current : result.defaults));
            setPhase("how");
        });
    };

    const create = () => {
        setMessage(null);
        startTransition(async () => {
            const result = await createWorkspaceAction(details, settings).catch(() => ({
                ok: false as const,
                message: "We couldn't create your workspace. Nothing was lost.",
                step: 2 as const,
            }));
            if (result.ok) {
                router.replace("/home");
                return;
            }
            setErrors(("fieldErrors" in result && result.fieldErrors) || {});
            setMessage(result.message);
            if ("step" in result && result.step === 1) setPhase("details");
        });
    };

    const requestJoin = () => {
        if (!duplicate) return;
        startTransition(async () => {
            const result = await requestToJoinAction(duplicate.companyId);
            if (!result.ok) {
                setMessage(result.message ?? "We couldn't send your request. Try again.");
                return;
            }
            router.refresh();
        });
    };

    const toggleDay = (id: string) =>
        setSettings((s) => {
            const days = s.workingDays.includes(id) ? s.workingDays.filter((d) => d !== id) : [...s.workingDays, id];
            return { ...s, workingDays: DAYS.map((d) => d.id).filter((d) => days.includes(d)) };
        });

    const settingsError =
        settings.workingDays.length === 0
            ? "Pick at least one working day."
            : settings.workingHours.end <= settings.workingHours.start
              ? "The day has to end after it starts."
              : null;

    return (
        <div className="flex min-h-dvh flex-col bg-secondary">
            <header className="flex items-center justify-between px-6 py-5 lg:px-10">
                <HourswiseLogo className="h-6" />
                <span className="hidden text-sm text-tertiary sm:block">Signed in as {email}</span>
            </header>

            <main className="flex flex-1 items-start justify-center px-4 pt-4 pb-16 sm:pt-10">
                <div ref={formRef} className="w-full max-w-xl hw-rise rounded-2xl border border-secondary bg-primary p-6 shadow-sm sm:p-10">
                    {phase === "welcome" && (
                        <div className="flex flex-col gap-8">
                            <div className="flex flex-col gap-2">
                                <h1 className="font-display text-[30px] leading-10 font-semibold tracking-[-0.02em] text-primary">
                                    Welcome{firstName ? `, ${firstName}` : ""}. <span className="hw-gradient-text">Let's set up your workspace.</span>
                                </h1>
                                <p className="text-md text-tertiary">Takes about 2 minutes.</p>
                            </div>
                            <ol className="flex flex-col gap-3">
                                {[
                                    { icon: Building07, title: "Company details", text: "Your company's name, country and time zone." },
                                    { icon: Clock, title: "How you work", text: "Working days and hours, check in time and report day." },
                                    { icon: Users01, title: "Your first project", text: "Start from documents, or set it up yourself." },
                                ].map((s, i) => (
                                    <li
                                        key={s.title}
                                        className="flex items-start gap-4 rounded-xl border border-secondary p-4"
                                        style={{ animationDelay: `${i * 60}ms` }}
                                    >
                                        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-fg-brand-primary shadow-xs ring-1 ring-secondary">
                                            <s.icon className="size-5" />
                                        </span>
                                        <span className="flex flex-col gap-0.5">
                                            <span className="text-sm font-semibold text-primary">
                                                {i + 1}. {s.title}
                                            </span>
                                            <span className="text-sm text-tertiary">{s.text}</span>
                                        </span>
                                    </li>
                                ))}
                            </ol>
                            <Button size="lg" iconTrailing={ArrowRight} onClick={() => setPhase("details")}>
                                Get started
                            </Button>
                        </div>
                    )}

                    {phase === "details" && (
                        <>
                            <StepIndicator step={1} />
                            <Heading title="Company details" description="Your workspace is where your team's projects live. You'll be its Workspace Admin." />
                            <form
                                className="flex flex-col gap-5"
                                noValidate
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    continueToStep2(false);
                                }}
                            >
                                {message && <FormAlert>{message}</FormAlert>}

                                <div className="flex flex-col gap-2">
                                    <div className="flex items-end gap-2">
                                        <div className="flex-1">
                                            <Input
                                                name="website"
                                                label="Website"
                                                placeholder="acme.com"
                                                autoComplete="url"
                                                value={details.website}
                                                onChange={(v) => set("website", v)}
                                                isInvalid={Boolean(errors.website)}
                                                hint={errors.website ?? "Optional"}
                                            />
                                        </div>
                                        <Button
                                            type="button"
                                            color="secondary"
                                            size="md"
                                            iconLeading={Stars02}
                                            className={cx("mb-6", errors.website && "mb-6")}
                                            onClick={fill}
                                            isLoading={filling}
                                            showTextWhileLoading
                                            isDisabled={!details.website.trim()}
                                        >
                                            {filling ? "Reading your website" : "Fill from website"}
                                        </Button>
                                    </div>
                                    {fillMessage && <FormAlert tone={fillMessage.tone === "error" ? "error" : "info"}>{fillMessage.text}</FormAlert>}
                                </div>

                                <Input
                                    name="name"
                                    label="Company name"
                                    placeholder="e.g. Invuric Technologies"
                                    autoComplete="organization"
                                    value={details.name}
                                    onChange={(v) => set("name", v)}
                                    isInvalid={Boolean(errors.name)}
                                    hint={errors.name}
                                    isRequired
                                    hideRequiredIndicator
                                />
                                {suggested.has("name") && (
                                    <p className="-mt-3">
                                        <SuggestedMark />
                                    </p>
                                )}

                                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                                    <div className="flex min-w-0 flex-col gap-1.5">
                                        <NativeSelect
                                            selectClassName="min-w-0"
                                            label="Country"
                                            name="country"
                                            value={details.country}
                                            onChange={(e) => set("country", e.target.value)}
                                            options={[
                                                { label: "Choose", value: "", disabled: true },
                                                ...countries.map((c) => ({ label: c.name, value: c.code })),
                                            ]}
                                            aria-invalid={Boolean(errors.country)}
                                        />
                                        {errors.country && <p className="text-sm text-error-primary">{errors.country}</p>}
                                        {suggested.has("country") && <SuggestedMark />}
                                    </div>
                                    <div className="flex min-w-0 flex-col gap-1.5">
                                        <NativeSelect
                                            selectClassName="min-w-0"
                                            label="Time zone"
                                            name="timezone"
                                            value={details.timezone}
                                            onChange={(e) => set("timezone", e.target.value)}
                                            options={zones.map((z) => ({ label: z.replace(/_/g, " "), value: z }))}
                                            hint={errors.timezone ? undefined : "From your browser"}
                                            aria-invalid={Boolean(errors.timezone)}
                                        />
                                        {errors.timezone && <p className="text-sm text-error-primary">{errors.timezone}</p>}
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                                    <div className="flex min-w-0 flex-col gap-1.5">
                                        <NativeSelect
                                            selectClassName="min-w-0"
                                            label="Industry (optional)"
                                            name="industry"
                                            value={details.industry}
                                            onChange={(e) => set("industry", e.target.value)}
                                            options={[{ label: "Choose", value: "" }, ...industries.map((s) => ({ label: s, value: s }))]}
                                        />
                                        {suggested.has("industry") && <SuggestedMark />}
                                    </div>
                                    <div className="flex min-w-0 flex-col gap-1.5">
                                        <NativeSelect
                                            selectClassName="min-w-0"
                                            label="Company size (optional)"
                                            name="sizeBand"
                                            value={details.sizeBand}
                                            onChange={(e) => set("sizeBand", e.target.value)}
                                            options={[{ label: "Choose", value: "" }, ...sizeBands.map((s) => ({ label: `${s} people`, value: s }))]}
                                        />
                                        {suggested.has("sizeBand") && <SuggestedMark />}
                                    </div>
                                </div>

                                {details.logoUrl && suggested.has("logoUrl") && (
                                    <div className="flex items-center gap-3 rounded-xl border border-secondary p-3">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                            src={details.logoUrl}
                                            alt=""
                                            className="size-10 rounded-lg object-contain ring-1 ring-secondary"
                                            onError={() => set("logoUrl", "")}
                                            onLoad={(e) => {
                                                // Very small or broken logos are skipped (M01.08.S2).
                                                if ((e.target as HTMLImageElement).naturalWidth < 32) set("logoUrl", "");
                                            }}
                                        />
                                        <span className="flex-1 text-sm text-tertiary">
                                            Logo from your website <SuggestedMark />
                                        </span>
                                        <Button type="button" color="link-gray" size="sm" onClick={() => set("logoUrl", "")}>
                                            Remove
                                        </Button>
                                    </div>
                                )}

                                <Button type="submit" size="lg" isLoading={pending} showTextWhileLoading className="mt-2">
                                    {pending ? "Checking" : "Continue"}
                                </Button>
                            </form>
                        </>
                    )}

                    {phase === "duplicate" && duplicate && (
                        <div className="flex flex-col gap-6">
                            <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-fg-brand-primary shadow-md ring-1 ring-secondary">
                                <Globe02 className="size-6" />
                            </span>
                            <div className="flex flex-col gap-2">
                                <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">
                                    {duplicate.name} may already be on Hourswise
                                </h1>
                                <p className="text-md text-tertiary">
                                    If you work there, ask to join and an Admin will let you in. If it's a different company, carry on with your own workspace.
                                </p>
                            </div>
                            {message && <FormAlert>{message}</FormAlert>}
                            <div className="flex flex-col gap-3 sm:flex-row">
                                <Button size="lg" className="flex-1" onClick={requestJoin} isLoading={pending} showTextWhileLoading>
                                    Request to join
                                </Button>
                                <Button size="lg" color="secondary" className="flex-1" onClick={() => continueToStep2(true)} isDisabled={pending}>
                                    This is a different company
                                </Button>
                            </div>
                            <Button color="link-gray" size="sm" iconLeading={ArrowLeft} onClick={() => setPhase("details")} className="self-start">
                                Back to company details
                            </Button>
                        </div>
                    )}

                    {phase === "how" && (
                        <>
                            <StepIndicator step={2} />
                            <Heading
                                title="How you work"
                                description="We filled this in from your country. Change anything that doesn't fit; you can change it later in Settings too."
                            />

                            <div className="flex flex-col gap-6">
                                {message && (
                                    <FormAlert title={message} action={null}>
                                        Try again. Both steps are kept.
                                    </FormAlert>
                                )}

                                <fieldset className="flex flex-col gap-2" data-field="workingDays" tabIndex={-1}>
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
                                                        "h-10 w-14 rounded-lg text-sm font-semibold ring-1 outline-focus-ring transition ring-inset focus-visible:outline-2 active:scale-[0.98]",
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
                                    {settings.workingDays.length === 0 && <p className="text-sm text-error-primary">Pick at least one working day.</p>}
                                </fieldset>

                                <div className="grid grid-cols-2 gap-5" data-field="workingHours" tabIndex={-1}>
                                    <NativeSelect
                                        selectClassName="min-w-0"
                                        label="Day starts"
                                        value={settings.workingHours.start}
                                        onChange={(e) => setSettings({ ...settings, workingHours: { ...settings.workingHours, start: e.target.value } })}
                                        options={timeOptions(settings.workingHours.start)}
                                    />
                                    <NativeSelect
                                        selectClassName="min-w-0"
                                        label="Day ends"
                                        value={settings.workingHours.end}
                                        onChange={(e) => setSettings({ ...settings, workingHours: { ...settings.workingHours, end: e.target.value } })}
                                        options={timeOptions(settings.workingHours.end)}
                                        aria-invalid={settings.workingHours.end <= settings.workingHours.start}
                                    />
                                </div>
                                {settings.workingHours.end <= settings.workingHours.start && (
                                    <p className="-mt-4 text-sm text-error-primary">The day has to end after it starts.</p>
                                )}

                                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                                    <NativeSelect
                                        selectClassName="min-w-0"
                                        label="Daily check-in time"
                                        value={settings.checkInTime}
                                        onChange={(e) => setSettings({ ...settings, checkInTime: e.target.value })}
                                        options={timeOptions(settings.checkInTime)}
                                        hint={`In ${details.timezone.replace(/_/g, " ")}`}
                                    />
                                    <NativeSelect
                                        selectClassName="min-w-0"
                                        label="Weekly report day"
                                        value={settings.reportDay}
                                        onChange={(e) => setSettings({ ...settings, reportDay: e.target.value })}
                                        options={DAYS.map((d) => ({ value: d.id, label: d.long }))}
                                    />
                                </div>

                                <div className="mt-2 flex items-center justify-between gap-3">
                                    <Button
                                        type="button"
                                        color="tertiary"
                                        size="md"
                                        iconLeading={ArrowLeft}
                                        onClick={() => setPhase("details")}
                                        isDisabled={pending}
                                    >
                                        Back
                                    </Button>
                                    <Button
                                        type="button"
                                        size="lg"
                                        onClick={create}
                                        isLoading={pending}
                                        isDisabled={Boolean(settingsError)}
                                        showTextWhileLoading
                                    >
                                        {pending ? "Creating workspace" : message ? "Try again" : "Create workspace"}
                                    </Button>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </main>
        </div>
    );
};
