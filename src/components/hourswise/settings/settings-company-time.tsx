"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { Download01, Edit03, Plus, Trash01, Upload01 } from "@untitledui/icons";
import {
    addHolidayAction,
    deleteHolidayAction,
    importHolidaysAction,
    removeLogoAction,
    saveCompanyAction,
    saveWorkingTimeAction,
    updateHolidayAction,
    uploadLogoAction,
} from "@/app/(app)/settings/actions";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { NativeSelect } from "@/components/base/select/select-native";
import { FormAlert } from "@/components/hourswise/forms";
import { DayPicker, FieldError, SaveBar, Section, timeOptions, useTabForm } from "@/components/hourswise/settings/settings-kit";
import { timeZoneList } from "@/lib/time-zones";
import { cx } from "@/utils/cx";

/** Company and Working time tabs (Spec A, M02.01 and M02.02). */

export type CompanyValues = { name: string; website: string; country: string; industry: string; sizeBand: string };

export const CompanyTab = ({
    initial,
    logoUrl,
    countries,
    industries,
    sizeBands,
}: {
    initial: CompanyValues;
    logoUrl: string | null;
    countries: { code: string; name: string }[];
    industries: string[];
    sizeBands: string[];
}) => {
    const form = useTabForm("company", initial, (v) => saveCompanyAction(v));
    const v = form.value;
    const set = (k: keyof CompanyValues, value: string) => form.set((x) => ({ ...x, [k]: value }));

    return (
        <div className="flex flex-col gap-6">
            <LogoSection logoUrl={logoUrl} name={initial.name} />
            <Section title="Company details" description="Shown to your team, in emails and in the client portal.">
                <Input
                    label="Company name"
                    value={v.name}
                    onChange={(x) => set("name", x)}
                    isInvalid={Boolean(form.errors.name)}
                    hint={form.errors.name}
                    isRequired
                    hideRequiredIndicator
                />
                <Input
                    label="Website"
                    value={v.website}
                    onChange={(x) => set("website", x)}
                    placeholder="acme.com"
                    isInvalid={Boolean(form.errors.website)}
                    hint={form.errors.website ?? "Optional"}
                />
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <NativeSelect
                            label="Country"
                            selectClassName="min-w-0"
                            value={v.country}
                            onChange={(e) => set("country", e.target.value)}
                            options={[{ label: "Choose", value: "", disabled: true }, ...countries.map((c) => ({ label: c.name, value: c.code }))]}
                        />
                        <FieldError message={form.errors.country} />
                    </div>
                    <NativeSelect
                        label="Industry"
                        selectClassName="min-w-0"
                        value={v.industry}
                        onChange={(e) => set("industry", e.target.value)}
                        options={[{ label: "Not set", value: "" }, ...industries.map((x) => ({ label: x, value: x }))]}
                    />
                    <NativeSelect
                        label="Company size"
                        selectClassName="min-w-0"
                        value={v.sizeBand}
                        onChange={(e) => set("sizeBand", e.target.value)}
                        options={[{ label: "Not set", value: "" }, ...sizeBands.map((x) => ({ label: `${x} people`, value: x }))]}
                    />
                </div>
                <SaveBar dirty={form.dirty} pending={form.pending} outcome={form.outcome} onSave={form.submit} onReset={form.reset} />
            </Section>
        </div>
    );
};

const LogoSection = ({ logoUrl, name }: { logoUrl: string | null; name: string }) => {
    const input = useRef<HTMLInputElement>(null);
    const [pending, start] = useTransition();
    const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const initials = name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase())
        .join("");

    const upload = (file: File) => {
        if (!["image/png", "image/jpeg", "image/svg+xml"].includes(file.type)) return setMessage({ ok: false, text: "Use a PNG, JPG or SVG image." });
        if (file.size > 2 * 1024 * 1024) return setMessage({ ok: false, text: "Use an image of 2 MB or less." });
        setPreview(URL.createObjectURL(file));
        const form = new FormData();
        form.set("logo", file);
        start(async () => {
            const r = await uploadLogoAction(form).catch(() => ({ ok: false as const, message: "We couldn't upload the logo. Try again." }));
            setMessage(r.ok ? { ok: true, text: "Logo saved. The sidebar, emails and the client portal use it now." } : { ok: false, text: r.message });
            if (!r.ok) setPreview(null);
        });
    };

    const shown = preview ?? logoUrl;
    return (
        <Section title="Logo" description="PNG, JPG or SVG, up to 2 MB. Without a logo, your company's initials are shown.">
            <div className="flex items-center gap-5">
                {shown ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={shown} alt="Company logo" className="size-20 rounded-xl bg-primary object-cover ring-1 ring-secondary" />
                ) : (
                    <span className="flex size-20 items-center justify-center rounded-xl bg-brand-solid font-display text-2xl font-semibold text-white">
                        {initials || "?"}
                    </span>
                )}
                <div className="flex gap-3">
                    <Button size="md" color="secondary" iconLeading={Upload01} onClick={() => input.current?.click()} isLoading={pending} showTextWhileLoading>
                        {shown ? "Replace" : "Upload logo"}
                    </Button>
                    {shown && (
                        <Button
                            size="md"
                            color="tertiary"
                            isDisabled={pending}
                            onClick={() =>
                                start(async () => {
                                    const r = await removeLogoAction();
                                    setPreview(null);
                                    setMessage(r.ok ? { ok: true, text: "Logo removed." } : { ok: false, text: r.message });
                                })
                            }
                        >
                            Remove
                        </Button>
                    )}
                </div>
                <input
                    ref={input}
                    type="file"
                    accept="image/png,image/jpeg,image/svg+xml"
                    className="hidden"
                    onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) upload(f);
                        e.target.value = "";
                    }}
                />
            </div>
            {message && <FormAlert tone={message.ok ? "success" : "error"}>{message.text}</FormAlert>}
        </Section>
    );
};

/* ------------------------------- Working time ------------------------------- */

export type WorkingTimeValues = { workingDays: string[]; workingHours: { start: string; end: string }; timezone: string };
export type HolidayItem = { id: string; day: string; name: string };

export const WorkingTimeTab = ({ initial, holidays }: { initial: WorkingTimeValues; holidays: HolidayItem[] }) => {
    const form = useTabForm("working-time", initial, (v) => saveWorkingTimeAction(v));
    const v = form.value;
    const zones = useMemo(() => timeZoneList(v.timezone), [v.timezone]);
    const badHours = v.workingHours.end <= v.workingHours.start;

    return (
        <div className="flex flex-col gap-6">
            <Section
                title="Working days and hours"
                description="Due dates, reminders, check-ins and stale flags only count this time. Changing it never moves existing dates."
            >
                <DayPicker label="Working days" value={v.workingDays} onChange={(d) => form.set((x) => ({ ...x, workingDays: d }))} />
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                    <NativeSelect
                        label="Day starts"
                        value={v.workingHours.start}
                        onChange={(e) => form.set((x) => ({ ...x, workingHours: { ...x.workingHours, start: e.target.value } }))}
                        options={timeOptions(v.workingHours.start)}
                    />
                    <div className="flex flex-col gap-1.5">
                        <NativeSelect
                            label="Day ends"
                            value={v.workingHours.end}
                            onChange={(e) => form.set((x) => ({ ...x, workingHours: { ...x.workingHours, end: e.target.value } }))}
                            options={timeOptions(v.workingHours.end)}
                            aria-invalid={badHours}
                        />
                        <FieldError message={badHours ? "The day has to end after it starts." : form.errors["workingHours.end"]} />
                    </div>
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <NativeSelect
                            label="Company time zone"
                            selectClassName="min-w-0"
                            value={v.timezone}
                            onChange={(e) => form.set((x) => ({ ...x, timezone: e.target.value }))}
                            options={zones.map((z) => ({ label: z.replace(/_/g, " "), value: z }))}
                        />
                        <FieldError message={form.errors.timezone} />
                    </div>
                </div>
                <p className="text-sm text-tertiary">Each person can set their own days, hours and time zone later in their profile.</p>
                <SaveBar
                    dirty={form.dirty && v.workingDays.length > 0 && !badHours}
                    pending={form.pending}
                    outcome={form.outcome}
                    onSave={form.submit}
                    onReset={form.reset}
                />
            </Section>
            <HolidaysSection holidays={holidays} />
        </div>
    );
};

const formatDay = (day: string) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Spreadsheet template: two columns, Date and Name. Excel opens it directly. */
const TEMPLATE = `data:text/csv;charset=utf-8,${encodeURIComponent("Date,Name\n2027-01-26,Republic Day\n2027-08-15,Independence Day\n")}`;

const HolidaysSection = ({ holidays }: { holidays: HolidayItem[] }) => {
    const [pending, start] = useTransition();
    const [adding, setAdding] = useState<{ day: string; name: string } | null>(null);
    const [editing, setEditing] = useState<{ id: string; day: string; name: string } | null>(null);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
    const [problems, setProblems] = useState<{ row: number; value: string; reason: string }[]>([]);
    const file = useRef<HTMLInputElement>(null);
    const upcoming = holidays.filter((h) => h.day >= new Date().toISOString().slice(0, 10));
    const past = holidays.length - upcoming.length;

    const run = (fn: () => Promise<{ ok: boolean; message?: string; fieldErrors?: Record<string, string> }>, after?: () => void) =>
        start(async () => {
            const r = await fn().catch(() => ({ ok: false, message: "We couldn't reach Hourswise. Try again." }));
            if (r.ok) {
                setErrors({});
                setMessage(r.message ? { ok: true, text: r.message } : null);
                after?.();
            } else {
                setErrors(("fieldErrors" in r && r.fieldErrors) || {});
                setMessage({ ok: false, text: r.message ?? "Try again." });
            }
        });

    const importFile = async (f: File) => {
        setMessage(null);
        setProblems([]);
        let rows: string[][];
        try {
            if (/\.(xlsx|xls)$/i.test(f.name)) {
                const { readSheet } = await import("read-excel-file/browser");
                const sheet = await readSheet(f);
                rows = sheet.map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : String(c ?? ""))));
            } else if (/\.csv$/i.test(f.name) || f.type === "text/csv") {
                const { readCsv } = await import("@/server/domain/company");
                rows = readCsv(await f.text());
            } else {
                setMessage({ ok: false, text: "Upload an Excel (.xlsx) or CSV file with two columns, Date and Name." });
                return;
            }
        } catch {
            setMessage({ ok: false, text: "We couldn't read that file. Use the template and try again." });
            return;
        }
        start(async () => {
            const r = await importHolidaysAction(rows).catch(() => ({ ok: false as const, message: "We couldn't reach Hourswise. Try again." }));
            if (!r.ok) return setMessage({ ok: false, text: r.message });
            setProblems(r.problems);
            setMessage({
                ok: true,
                text:
                    r.problems.length === 0
                        ? `${r.imported} ${r.imported === 1 ? "holiday" : "holidays"} added.`
                        : `${r.imported} ${r.imported === 1 ? "holiday" : "holidays"} added. ${r.problems.length} ${r.problems.length === 1 ? "row needs" : "rows need"} fixing.`,
            });
        });
    };

    return (
        <Section
            title="Holidays"
            description="Your company's own list. Working day counts skip these dates. Hourswise doesn't add public holidays for you, because companies rarely follow the official list exactly."
        >
            <div className="flex flex-wrap gap-3">
                <Button size="md" color="secondary" iconLeading={Plus} onClick={() => setAdding({ day: "", name: "" })} isDisabled={pending}>
                    Add holiday
                </Button>
                <Button
                    size="md"
                    color="secondary"
                    iconLeading={Upload01}
                    onClick={() => file.current?.click()}
                    isLoading={pending && !adding && !editing}
                    showTextWhileLoading
                >
                    Upload list
                </Button>
                <a
                    href={TEMPLATE}
                    download="hourswise-holidays-template.csv"
                    className="inline-flex items-center gap-1.5 self-center text-sm font-semibold text-brand-secondary hover:text-brand-secondary_hover"
                >
                    <Download01 className="size-4" /> Download template
                </a>
                <input
                    ref={file}
                    type="file"
                    accept=".xlsx,.csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void importFile(f);
                        e.target.value = "";
                    }}
                />
            </div>

            {message && <FormAlert tone={message.ok ? "success" : "error"}>{message.text}</FormAlert>}
            {problems.length > 0 && (
                <div className="rounded-xl border border-secondary">
                    <p className="border-b border-secondary px-4 py-2.5 text-sm font-semibold text-primary">Rows that weren't added</p>
                    <ul className="divide-y divide-secondary">
                        {problems.map((p) => (
                            <li key={`${p.row}-${p.value}`} className="flex gap-3 px-4 py-2.5 text-sm">
                                <span className="w-16 shrink-0 text-tertiary">Row {p.row}</span>
                                <span className="w-32 shrink-0 truncate text-secondary">{p.value || "Empty"}</span>
                                <span className="text-error-primary">{p.reason}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {adding && (
                <HolidayEditor
                    value={adding}
                    errors={errors}
                    pending={pending}
                    onChange={setAdding}
                    onCancel={() => {
                        setAdding(null);
                        setErrors({});
                    }}
                    onSave={() =>
                        run(
                            () => addHolidayAction(adding),
                            () => setAdding(null),
                        )
                    }
                />
            )}

            {holidays.length === 0 && !adding ? (
                <p className="rounded-xl bg-secondary px-4 py-6 text-center text-sm text-tertiary">
                    No holidays yet. Add them one at a time, or upload your list.
                </p>
            ) : (
                <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                    {upcoming.map((h) =>
                        editing?.id === h.id ? (
                            <li key={h.id} className="p-3">
                                <HolidayEditor
                                    value={editing}
                                    errors={errors}
                                    pending={pending}
                                    onChange={(x) => setEditing({ ...editing, ...x })}
                                    onCancel={() => {
                                        setEditing(null);
                                        setErrors({});
                                    }}
                                    onSave={() =>
                                        run(
                                            () => updateHolidayAction(h.id, editing),
                                            () => setEditing(null),
                                        )
                                    }
                                />
                            </li>
                        ) : (
                            <li key={h.id} className="group flex items-center gap-4 px-4 py-3">
                                <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-4">
                                    <span className="text-sm text-tertiary sm:w-40 sm:shrink-0">{formatDay(h.day)}</span>
                                    <span className="truncate text-sm font-medium text-primary">{h.name}</span>
                                </span>
                                <button
                                    aria-label={`Edit ${h.name}`}
                                    onClick={() => setEditing({ ...h })}
                                    className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-tertiary"
                                >
                                    <Edit03 className="size-4" />
                                </button>
                                <button
                                    aria-label={`Remove ${h.name}`}
                                    onClick={() => run(() => deleteHolidayAction(h.id))}
                                    className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-error-primary"
                                >
                                    <Trash01 className="size-4" />
                                </button>
                            </li>
                        ),
                    )}
                    {past > 0 && (
                        <li className="px-4 py-2.5 text-xs text-quaternary">
                            {past} past {past === 1 ? "holiday" : "holidays"} kept for history.
                        </li>
                    )}
                </ul>
            )}
        </Section>
    );
};

const HolidayEditor = ({
    value,
    errors,
    pending,
    onChange,
    onCancel,
    onSave,
}: {
    value: { day: string; name: string };
    errors: Record<string, string>;
    pending: boolean;
    onChange: (v: { day: string; name: string }) => void;
    onCancel: () => void;
    onSave: () => void;
}) => (
    <div className={cx("flex flex-col gap-3 rounded-xl bg-secondary p-4 sm:flex-row sm:items-start")}>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
            Date
            <input
                type="date"
                value={value.day}
                onChange={(e) => onChange({ ...value, day: e.target.value })}
                className="h-10 rounded-lg bg-primary px-3 text-md text-primary shadow-xs ring-1 ring-primary outline-hidden ring-inset focus:ring-2 focus:ring-brand"
            />
            <FieldError message={errors.day} />
        </label>
        <div className="flex-1">
            <Input
                label="Name"
                value={value.name}
                onChange={(name) => onChange({ ...value, name })}
                placeholder="e.g. Diwali"
                isInvalid={Boolean(errors.name)}
                hint={errors.name}
            />
        </div>
        <div className="flex gap-2 sm:pt-6">
            <Button size="md" color="secondary" onClick={onCancel} isDisabled={pending}>
                Cancel
            </Button>
            <Button size="md" onClick={onSave} isLoading={pending} showTextWhileLoading>
                Save
            </Button>
        </div>
    </div>
);
