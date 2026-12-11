"use client";

import { type ReactNode, useMemo, useState } from "react";
import { Plus, Stars02, XClose } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Select } from "@/components/hourswise/people/people-kit";
import { ScopeEditor } from "@/components/hourswise/projects/scope-editor";
import { CURRENCIES } from "@/lib/currencies";
import { timeZoneList, workingOverlap } from "@/lib/time-zones";

/**
 * Project details (M05.01 step 2), shared by the creation steps and Edit details (M05.09).
 * Controlled: the parent owns the values and saves them.
 */

export type DetailsValues = {
    name: string;
    scopeSummary: string;
    startDate: string;
    endDate: string;
    timezone: string;
    clientTimezone: string;
    budgetAmount: string;
    budgetCurrency: string;
    budgetNote: string;
    deliverables: string[];
};

export type Suggested = { source: string; confidence?: string };

const fmtMinutes = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;

const SuggestedHint = ({ s }: { s: Suggested }) => (
    <span className="inline-flex items-center gap-1 text-brand-secondary">
        <Stars02 className="size-3.5 shrink-0" /> Suggested from {s.source}. Check it.
    </span>
);

const Section = ({ id, title, description, children }: { id?: string; title: string; description?: string; children: ReactNode }) => (
    <section
        id={id}
        className="grid scroll-mt-24 grid-cols-1 gap-x-10 gap-y-5 border-t border-secondary py-8 first:border-t-0 first:pt-0 lg:grid-cols-[220px_1fr]"
    >
        <div>
            <h2 className="font-display text-md font-semibold text-primary">{title}</h2>
            {description && <p className="mt-1 text-sm text-tertiary">{description}</p>}
        </div>
        <div className="flex max-w-2xl min-w-0 flex-col gap-5">{children}</div>
    </section>
);

export const DetailsFields = ({
    values,
    onChange,
    kind,
    errors = {},
    suggested = {},
    budgetChoices = [],
    workingHours,
    otherProjectNames = [],
    clientName,
    showBudget = true,
}: {
    /** False for people who don't see budgets (budget visibility): the section is left out and nothing is sent. */
    showBudget?: boolean;
    values: DetailsValues;
    onChange: <K extends keyof DetailsValues>(key: K, value: DetailsValues[K]) => void;
    kind: "client" | "internal" | null;
    errors?: Record<string, string>;
    /** Fields filled from documents and not yet touched, with where they came from. */
    suggested?: Partial<Record<keyof DetailsValues, Suggested>>;
    budgetChoices?: { amount: number | null; currency: string | null; asWritten: string; source: string }[];
    workingHours: { start: string; end: string };
    otherProjectNames?: string[];
    clientName?: string | null;
}) => {
    const [newDeliverable, setNewDeliverable] = useState("");
    const hint = (key: keyof DetailsValues, fallback?: ReactNode) => errors[key] ?? (suggested[key] ? <SuggestedHint s={suggested[key]!} /> : fallback);

    const zones = useMemo(
        () => timeZoneList(values.timezone || null, values.clientTimezone || null).map((z) => ({ value: z, label: z.replace(/_/g, " ") })),
        [values.timezone, values.clientTimezone],
    );
    const overlap = kind === "client" && values.timezone && values.clientTimezone ? workingOverlap(values.timezone, values.clientTimezone, workingHours) : null;
    const sameName = useMemo(() => {
        const n = values.name.trim().toLowerCase();
        return n.length >= 2 ? otherProjectNames.find((o) => o.trim().toLowerCase() === n) : undefined;
    }, [values.name, otherProjectNames]);

    const addDeliverable = () => {
        const d = newDeliverable.trim();
        if (!d) return;
        onChange("deliverables", [...values.deliverables, d]);
        setNewDeliverable("");
    };

    return (
        <div className="flex flex-col">
            <Section title="Basics" description="What the project is called and what it delivers.">
                <Input
                    label="Project name"
                    isRequired
                    value={values.name}
                    onChange={(v) => onChange("name", v)}
                    isInvalid={!!errors.name}
                    hint={hint("name", sameName ? `Another project is called ${sameName}. That's allowed.` : undefined)}
                    placeholder="e.g. Website redesign"
                    maxLength={160}
                    autoFocus={!values.name}
                />
                <ScopeEditor
                    value={values.scopeSummary}
                    onChange={(v) => onChange("scopeSummary", v)}
                    hint={hint("scopeSummary", "Optional. Headings and bullets are kept.")}
                />
                <div className="flex flex-col gap-2">
                    <span className="text-sm font-medium text-secondary">Deliverables</span>
                    {suggested.deliverables && (
                        <span className="text-sm">
                            <SuggestedHint s={suggested.deliverables} />
                        </span>
                    )}
                    {values.deliverables.length > 0 && (
                        <ul className="flex flex-col divide-y divide-secondary rounded-lg ring-1 ring-secondary">
                            {values.deliverables.map((d, i) => (
                                <li key={`${d}-${i}`} className="flex items-center gap-2 py-1.5 pr-1.5 pl-3 text-sm text-secondary">
                                    <span className="size-1.5 shrink-0 rounded-full bg-brand-solid" />
                                    <span className="min-w-0 flex-1">{d}</span>
                                    <button
                                        type="button"
                                        aria-label={`Remove ${d}`}
                                        onClick={() =>
                                            onChange(
                                                "deliverables",
                                                values.deliverables.filter((_, j) => j !== i),
                                            )
                                        }
                                        className="flex size-7 items-center justify-center rounded-md text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                    >
                                        <XClose className="size-4" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <div className="flex gap-2">
                        <Input
                            aria-label="New deliverable"
                            className="flex-1"
                            value={newDeliverable}
                            onChange={setNewDeliverable}
                            placeholder="Add a deliverable, kept for planning"
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    e.preventDefault();
                                    addDeliverable();
                                }
                            }}
                        />
                        <Button type="button" color="secondary" size="md" iconLeading={Plus} onClick={addDeliverable} isDisabled={!newDeliverable.trim()}>
                            Add
                        </Button>
                    </div>
                </div>
            </Section>

            <Section id="dates" title="Dates and time" description="Leave dates empty if you don't know them yet. They become a setup item.">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Input
                        label="Start date"
                        type="date"
                        value={values.startDate}
                        onChange={(v) => onChange("startDate", v)}
                        isInvalid={!!errors.startDate}
                        hint={hint("startDate")}
                    />
                    <Input
                        label="End date"
                        type="date"
                        value={values.endDate}
                        onChange={(v) => onChange("endDate", v)}
                        isInvalid={!!errors.endDate}
                        hint={hint("endDate")}
                    />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Select
                        label="Project time zone"
                        value={values.timezone}
                        onChange={(v) => onChange("timezone", v)}
                        options={[...(values.timezone ? [] : [{ value: "", label: "Choose a time zone" }]), ...zones]}
                        hint={errors.timezone ?? "Defaults to your workspace time zone."}
                    />
                    {kind === "client" && (
                        <Select
                            label={`${clientName ? `${clientName}'s` : "Client"} time zone`}
                            value={values.clientTimezone}
                            onChange={(v) => onChange("clientTimezone", v)}
                            options={[{ value: "", label: "Not set" }, ...zones]}
                            hint={[
                                suggested.clientTimezone ? `Suggested from ${suggested.clientTimezone.source}.` : null,
                                overlap
                                    ? overlap.minutes > 0
                                        ? `Working hours overlap: ${fmtMinutes(overlap.minutes)}, ${overlap.from} to ${overlap.to} project time.`
                                        : "Your working hours don't overlap."
                                    : suggested.clientTimezone
                                      ? null
                                      : "Optional.",
                            ]
                                .filter(Boolean)
                                .join(" ")}
                        />
                    )}
                </div>
            </Section>

            {showBudget && (
                <Section id="budget" title="Budget" description="Only the people your workspace lets see budgets see it. Clients never do.">
                    {budgetChoices.length > 1 && (
                        <div className="flex flex-col gap-2 rounded-xl bg-warning-primary p-3.5 ring-1 ring-secondary ring-inset">
                            <p className="text-sm font-semibold text-primary">Your documents give {budgetChoices.length} different budgets. Choose one.</p>
                            <div className="flex flex-wrap gap-2">
                                {budgetChoices.map((b) => (
                                    <Button
                                        key={`${b.asWritten}-${b.source}`}
                                        type="button"
                                        size="sm"
                                        color="secondary"
                                        onClick={() => {
                                            onChange("budgetAmount", b.amount === null ? "" : String(b.amount));
                                            if (b.currency) onChange("budgetCurrency", b.currency.toUpperCase());
                                            if (b.amount === null) onChange("budgetNote", b.asWritten);
                                        }}
                                    >
                                        {b.asWritten} <span className="font-normal text-tertiary">({b.source})</span>
                                    </Button>
                                ))}
                            </div>
                        </div>
                    )}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_200px]">
                        <Input
                            label="Amount"
                            inputMode="decimal"
                            value={values.budgetAmount}
                            onChange={(v) => onChange("budgetAmount", v)}
                            isInvalid={!!errors.budgetAmount}
                            hint={hint("budgetAmount")}
                            placeholder="e.g. 48000"
                        />
                        <Select
                            label="Currency"
                            value={values.budgetCurrency}
                            onChange={(v) => onChange("budgetCurrency", v)}
                            options={[{ value: "", label: "Choose" }, ...CURRENCIES.map((c) => ({ value: c.code, label: `${c.code}  ${c.name}` }))]}
                            hint={errors.budgetCurrency}
                        />
                    </div>
                    <Input
                        label="Budget note"
                        value={values.budgetNote}
                        onChange={(v) => onChange("budgetNote", v)}
                        hint={hint("budgetNote", 'Optional. For anything that isn\'t a plain amount, like "TBD" or "plus travel".')}
                        maxLength={200}
                    />
                </Section>
            )}
        </div>
    );
};
