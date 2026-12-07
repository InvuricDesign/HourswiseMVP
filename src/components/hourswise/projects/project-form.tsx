"use client";

import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Building07, Plus, Stars02, Trash01, Users01, XClose } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { NativeSelect } from "@/components/base/select/select-native";
import { TextArea } from "@/components/base/textarea/textarea";
import { FormAlert, useFormAction } from "@/components/hourswise/forms";
import { RestoreDraftBanner, useDraftAutosave } from "@/components/hourswise/projects/draft-autosave";
import type { FormState } from "@/lib/form-state";
import { timeZoneList } from "@/lib/time-zones";
import { cx } from "@/utils/cx";

/**
 * The project details form, used for manual setup, for reviewing what AI drafted
 * from documents, and for editing later. The whole draft is sent as one JSON payload
 * and validated on the server with the same rules (domain/project.ts).
 */

export type ProjectFormValues = {
    name: string;
    kind: "client" | "internal";
    clientName: string;
    description: string;
    startDate: string;
    endDate: string;
    timezone: string;
    scopeSummary: string;
    deliverables: string[];
    budget: string;
    contacts: { name: string; email: string; role: string }[];
};

export const EMPTY_PROJECT: ProjectFormValues = {
    name: "",
    kind: "client",
    clientName: "",
    description: "",
    startDate: "",
    endDate: "",
    timezone: "",
    scopeSummary: "",
    deliverables: [],
    budget: "",
    contacts: [],
};

type Props = {
    initial: ProjectFormValues;
    action: (prev: FormState, form: FormData) => Promise<FormState>;
    submitLabel: string;
    pendingLabel: string;
    /** Fields AI filled in from documents: marked so the PM checks them. */
    aiFields?: ReadonlySet<keyof ProjectFormValues>;
    draftId?: string;
    /** Shown above the form (AI notices, attached documents). */
    header?: ReactNode;
    cancelHref?: string;
    /** Existing contacts (edit mode), listed read only above new ones. */
    existingContacts?: { id: string; name: string; email: string | null; role: string | null }[];
    /** Keeps an unsaved draft on this device under this key (new projects only). */
    autosaveKey?: string;
    /** Restore the saved draft straight away (arrived from "Continue your draft"). */
    resumeDraft?: boolean;
};

const Section = ({ id, title, description, children }: { id?: string; title: string; description?: string; children: ReactNode }) => (
    <section
        id={id}
        className="grid scroll-mt-24 grid-cols-1 gap-x-10 gap-y-5 border-t border-secondary py-8 first:border-t-0 first:pt-0 lg:grid-cols-[240px_1fr]"
    >
        <div>
            <h2 className="font-display text-md font-semibold text-primary">{title}</h2>
            {description && <p className="mt-1 text-sm text-tertiary">{description}</p>}
        </div>
        <div className="flex max-w-2xl flex-col gap-5">{children}</div>
    </section>
);

const AI_HINT = (
    <span className="inline-flex items-center gap-1 text-brand-secondary">
        <Stars02 className="size-3.5" /> Drafted from your documents. Check it.
    </span>
);

export const ProjectForm = ({
    initial,
    action,
    submitLabel,
    pendingLabel,
    aiFields,
    draftId,
    header,
    cancelHref = "/projects",
    existingContacts = [],
    autosaveKey,
    resumeDraft,
}: Props) => {
    const [values, setValues] = useState<ProjectFormValues>(initial);
    const [newDeliverable, setNewDeliverable] = useState("");
    const [state, formAction, pending] = useFormAction(action);
    const errors = state.fieldErrors ?? {};
    const draft = useDraftAutosave(autosaveKey, values, initial, state);
    useEffect(() => {
        if (resumeDraft && draft.restorable) {
            setValues(draft.restorable.values);
            draft.discard();
        }
    }, [resumeDraft, draft]);

    const set = <K extends keyof ProjectFormValues>(key: K, value: ProjectFormValues[K]) => setValues((v) => ({ ...v, [key]: value }));
    const hint = (key: keyof ProjectFormValues, fallback?: ReactNode) => errors[key] ?? (aiFields?.has(key) ? AI_HINT : fallback);

    const timezones = useMemo(() => {
        const zones = timeZoneList(values.timezone || null);
        return [{ label: "Same as workspace", value: "" }, ...zones.map((z) => ({ label: z.replace(/_/g, " "), value: z }))];
    }, [values.timezone]);

    const payload = JSON.stringify({
        ...values,
        deliverables: values.deliverables.filter((d) => d.trim()),
        contacts: values.kind === "client" ? values.contacts.filter((c) => c.name.trim() || c.email.trim()) : [],
    });

    const addDeliverable = () => {
        const d = newDeliverable.trim();
        if (!d) return;
        set("deliverables", [...values.deliverables, d]);
        setNewDeliverable("");
    };

    return (
        <form
            action={formAction}
            onSubmit={() => {
                draft.markSubmitting();
                draft.clear();
            }}
            className="flex flex-col"
            noValidate
        >
            {draft.leaveDialog}
            <input type="hidden" name="payload" value={payload} />
            {draftId && <input type="hidden" name="draftId" value={draftId} />}

            {header}
            {draft.restorable && (
                <RestoreDraftBanner
                    savedAt={draft.restorable.savedAt}
                    onRestore={() => {
                        setValues(draft.restorable!.values);
                        draft.discard();
                    }}
                    onDiscard={draft.discard}
                />
            )}
            {state.message && (
                <div className="mb-6">
                    <FormAlert>{state.message}</FormAlert>
                </div>
            )}

            <Section title="Basics" description="What the project is called and who it's for.">
                <Input
                    label="Project name"
                    value={values.name}
                    onChange={(v) => set("name", v)}
                    isInvalid={!!errors.name}
                    hint={hint("name")}
                    placeholder="e.g. Website redesign"
                    autoFocus={!values.name}
                />

                <div className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-secondary">Project type</span>
                    <div role="radiogroup" aria-label="Project type" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {(
                            [
                                { value: "client", title: "Client project", description: "Delivered to an external client", icon: Building07 },
                                { value: "internal", title: "Internal project", description: "For your own team or company", icon: Users01 },
                            ] as const
                        ).map((o) => {
                            const selected = values.kind === o.value;
                            return (
                                <button
                                    key={o.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={selected}
                                    onClick={() => set("kind", o.value)}
                                    className={cx(
                                        "flex items-start gap-3 rounded-xl p-4 text-left ring-1 outline-focus-ring transition ring-inset focus-visible:outline-2",
                                        selected ? "bg-brand-primary/40 ring-2 ring-brand" : "ring-secondary hover:bg-primary_hover",
                                    )}
                                >
                                    <span
                                        className={cx(
                                            "flex size-9 shrink-0 items-center justify-center rounded-lg",
                                            selected ? "bg-brand-solid text-white" : "bg-secondary text-fg-quaternary",
                                        )}
                                    >
                                        <o.icon className="size-[18px]" />
                                    </span>
                                    <span>
                                        <span className="block text-sm font-semibold text-primary">{o.title}</span>
                                        <span className="block text-sm text-tertiary">{o.description}</span>
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {values.kind === "client" && (
                    <Input
                        label="Client"
                        value={values.clientName}
                        onChange={(v) => set("clientName", v)}
                        isInvalid={!!errors.clientName}
                        hint={hint("clientName")}
                        placeholder="Company you're delivering to"
                    />
                )}

                <TextArea
                    label="Short description"
                    value={values.description}
                    onChange={(v) => set("description", v)}
                    isInvalid={!!errors.description}
                    hint={hint("description", "Optional. One or two sentences.")}
                    rows={3}
                />
            </Section>

            <Section id="dates" title="Timeline" description="Optional now. Dates let Hourswise track progress and spot delays.">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Input
                        label="Start date"
                        type="date"
                        value={values.startDate}
                        onChange={(v) => set("startDate", v)}
                        isInvalid={!!errors.startDate}
                        hint={hint("startDate")}
                    />
                    <Input
                        label="End date"
                        type="date"
                        value={values.endDate}
                        onChange={(v) => set("endDate", v)}
                        isInvalid={!!errors.endDate}
                        hint={hint("endDate")}
                    />
                </div>
                <NativeSelect label="Time zone" value={values.timezone} onChange={(e) => set("timezone", e.target.value)} options={timezones} />
            </Section>

            <Section id="scope" title="Scope" description="What was agreed. You can fill this in later.">
                <TextArea
                    label="Scope summary"
                    value={values.scopeSummary}
                    onChange={(v) => set("scopeSummary", v)}
                    isInvalid={!!errors.scopeSummary}
                    hint={hint("scopeSummary", "Optional.")}
                    rows={10}
                />

                <div className="flex flex-col gap-2">
                    <span className="text-sm font-medium text-secondary">Deliverables</span>
                    {values.deliverables.length > 0 && (
                        <ul className="flex flex-col divide-y divide-secondary rounded-xl ring-1 ring-secondary">
                            {values.deliverables.map((d, i) => (
                                <li key={`${d}-${i}`} className="flex items-center gap-3 px-3.5 py-2.5 text-sm text-secondary">
                                    <span className="size-1.5 shrink-0 rounded-full bg-brand-solid" />
                                    <span className="flex-1">{d}</span>
                                    <button
                                        type="button"
                                        aria-label={`Remove ${d}`}
                                        onClick={() =>
                                            set(
                                                "deliverables",
                                                values.deliverables.filter((_, j) => j !== i),
                                            )
                                        }
                                        className="rounded p-1 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-tertiary"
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
                            value={newDeliverable}
                            onChange={setNewDeliverable}
                            placeholder="Add a deliverable and press Enter"
                            className="flex-1"
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    e.preventDefault();
                                    addDeliverable();
                                }
                            }}
                        />
                        <Button type="button" color="secondary" size="md" iconLeading={Plus} onClick={addDeliverable}>
                            Add
                        </Button>
                    </div>
                    {aiFields?.has("deliverables") && <p className="text-sm">{AI_HINT}</p>}
                </div>

                <Input
                    label="Budget"
                    value={values.budget}
                    onChange={(v) => set("budget", v)}
                    hint={hint("budget", "Optional. As agreed, e.g. INR 12,00,000 fixed.")}
                />
            </Section>

            {values.kind === "client" && (
                <Section id="contacts" title="Client contacts" description="Who approves work and receives updates. You can add them later.">
                    {existingContacts.length > 0 && (
                        <ul className="flex flex-col divide-y divide-secondary rounded-xl ring-1 ring-secondary">
                            {existingContacts.map((c) => (
                                <li key={c.id} className="px-3.5 py-2.5 text-sm">
                                    <span className="font-medium text-primary">{c.name}</span>
                                    <span className="text-tertiary">{[c.role, c.email].filter(Boolean).map((t) => `  ·  ${t}`)}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                    {values.contacts.map((c, i) => (
                        <div key={i} className="grid grid-cols-1 gap-3 rounded-xl p-4 ring-1 ring-secondary sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
                            <Input
                                label="Name"
                                value={c.name}
                                onChange={(v) =>
                                    set(
                                        "contacts",
                                        values.contacts.map((x, j) => (j === i ? { ...x, name: v } : x)),
                                    )
                                }
                            />
                            <Input
                                label="Email"
                                type="email"
                                value={c.email}
                                onChange={(v) =>
                                    set(
                                        "contacts",
                                        values.contacts.map((x, j) => (j === i ? { ...x, email: v } : x)),
                                    )
                                }
                            />
                            <Input
                                label="Role"
                                value={c.role}
                                placeholder="e.g. Approver"
                                onChange={(v) =>
                                    set(
                                        "contacts",
                                        values.contacts.map((x, j) => (j === i ? { ...x, role: v } : x)),
                                    )
                                }
                            />
                            <button
                                type="button"
                                aria-label="Remove contact"
                                onClick={() =>
                                    set(
                                        "contacts",
                                        values.contacts.filter((_, j) => j !== i),
                                    )
                                }
                                className="flex size-10 items-center justify-center rounded-lg text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-tertiary"
                            >
                                <Trash01 className="size-4" />
                            </button>
                        </div>
                    ))}
                    {errors.contacts && <p className="text-sm text-error-primary">{errors.contacts}</p>}
                    {aiFields?.has("contacts") && values.contacts.length > 0 && <p className="text-sm">{AI_HINT}</p>}
                    <Button
                        type="button"
                        color="secondary"
                        size="md"
                        iconLeading={Plus}
                        className="w-fit"
                        onClick={() => set("contacts", [...values.contacts, { name: "", email: "", role: "" }])}
                    >
                        Add contact
                    </Button>
                </Section>
            )}

            <div className="sticky bottom-0 -mx-4 mt-4 flex items-center justify-between gap-3 border-t border-secondary bg-primary/95 px-4 py-4 backdrop-blur lg:-mx-8 lg:px-8">
                <p className="hidden text-sm text-tertiary sm:block">
                    Only the name {values.kind === "client" ? "and client are" : "is"} required. Everything else can wait.
                </p>
                <div className="flex gap-3">
                    <Button color="secondary" size="md" href={cancelHref}>
                        Cancel
                    </Button>
                    <Button type="submit" size="md" isLoading={pending} showTextWhileLoading>
                        {pending ? pendingLabel : submitLabel}
                    </Button>
                </div>
            </div>
        </form>
    );
};
