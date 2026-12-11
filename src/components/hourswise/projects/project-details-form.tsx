"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
    archiveAction,
    deleteProjectAction,
    saveDetailsAction,
    saveHealthSettingsAction,
    setBudgetVisibilityAction,
    setClientStatusHiddenAction,
} from "@/app/(app)/projects/[id]/edit/actions";
import { Button } from "@/components/base/buttons/button";
import { Toggle } from "@/components/base/toggle/toggle";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { DecisionDialog, type PendingDecision } from "@/components/hourswise/plan/plan-dialogs";
import { DetailsFields, type DetailsValues } from "@/components/hourswise/projects/details-fields";
import type { HealthSettings } from "@/server/domain/health";
import { BUDGET_VISIBILITY, BUDGET_VISIBILITY_LABELS, type BudgetVisibility } from "@/server/domain/project";

const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };

/** Edit details after creation (M05.09): the same fields as the Details step. New dates after a baseline ask how to handle it. */
export const ProjectDetailsForm = ({
    projectId,
    kind,
    clientName,
    initial,
    workingHours,
    otherProjectNames,
    clientPeople = [],
    preview = false,
    showBudget = true,
}: {
    showBudget?: boolean;
    projectId: string;
    kind: "client" | "internal";
    clientName: string | null;
    initial: DetailsValues;
    workingHours: { start: string; end: string };
    otherProjectNames: string[];
    clientPeople?: { userId: string; name: string }[];
    preview?: boolean;
}) => {
    const router = useRouter();
    const [values, setValues] = useState<DetailsValues>(initial);
    const [error, setError] = useState<string | null>(null);
    const [fieldErrors, setFieldErrors] = useState<Record<string, string> | undefined>();
    const [decision, setDecision] = useState<PendingDecision | null>(null);
    const [pending, start] = useTransition();

    const send = async (d: unknown = null): Promise<string | null> => {
        const r = await saveDetailsAction(projectId, values, d).catch(() => unreachable);
        if (r.ok) {
            setDecision(null);
            router.push(`/projects/${projectId}?updated=1`);
            return null;
        }
        if ("needsDecision" in r) {
            setDecision({ ...r.needsDecision, retry: (x) => send(x) });
            return null;
        }
        setFieldErrors("fieldErrors" in r ? r.fieldErrors : undefined);
        return r.message;
    };

    return (
        <form
            className="flex flex-col gap-6"
            noValidate
            onSubmit={(e) => {
                e.preventDefault();
                if (preview) return setError("This is a preview. Nothing is saved.");
                start(async () => setError(await send()));
            }}
        >
            {error && <FormAlert>{error}</FormAlert>}
            <DetailsFields
                values={values}
                onChange={(key, v) => setValues((cur) => ({ ...cur, [key]: v }))}
                kind={kind}
                errors={fieldErrors}
                workingHours={workingHours}
                otherProjectNames={otherProjectNames}
                clientName={clientName}
                showBudget={showBudget}
            />
            <div className="flex justify-end gap-3 border-t border-secondary pt-6">
                <Button color="secondary" href={`/projects/${projectId}`}>
                    Cancel
                </Button>
                <Button type="submit" isDisabled={pending}>
                    {pending ? "Saving" : "Save changes"}
                </Button>
            </div>
            <DecisionDialog pending={decision} clientPeople={clientPeople} projectKind={kind} onClose={() => setDecision(null)} />
        </form>
    );
};

const Section = ({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) => (
    <section id={id} className="hw-rise scroll-mt-24 rounded-xl border border-secondary p-5">
        <h2 className="font-display text-md font-semibold text-primary">{title}</h2>
        <p className="mb-4 text-sm text-tertiary">{description}</p>
        {children}
    </section>
);

/** Health thresholds are project settings (M05.05). */
export const HealthSettingsForm = ({ projectId, initial, preview = false }: { projectId: string; initial: HealthSettings; preview?: boolean }) => {
    const [v, setV] = useState(initial);
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const rows: { key: keyof HealthSettings; label: string; unit: string; min: number; max: number }[] = [
        { key: "endSlipDays", label: "Off track when the forecast end is later than the agreed end by more than", unit: "working days", min: 0, max: 120 },
        { key: "progressGapPoints", label: "At risk when planned complete is ahead of actual by more than", unit: "points", min: 1, max: 100 },
        { key: "stalePercent", label: "At risk when more of the tasks in progress than this are stale", unit: "%", min: 1, max: 100 },
        { key: "redBlockerDays", label: "A blocker turns red after it has been open more than", unit: "working days", min: 0, max: 60 },
        { key: "staleDays", label: "A task in progress is stale after no update for", unit: "working days", min: 1, max: 30 },
        { key: "notStartedDays", label: "A task not started is flagged this long after its start date", unit: "working days", min: 1, max: 30 },
    ];
    return (
        <Section
            id="health"
            title="Health rules"
            description="When this project shows At risk or Off track. The PM can't set health by hand; these thresholds decide it."
        >
            {msg && (
                <div className="mb-3">
                    <FormAlert tone={msg.tone}>{msg.text}</FormAlert>
                </div>
            )}
            <div className="flex flex-col gap-3">
                {rows.map((r) => (
                    <label key={r.key} className="flex flex-wrap items-center gap-3 text-sm text-secondary">
                        <span className="min-w-0 flex-1">{r.label}</span>
                        <input
                            type="number"
                            min={r.min}
                            max={r.max}
                            value={v[r.key]}
                            onChange={(e) => setV((c) => ({ ...c, [r.key]: Number(e.target.value) }))}
                            className="h-9 w-20 rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                        />
                        <span className="w-24 text-tertiary">{r.unit}</span>
                    </label>
                ))}
            </div>
            <div className="mt-4 flex justify-end">
                <Button
                    size="sm"
                    color="secondary"
                    isLoading={pending}
                    onClick={() =>
                        start(async () => {
                            if (preview) return setMsg({ tone: "error", text: "This is a preview. Nothing is saved." });
                            const r = await saveHealthSettingsAction(projectId, v).catch(() => unreachable);
                            setMsg(
                                r.ok ? { tone: "success", text: "Health rules saved." } : { tone: "error", text: "message" in r ? r.message : "Try again." },
                            );
                        })
                    }
                >
                    Save health rules
                </Button>
            </div>
        </Section>
    );
};

/** M14.02: whether client users see the project's status in the portal. Hidden, they see what's planned and done only. */
export const ClientStatusForm = ({ projectId, hidden, preview = false }: { projectId: string; hidden: boolean; preview?: boolean }) => {
    const [v, setV] = useState(!hidden);
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    return (
        <Section
            id="client-portal"
            title="Client portal"
            description="Client users see a simple status (On track, Needs attention, Delayed) with the reasons in plain words. Turn it off to show only what's planned and done."
        >
            {msg && (
                <div className="mb-3">
                    <FormAlert tone={msg.tone}>{msg.text}</FormAlert>
                </div>
            )}
            <Toggle
                label="Show the project status to the client"
                isSelected={v}
                isDisabled={pending}
                onChange={(show) =>
                    start(async () => {
                        if (preview) return setMsg({ tone: "error", text: "This is a preview. Nothing is saved." });
                        const r = await setClientStatusHiddenAction(projectId, !show).catch(() => unreachable);
                        if (r.ok) setV(show);
                        setMsg(
                            r.ok
                                ? { tone: "success", text: show ? "Clients see the status again." : "The status is hidden from clients." }
                                : { tone: "error", text: "message" in r ? r.message : "Try again." },
                        );
                    })
                }
            />
        </Section>
    );
};

/** Who sees this project's budget (8 Dec 2026). Only people who already see it can change it. */
export const BudgetAccessForm = ({
    projectId,
    value,
    workspaceDefault,
    preview = false,
}: {
    projectId: string;
    value: BudgetVisibility | null;
    workspaceDefault: BudgetVisibility;
    preview?: boolean;
}) => {
    const [v, setV] = useState<string>(value ?? "");
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const shown = (v || workspaceDefault) as BudgetVisibility;
    return (
        <Section
            id="budget-access"
            title="Who sees the budget"
            description="Admins and Leadership always see it. Client users never do. This also decides who sees restricted documents."
        >
            {msg && (
                <div className="mb-3">
                    <FormAlert tone={msg.tone}>{msg.text}</FormAlert>
                </div>
            )}
            <div className="flex flex-wrap items-end gap-3">
                <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">On this project</span>
                    <select
                        value={v}
                        onChange={(e) => setV(e.target.value)}
                        className="h-10 rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                    >
                        <option value="">Workspace default ({BUDGET_VISIBILITY_LABELS[workspaceDefault].label})</option>
                        {BUDGET_VISIBILITY.map((k) => (
                            <option key={k} value={k}>
                                {BUDGET_VISIBILITY_LABELS[k].label}
                            </option>
                        ))}
                    </select>
                </label>
                <Button
                    size="md"
                    color="secondary"
                    isLoading={pending}
                    onClick={() =>
                        start(async () => {
                            if (preview) return setMsg({ tone: "error", text: "This is a preview. Nothing is saved." });
                            const r = await setBudgetVisibilityAction(projectId, v || null).catch(() => unreachable);
                            setMsg(r.ok ? { tone: "success", text: "Saved." } : { tone: "error", text: "message" in r ? r.message : "Try again." });
                        })
                    }
                >
                    Save
                </Button>
            </div>
            <p className="mt-2 text-sm text-tertiary">{BUDGET_VISIBILITY_LABELS[shown].hint}</p>
        </Section>
    );
};

/** Archive, restore and delete (M05.10). PMs and Admins only. */
export const DangerZone = ({
    projectId,
    projectName,
    archived,
    preview = false,
}: {
    projectId: string;
    projectName: string;
    archived: boolean;
    preview?: boolean;
}) => {
    const router = useRouter();
    const [error, setError] = useState<string | null>(null);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [confirmArchive, setConfirmArchive] = useState(false);
    const [typed, setTyped] = useState("");
    const [pending, start] = useTransition();

    const archive = (restore: boolean) =>
        start(async () => {
            setError(null);
            if (preview) return setError("This is a preview. Nothing is saved.");
            const r = await archiveAction(projectId, restore).catch(() => unreachable);
            if (!r.ok) return setError("message" in r ? r.message : "Try again.");
            setConfirmArchive(false);
            router.push(restore ? `/projects/${projectId}?restored=1` : "/projects?tab=archived");
        });
    const remove = () =>
        start(async () => {
            setError(null);
            if (preview) return setError("This is a preview. Nothing is saved.");
            const r = await deleteProjectAction(projectId, typed).catch(() => unreachable);
            if (!r.ok) return setError("message" in r ? r.message : "Try again.");
            router.push("/projects?deleted=1");
        });

    return (
        <Section
            id="danger"
            title="Archive or delete"
            description="Finished projects go through closure once it is available. Archive pauses a project; delete removes one made by mistake."
        >
            {error && !confirmDelete && (
                <div className="mb-3">
                    <FormAlert>{error}</FormAlert>
                </div>
            )}
            <div className="flex flex-col divide-y divide-secondary">
                <div className="flex flex-wrap items-center gap-3 py-3 first:pt-0">
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-primary">{archived ? "Restore this project" : "Archive this project"}</p>
                        <p className="text-sm text-tertiary">
                            {archived
                                ? "It becomes active again and editable. Archived projects still count toward your plan's project limit."
                                : "It becomes read only and moves to the Archived tab. Client users can still read it. You can restore it any time."}
                        </p>
                    </div>
                    <Button
                        size="sm"
                        color="secondary"
                        isLoading={pending && !confirmDelete}
                        onClick={() => (archived ? archive(true) : setConfirmArchive(true))}
                    >
                        {archived ? "Restore" : "Archive"}
                    </Button>
                </div>
                <div className="flex flex-wrap items-center gap-3 py-3 last:pb-0">
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-primary">Delete this project</p>
                        <p className="text-sm text-tertiary">
                            It disappears for everyone, including client users. An Admin can restore it for 30 days, then it is removed for good.
                        </p>
                    </div>
                    <Button size="sm" color="primary-destructive" onClick={() => setConfirmDelete(true)}>
                        Delete
                    </Button>
                </div>
            </div>

            <Sheet
                open={confirmArchive}
                onClose={() => setConfirmArchive(false)}
                title={`Archive ${projectName}?`}
                description="Nobody can change it while it is archived. Client users keep read access. You can restore it from the Archived tab."
                actions={
                    <>
                        <Button color="secondary" onClick={() => setConfirmArchive(false)}>
                            Cancel
                        </Button>
                        <Button isLoading={pending} onClick={() => archive(false)}>
                            Archive
                        </Button>
                    </>
                }
            >
                {error && <FormAlert>{error}</FormAlert>}
            </Sheet>

            <Sheet
                open={confirmDelete}
                onClose={() => {
                    setConfirmDelete(false);
                    setTyped("");
                    setError(null);
                }}
                title={`Delete ${projectName}?`}
                description="It disappears for everyone, including client users. An Admin can restore it for 30 days."
                actions={
                    <>
                        <Button color="secondary" onClick={() => setConfirmDelete(false)}>
                            Cancel
                        </Button>
                        <Button color="primary-destructive" isDisabled={typed.trim() !== projectName.trim()} isLoading={pending} onClick={remove}>
                            Delete project
                        </Button>
                    </>
                }
            >
                {error && <FormAlert>{error}</FormAlert>}
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">
                        Type <span className="font-semibold text-primary">{projectName}</span> to confirm
                    </span>
                    <input
                        value={typed}
                        autoFocus
                        onChange={(e) => setTyped(e.target.value)}
                        aria-label="Type the project name to confirm"
                        className="h-10 rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                    />
                </label>
            </Sheet>
        </Section>
    );
};
