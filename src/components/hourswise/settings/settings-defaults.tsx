"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, Download01, Plus, Stars02, Trash01 } from "@untitledui/icons";
import {
    deleteWorkspaceAction,
    exportWorkspaceAction,
    saveCheckInsAction,
    saveGovernanceAction,
    saveProjectPolicyAction,
    setAiAction,
} from "@/app/(app)/settings/actions";
import { Dialog, Modal, ModalOverlay } from "@/components/application/modals/modal";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { NativeSelect } from "@/components/base/select/select-native";
import { Toggle } from "@/components/base/toggle/toggle";
import { FormAlert } from "@/components/hourswise/forms";
import { Choice, DAYS, DayPicker, FieldError, SaveBar, Section, timeOptions, useTabForm } from "@/components/hourswise/settings/settings-kit";
import { PLAN_CHANGE_LABELS } from "@/server/domain/company";
import { BUDGET_VISIBILITY, BUDGET_VISIBILITY_LABELS } from "@/server/domain/project";
import { cx } from "@/utils/cx";

/** Check-ins, Governance, AI, Projects, Plan and usage, Danger zone tabs (Spec A, M02.03 to M02.07). */

/* -------------------------------- Check-ins -------------------------------- */

export type CheckInValues = {
    enabled: boolean;
    sendTime: string;
    days: string[];
    reminderHours: number;
    questions: { id: string; text: string; blocker: boolean }[];
};

export const CheckInsTab = ({ initial }: { initial: CheckInValues }) => {
    const form = useTabForm("check-ins", initial, (v) => saveCheckInsAction(v));
    const v = form.value;
    const setQ = (i: number, text: string) => form.set((x) => ({ ...x, questions: x.questions.map((q, j) => (j === i ? { ...q, text } : q)) }));
    const move = (i: number, d: -1 | 1) =>
        form.set((x) => {
            const qs = [...x.questions];
            const [q] = qs.splice(i, 1);
            qs.splice(i + d, 0, q);
            return { ...x, questions: qs };
        });

    return (
        <Section title="Check-in defaults" description="Every new project starts with these. PMs can change them per project.">
            <Toggle
                label="Check-ins on by default"
                hint="Team Members get a short daily check-in from a link."
                isSelected={v.enabled}
                onChange={(enabled) => form.set((x) => ({ ...x, enabled }))}
            />
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <NativeSelect
                    label="Send time"
                    hint="In each person's own time zone"
                    value={v.sendTime}
                    onChange={(e) => form.set((x) => ({ ...x, sendTime: e.target.value }))}
                    options={timeOptions(v.sendTime)}
                />
                <div className="flex flex-col gap-1.5">
                    <NativeSelect
                        label="Remind after"
                        value={String(v.reminderHours)}
                        onChange={(e) => form.set((x) => ({ ...x, reminderHours: Number(e.target.value) }))}
                        options={[1, 2, 3, 4, 6, 8, 12, 24].map((h) => ({ value: String(h), label: `${h} ${h === 1 ? "hour" : "hours"}` }))}
                    />
                </div>
            </div>
            <DayPicker label="Days" value={v.days} onChange={(days) => form.set((x) => ({ ...x, days }))} />
            <div className="flex flex-col gap-3">
                <span className="text-sm font-medium text-secondary">Questions (up to 5)</span>
                {v.questions.map((q, i) => (
                    <div key={q.id} className="flex items-start gap-2">
                        <div className="flex-1">
                            <Input
                                value={q.text}
                                onChange={(t) => setQ(i, t)}
                                aria-label={`Question ${i + 1}`}
                                isInvalid={!q.text.trim()}
                                hint={q.blocker ? "Blockers feed the blockers list, so this question stays." : undefined}
                            />
                        </div>
                        <button
                            aria-label="Move up"
                            disabled={i === 0}
                            onClick={() => move(i, -1)}
                            className="mt-2 rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover disabled:opacity-30"
                        >
                            <ArrowUp className="size-4" />
                        </button>
                        <button
                            aria-label="Move down"
                            disabled={i === v.questions.length - 1}
                            onClick={() => move(i, 1)}
                            className="mt-2 rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover disabled:opacity-30"
                        >
                            <ArrowDown className="size-4" />
                        </button>
                        <button
                            aria-label={q.blocker ? "The blocker question can't be removed" : "Remove question"}
                            disabled={q.blocker}
                            onClick={() => form.set((x) => ({ ...x, questions: x.questions.filter((_, j) => j !== i) }))}
                            className="mt-2 rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-error-primary disabled:opacity-30"
                        >
                            <Trash01 className="size-4" />
                        </button>
                    </div>
                ))}
                {v.questions.length < 5 && (
                    <Button
                        size="sm"
                        color="link-color"
                        iconLeading={Plus}
                        className="self-start"
                        onClick={() => form.set((x) => ({ ...x, questions: [...x.questions, { id: `q${Date.now()}`, text: "", blocker: false }] }))}
                    >
                        Add question
                    </Button>
                )}
                <FieldError message={form.errors.questions} />
            </div>
            <SaveBar
                dirty={form.dirty && v.days.length > 0 && v.questions.every((q) => q.text.trim())}
                pending={form.pending}
                outcome={form.outcome}
                onSave={form.submit}
                onReset={form.reset}
            />
        </Section>
    );
};

/* -------------------------------- Governance -------------------------------- */

type Digest = { mode: "off" | "daily" | "weekly"; day: string };
export type GovernanceValues = {
    digests: { teamMembers: Digest; clientProjectMembers: Digest; leadership: Digest; clientExecutives: Digest };
    escalationDays: number;
    escalateOnlyBlocking?: boolean;
    reminders?: { beforeDays: number; onDue: boolean; overdue: boolean };
    planChanges: "pm_decides" | "change_request" | "inform_only";
    budgetVisibility: "admins" | "pms" | "team";
};

const AUDIENCES: { key: keyof GovernanceValues["digests"]; label: string; hint?: string }[] = [
    { key: "teamMembers", label: "Team Members" },
    { key: "clientProjectMembers", label: "Client Project Members" },
    { key: "leadership", label: "Internal Leadership" },
    { key: "clientExecutives", label: "Client Executives", hint: "Off means they hear only escalations." },
];

export const GovernanceTab = ({ initial }: { initial: GovernanceValues }) => {
    const form = useTabForm("governance", initial, (v) => saveGovernanceAction(v));
    const v = form.value;
    const setDigest = (k: keyof GovernanceValues["digests"], d: Partial<Digest>) =>
        form.set((x) => ({ ...x, digests: { ...x.digests, [k]: { ...x.digests[k], ...d } } }));

    return (
        <Section
            title="Governance defaults"
            description="How every project keeps clients and leadership informed. A PM can change any of these for their project; everything else follows this page."
        >
            <div className="divide-y divide-secondary rounded-xl border border-secondary">
                {AUDIENCES.map((a) => (
                    <div key={a.key} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                        <div className="flex-1">
                            <p className="text-sm font-medium text-primary">{a.label}</p>
                            {a.hint && <p className="text-sm text-tertiary">{a.hint}</p>}
                        </div>
                        <div className="flex gap-1 rounded-lg bg-secondary p-1" role="radiogroup" aria-label={`${a.label} digest`}>
                            {(["off", "daily", "weekly"] as const).map((m) => (
                                <button
                                    key={m}
                                    role="radio"
                                    aria-checked={v.digests[a.key].mode === m}
                                    onClick={() => setDigest(a.key, { mode: m })}
                                    className={cx(
                                        "rounded-md px-3 py-1.5 text-sm font-semibold capitalize transition",
                                        v.digests[a.key].mode === m
                                            ? "bg-primary text-primary shadow-xs ring-1 ring-secondary"
                                            : "text-tertiary hover:text-secondary",
                                    )}
                                >
                                    {m === "off" ? "Off" : m === "daily" ? "Daily" : "Weekly"}
                                </button>
                            ))}
                        </div>
                        <div className="w-40">
                            {v.digests[a.key].mode === "weekly" && (
                                <NativeSelect
                                    aria-label={`${a.label} digest day`}
                                    value={v.digests[a.key].day}
                                    onChange={(e) => setDigest(a.key, { day: e.target.value })}
                                    options={DAYS.map((d) => ({ value: d.id, label: d.long }))}
                                />
                            )}
                        </div>
                    </div>
                ))}
            </div>
            <div className="max-w-xs">
                <NativeSelect
                    label="Escalation threshold"
                    hint="Working days a client action may be overdue before the PM is prompted"
                    value={String(v.escalationDays)}
                    onChange={(e) => form.set((x) => ({ ...x, escalationDays: Number(e.target.value) }))}
                    options={[1, 2, 3, 4, 5, 7, 10, 15].map((d) => ({ value: String(d), label: `${d} working ${d === 1 ? "day" : "days"}` }))}
                />
            </div>
            <Toggle
                label="Prompt escalation only when it holds up work"
                hint="Executives hear about overdue client actions linked to a blocker. PMs can still escalate anything overdue by hand."
                isSelected={v.escalateOnlyBlocking ?? true}
                onChange={(on) => form.set((x) => ({ ...x, escalateOnlyBlocking: on }))}
            />
            <div className="flex flex-col gap-3 rounded-xl border border-secondary p-4">
                <p className="text-sm font-medium text-primary">Client reminders</p>
                <p className="text-sm text-tertiary">Emails to the client user who owns an action, at the start of their working day.</p>
                <div className="max-w-xs">
                    <NativeSelect
                        label="Before it is due"
                        value={String((v.reminders ?? { beforeDays: 1 }).beforeDays)}
                        onChange={(e) =>
                            form.set((x) => ({
                                ...x,
                                reminders: { ...(x.reminders ?? { beforeDays: 1, onDue: true, overdue: true }), beforeDays: Number(e.target.value) },
                            }))
                        }
                        options={[0, 1, 2, 3, 5].map((d) => ({
                            value: String(d),
                            label: d === 0 ? "No reminder" : `${d} working ${d === 1 ? "day" : "days"} before`,
                        }))}
                    />
                </div>
                <Toggle
                    label="On the due date"
                    isSelected={(v.reminders ?? { onDue: true }).onDue}
                    onChange={(onDue) => form.set((x) => ({ ...x, reminders: { ...(x.reminders ?? { beforeDays: 1, onDue: true, overdue: true }), onDue } }))}
                />
                <Toggle
                    label="Once when it becomes overdue"
                    isSelected={(v.reminders ?? { overdue: true }).overdue}
                    onChange={(overdue) =>
                        form.set((x) => ({ ...x, reminders: { ...(x.reminders ?? { beforeDays: 1, onDue: true, overdue: true }), overdue } }))
                    }
                />
            </div>
            <div className="max-w-md">
                <NativeSelect
                    label="Client approval for plan changes"
                    hint={PLAN_CHANGE_LABELS[v.planChanges ?? "pm_decides"].hint + " PMs can override it per project."}
                    value={v.planChanges ?? "pm_decides"}
                    onChange={(e) => form.set((x) => ({ ...x, planChanges: e.target.value as GovernanceValues["planChanges"] }))}
                    options={(Object.keys(PLAN_CHANGE_LABELS) as GovernanceValues["planChanges"][]).map((k) => ({
                        value: k,
                        label: PLAN_CHANGE_LABELS[k].label,
                    }))}
                />
            </div>
            <div className="max-w-md">
                <NativeSelect
                    label="Who sees project budgets"
                    hint={
                        BUDGET_VISIBILITY_LABELS[v.budgetVisibility ?? "admins"].hint +
                        " Admins and Leadership always do; client users never do. PMs can tighten or widen it per project."
                    }
                    value={v.budgetVisibility ?? "admins"}
                    onChange={(e) => form.set((x) => ({ ...x, budgetVisibility: e.target.value as GovernanceValues["budgetVisibility"] }))}
                    options={BUDGET_VISIBILITY.map((k) => ({ value: k, label: BUDGET_VISIBILITY_LABELS[k].label }))}
                />
            </div>
            <SaveBar dirty={form.dirty} pending={form.pending} outcome={form.outcome} onSave={form.submit} onReset={form.reset} />
        </Section>
    );
};

/* ------------------------------------ AI ------------------------------------ */

const FEATURE_NAMES: Record<string, string> = {
    project_extraction: "Reading project documents",
    plan_draft: "Drafting plans",
    fill_from_website: "Fill from website",
    workspace_settings: "Workspace setup",
    home_start_box: "Start box on Home",
};

export const AiTab = ({
    enabled,
    usedCredits,
    limit,
    topFeatures,
}: {
    enabled: boolean;
    usedCredits: number;
    limit: number | null;
    topFeatures: { feature: string; credits: number; runs: number }[];
}) => {
    const [on, setOn] = useState(enabled);
    const [confirm, setConfirm] = useState(false);
    const [pending, start] = useTransition();
    const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

    const apply = (value: boolean) =>
        start(async () => {
            const r = await setAiAction(value).catch(() => ({ ok: false as const, message: "We couldn't reach Hourswise. Try again." }));
            if (r.ok) setOn(value);
            setMessage(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.message });
            setConfirm(false);
        });

    return (
        <div className="flex flex-col gap-6">
            <Section title="AI features" description="When AI is off, no AI is used anywhere in this workspace, and everything keeps working manually.">
                <Toggle
                    label={on ? "AI is on" : "AI is off"}
                    hint={on ? "AI drafts and suggests; people review and decide." : "People see AI actions as off, with Ask your Admin."}
                    isSelected={on}
                    isDisabled={pending}
                    onChange={(value) => (value ? apply(true) : setConfirm(true))}
                />
                {message && <FormAlert tone={message.ok ? "success" : "error"}>{message.text}</FormAlert>}
            </Section>
            <Section title="Usage this month">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="rounded-xl bg-secondary p-4">
                        <p className="text-sm text-tertiary">AI credits used</p>
                        <p className="font-display text-display-xs font-semibold text-primary">{usedCredits.toFixed(usedCredits % 1 ? 2 : 0)}</p>
                    </div>
                    <div className="rounded-xl bg-secondary p-4">
                        <p className="text-sm text-tertiary">Remaining</p>
                        <p className="font-display text-display-xs font-semibold text-primary">
                            {limit === null ? "No limit" : Math.max(0, limit - usedCredits).toFixed(0)}
                        </p>
                    </div>
                </div>
                <div className="flex flex-col gap-2">
                    <p className="text-sm font-medium text-secondary">Most used</p>
                    {topFeatures.length === 0 ? (
                        <p className="text-sm text-tertiary">No AI used yet this month.</p>
                    ) : (
                        <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                            {topFeatures.map((f) => (
                                <li key={f.feature} className="flex items-center gap-3 px-4 py-3 text-sm">
                                    <Stars02 className="size-4 text-fg-brand-primary" />
                                    <span className="flex-1 text-primary">{FEATURE_NAMES[f.feature] ?? f.feature.replace(/_/g, " ")}</span>
                                    <span className="text-tertiary">
                                        {f.runs} {f.runs === 1 ? "use" : "uses"}, {f.credits.toFixed(f.credits % 1 ? 2 : 0)} credits
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                    <p className="text-xs text-quaternary">Workspace setup and failed AI answers never use credits.</p>
                </div>
            </Section>

            <ModalOverlay isOpen={confirm} onOpenChange={setConfirm} isDismissable>
                <Modal className="max-w-md">
                    <Dialog>
                        <div className="flex w-full flex-col gap-4 rounded-xl bg-primary p-6">
                            <h2 className="font-display text-lg font-semibold text-primary">Turn AI off?</h2>
                            <p className="text-sm text-tertiary">
                                No AI will be used anywhere in this workspace. Every feature keeps working manually: projects, plans and documents are set up by
                                hand. Suggestions people already kept stay.
                            </p>
                            <div className="flex justify-end gap-3">
                                <Button color="secondary" onClick={() => setConfirm(false)}>
                                    Keep AI on
                                </Button>
                                <Button color="primary-destructive" onClick={() => apply(false)} isLoading={pending} showTextWhileLoading>
                                    Turn AI off
                                </Button>
                            </div>
                        </div>
                    </Dialog>
                </Modal>
            </ModalOverlay>
        </div>
    );
};

/* --------------------------------- Projects --------------------------------- */

export type ProjectPolicyValues = {
    whoCanCreate: "all" | "chosen";
    creators: string[];
    documentVisibility: "internal" | "client";
    uploaders: "pms_and_members" | "pms_only";
};

export const ProjectsTab = ({ initial, members }: { initial: ProjectPolicyValues; members: { userId: string; name: string; role: string }[] }) => {
    const form = useTabForm("projects", initial, (v) => saveProjectPolicyAction(v));
    const v = form.value;
    const choosable = members.filter((m) => m.role === "member");

    return (
        <div className="flex flex-col gap-6">
            <Section title="Who can create projects" description="Internal Leadership never creates projects. The plan's active project limit still applies.">
                <Choice
                    label="Who can create projects"
                    value={v.whoCanCreate}
                    onChange={(whoCanCreate) => form.set((x) => ({ ...x, whoCanCreate }))}
                    options={[
                        { value: "all", label: "All internal members", hint: "Admins and Team Members" },
                        { value: "chosen", label: "Admins and chosen people only" },
                    ]}
                />
                {v.whoCanCreate === "chosen" && (
                    <fieldset className="flex flex-col gap-2 rounded-xl border border-secondary p-4">
                        <legend className="px-1 text-sm font-medium text-secondary">Chosen people</legend>
                        {choosable.length === 0 ? (
                            <p className="text-sm text-tertiary">No Team Members yet. Admins can always create projects.</p>
                        ) : (
                            choosable.map((m) => {
                                const on = v.creators.includes(m.userId);
                                return (
                                    <label key={m.userId} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-primary_hover">
                                        <input
                                            type="checkbox"
                                            checked={on}
                                            onChange={() =>
                                                form.set((x) => ({
                                                    ...x,
                                                    creators: on ? x.creators.filter((id) => id !== m.userId) : [...x.creators, m.userId],
                                                }))
                                            }
                                            className="size-4 accent-[var(--color-brand-600)]"
                                        />
                                        <span className="text-sm text-primary">{m.name}</span>
                                    </label>
                                );
                            })
                        )}
                    </fieldset>
                )}
            </Section>
            <Section title="Documents" description="Defaults for new projects. A PM can change who uploads on their project.">
                <Choice
                    label="Default visibility for new documents"
                    value={v.documentVisibility}
                    onChange={(documentVisibility) => form.set((x) => ({ ...x, documentVisibility }))}
                    options={[
                        { value: "internal", label: "Internal only" },
                        { value: "client", label: "Client visible" },
                    ]}
                />
                <Choice
                    label="Who can upload documents"
                    value={v.uploaders}
                    onChange={(uploaders) => form.set((x) => ({ ...x, uploaders }))}
                    options={[
                        { value: "pms_and_members", label: "PMs and Team Members" },
                        { value: "pms_only", label: "PMs only" },
                    ]}
                />
            </Section>
            <SaveBar dirty={form.dirty} pending={form.pending} outcome={form.outcome} onSave={form.submit} onReset={form.reset} />
        </div>
    );
};

/* ------------------------------ Plan and usage ------------------------------ */

const LIMIT_NAMES: Record<string, string> = {
    active_projects: "Active projects",
    ai_credits_per_month: "AI credits this month",
    internal_seats: "People",
    file_size_mb: "Largest file (MB)",
};

export const PlanTab = ({ plan }: { plan: { planName: string; items: { key: string; limit: number | null; used: number }[] } | null }) => (
    <Section
        title={plan ? `${plan.planName} plan` : "Plan"}
        description="Upgrades and plan changes arrive later. To upgrade now, use Request an upgrade in the Help menu."
    >
        {!plan ? (
            <p className="text-sm text-tertiary">We couldn't load your plan. Refresh to try again.</p>
        ) : (
            <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                {plan.items
                    .filter((i) => LIMIT_NAMES[i.key])
                    .map((i) => {
                        const share = i.limit ? Math.min(1, i.used / i.limit) : 0;
                        return (
                            <li key={i.key} className="flex flex-col gap-2 px-4 py-3">
                                <div className="flex items-center justify-between text-sm">
                                    <span className="text-primary">{LIMIT_NAMES[i.key]}</span>
                                    <span className="text-tertiary">
                                        {i.key === "file_size_mb" ? (i.limit ?? "No limit") : `${Number(i.used.toFixed(2))} of ${i.limit ?? "no limit"}`}
                                    </span>
                                </div>
                                {i.limit !== null && i.key !== "file_size_mb" && (
                                    <div className="h-1.5 overflow-hidden rounded-full bg-tertiary">
                                        <div
                                            className={cx("h-full rounded-full", share >= 1 ? "bg-error-solid" : "bg-brand-solid")}
                                            style={{ width: `${share * 100}%` }}
                                        />
                                    </div>
                                )}
                            </li>
                        );
                    })}
            </ul>
        )}
    </Section>
);

/* -------------------------------- Danger zone -------------------------------- */

export const DangerTab = ({ workspaceName }: { workspaceName: string }) => {
    const [pending, start] = useTransition();
    const [exportState, setExportState] = useState<{ ok: true; url: string; expiresAt: string; emailed: boolean } | { ok: false; message: string } | null>(
        null,
    );
    const [deleting, setDeleting] = useState(false);
    const [typed, setTyped] = useState("");
    const [deleteError, setDeleteError] = useState<string | null>(null);

    return (
        <div className="flex flex-col gap-6">
            <Section
                title="Export workspace"
                description="A ZIP with every project's records as CSV and JSON, and every uploaded file. We email you a download link that works for 24 hours."
            >
                {exportState?.ok ? (
                    <FormAlert
                        tone="success"
                        title="Your export is ready"
                        action={
                            <Button size="sm" iconLeading={Download01} href={exportState.url}>
                                Download ZIP
                            </Button>
                        }
                    >
                        The link works until{" "}
                        {new Date(exportState.expiresAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.
                        {exportState.emailed ? " We've emailed it to you too." : ""}
                    </FormAlert>
                ) : (
                    exportState && <FormAlert>{exportState.message}</FormAlert>
                )}
                <Button
                    size="md"
                    color="secondary"
                    iconLeading={Download01}
                    className="self-start"
                    isLoading={pending && !deleting}
                    showTextWhileLoading
                    onClick={() =>
                        start(async () => {
                            setExportState(
                                await exportWorkspaceAction().catch(() => ({ ok: false as const, message: "We couldn't prepare the export. Try again." })),
                            );
                        })
                    }
                >
                    {pending && !deleting ? "Preparing export" : "Export workspace"}
                </Button>
            </Section>

            <section className="flex hw-rise flex-col gap-4 rounded-xl border border-error_subtle p-5">
                <div className="flex flex-col gap-1">
                    <h2 className="font-display text-md font-semibold text-error-primary">Delete workspace</h2>
                    <p className="text-sm text-tertiary">
                        The workspace locks at once for everyone, members and client users included, and every Admin is emailed. Any Admin can restore it within
                        30 days. After that, everything is removed permanently. Logins and other workspaces are never affected. Export first if you want a copy.
                    </p>
                </div>
                <Button size="md" color="primary-destructive" iconLeading={AlertTriangle} className="self-start" onClick={() => setDeleting(true)}>
                    Delete workspace
                </Button>
            </section>

            <ModalOverlay isOpen={deleting} onOpenChange={setDeleting} isDismissable>
                <Modal className="max-w-md">
                    <Dialog>
                        <div className="flex w-full flex-col gap-4 rounded-xl bg-primary p-6">
                            <h2 className="font-display text-lg font-semibold text-primary">Delete {workspaceName}?</h2>
                            <p className="text-sm text-tertiary">
                                Everyone loses access now. You can restore it within 30 days. Type the workspace name to confirm.
                            </p>
                            <Input
                                label="Workspace name"
                                placeholder={workspaceName}
                                value={typed}
                                onChange={setTyped}
                                isInvalid={Boolean(deleteError)}
                                hint={deleteError ?? undefined}
                            />
                            <div className="flex justify-end gap-3">
                                <Button color="secondary" onClick={() => setDeleting(false)} isDisabled={pending}>
                                    Cancel
                                </Button>
                                <Button
                                    color="primary-destructive"
                                    isDisabled={typed.trim().toLowerCase() !== workspaceName.trim().toLowerCase()}
                                    isLoading={pending}
                                    showTextWhileLoading
                                    onClick={() =>
                                        start(async () => {
                                            const r = await deleteWorkspaceAction(typed);
                                            if (r && !r.ok) setDeleteError(r.message);
                                        })
                                    }
                                >
                                    Delete workspace
                                </Button>
                            </div>
                        </div>
                    </Dialog>
                </Modal>
            </ModalOverlay>
        </div>
    );
};
