"use client";

import { useState, useTransition } from "react";
import { SearchLg } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { staffSetPlanAction } from "@/app/(app)/billing-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { LocalTime } from "@/components/hourswise/local-time";
import { HourswiseLogo } from "@/components/hourswise/logo";
import { PageTitle } from "@/components/hourswise/page-title";
import { DAY_MEDIUM } from "@/lib/dates";
import type { PlanChange, StaffWorkspace } from "@/server/ports";
import { cx } from "@/utils/cx";

const KEYS = ["active_projects", "ai_credits_per_month", "internal_members", "client_users", "storage_gb", "file_size_mb"] as const;
const NAMES: Record<string, string> = {
    active_projects: "Active projects",
    ai_credits_per_month: "AI credits per period",
    internal_members: "Team members",
    client_users: "Client users",
    storage_gb: "Storage (GB)",
    file_size_mb: "Largest file (MB)",
};
const input = "h-10 rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
type Plan = { key: string; name: string; limits: Record<string, number | null> };
/** "plan" keeps the plan's value, "none" lifts the limit, a number sets it. */
type Choice = { mode: "plan" | "none" | "set"; value: string };
const day = (iso: string) => <LocalTime iso={iso} options={DAY_MEDIUM} />;

/** Hourswise admin (Spec D M19.01.S2): Hourswise staff find a workspace, see its usage, and set its plan and overrides with a reason. */
export const StaffAdmin = ({
    workspaces,
    plans,
    query,
    selected,
    history,
    preview = false,
}: {
    workspaces: StaffWorkspace[];
    plans: Plan[];
    query: string;
    selected: string | null;
    history: PlanChange[];
    preview?: boolean;
}) => (
    <div className="min-h-dvh bg-secondary p-4 lg:p-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 rounded-xl border border-secondary bg-primary p-6 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <HourswiseLogo className="h-7" />
                <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-secondary">Hourswise team only</span>
            </div>
            <div>
                <PageTitle>Workspace plans</PageTitle>
                <p className="text-md text-tertiary">
                    Find a workspace, check its usage, and change its plan or limits. Every change needs a reason and is logged.
                </p>
            </div>
            <form className="flex gap-2" action="/hourswise-admin">
                <input
                    className={cx(input, "w-full max-w-md")}
                    name="q"
                    defaultValue={query}
                    placeholder="Workspace name or a member's email"
                    aria-label="Find a workspace"
                />
                <Button type="submit" color="secondary" iconLeading={SearchLg}>
                    Find
                </Button>
            </form>
            {workspaces.length === 0 ? (
                <p className="text-sm text-tertiary">No workspace matches that. Try part of the name or an email.</p>
            ) : (
                <ul className="flex flex-col gap-3" aria-label="Workspaces">
                    {workspaces.map((w) => (
                        <WorkspaceRow
                            key={w.id}
                            w={w}
                            plans={plans}
                            open={selected === w.id}
                            query={query}
                            history={selected === w.id ? history : []}
                            preview={preview}
                        />
                    ))}
                </ul>
            )}
        </div>
    </div>
);

const WorkspaceRow = ({
    w,
    plans,
    open,
    query,
    history,
    preview,
}: {
    w: StaffWorkspace;
    plans: Plan[];
    open: boolean;
    query: string;
    history: PlanChange[];
    preview: boolean;
}) => {
    const plan = plans.find((p) => p.key === w.planKey);
    const limitFor = (k: string) => (k in w.overrides ? w.overrides[k] : (plan?.limits[k] ?? null));
    return (
        <li className="flex flex-col gap-3 rounded-xl border border-secondary p-4">
            <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1">
                    <span className="font-semibold text-primary">{w.name}</span>
                    {w.deleted && <span className="ml-2 text-xs font-medium text-error-primary">Deleted</span>}
                    <span className="block text-xs text-tertiary">
                        {plan?.name ?? w.planKey} plan{Object.keys(w.overrides).length ? " with overrides" : ""}, created {day(w.createdAt)}
                    </span>
                </span>
                <Button
                    size="sm"
                    color={open ? "tertiary" : "secondary"}
                    href={open ? `/hourswise-admin?q=${encodeURIComponent(query)}` : `/hourswise-admin?q=${encodeURIComponent(query)}&w=${w.id}`}
                >
                    {open ? "Close" : "Change plan"}
                </Button>
            </div>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label={`Usage of ${w.name}`}>
                {KEYS.filter((k) => k !== "file_size_mb").map((k) => {
                    const lim = limitFor(k);
                    return (
                        <li key={k} className="flex flex-col rounded-lg bg-secondary px-3 py-2">
                            <span className="text-xs text-tertiary">{NAMES[k]}</span>
                            <span className="text-sm font-semibold text-primary">
                                {Math.round((w.usage[k] ?? 0) * 1000) / 1000} of {lim ?? "no limit"}
                            </span>
                        </li>
                    );
                })}
            </ul>
            {open && <PlanEditor w={w} plans={plans} history={history} preview={preview} />}
        </li>
    );
};

const PlanEditor = ({ w, plans, history, preview }: { w: StaffWorkspace; plans: Plan[]; history: PlanChange[]; preview: boolean }) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [planKey, setPlanKey] = useState(w.planKey);
    const [reason, setReason] = useState("");
    const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
    const [choices, setChoices] = useState<Record<string, Choice>>(() =>
        Object.fromEntries(
            KEYS.map((k) => [
                k,
                k in w.overrides
                    ? w.overrides[k] === null
                        ? { mode: "none", value: "" }
                        : { mode: "set", value: String(w.overrides[k]) }
                    : { mode: "plan", value: "" },
            ]),
        ),
    );
    const plan = plans.find((p) => p.key === planKey);
    const save = () =>
        start(async () => {
            const overrides: Record<string, number | null> = {};
            for (const k of KEYS) {
                const c = choices[k];
                if (c.mode === "none") overrides[k] = null;
                if (c.mode === "set") {
                    const n = Number(c.value);
                    if (c.value.trim() === "" || !Number.isFinite(n) || n < 0)
                        return setNotice({ ok: false, message: `${NAMES[k]} must be a number, 0 or more.` });
                    overrides[k] = n;
                }
            }
            if (!reason.trim()) return setNotice({ ok: false, message: "Say why you are changing the plan." });
            if (preview) return setNotice({ ok: true, message: "Preview only: nothing is saved." });
            const r = await staffSetPlanAction(w.id, { planKey, overrides, reason }).catch(() => ({
                ok: false,
                message: "We couldn't reach Hourswise. Try again.",
            }));
            setNotice(r);
            if (r.ok) (setReason(""), router.refresh());
        });
    return (
        <div className="flex flex-col gap-4 border-t border-secondary pt-4" aria-label="Change plan">
            {notice && <FormAlert tone={notice.ok ? "success" : "error"}>{notice.message}</FormAlert>}
            <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                Plan
                <select className={cx(input, "w-fit")} value={planKey} onChange={(e) => setPlanKey(e.target.value)}>
                    {plans.map((p) => (
                        <option key={p.key} value={p.key}>
                            {p.name}
                        </option>
                    ))}
                </select>
            </label>
            <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium text-secondary">Limits for this workspace</legend>
                {KEYS.map((k) => {
                    const c = choices[k];
                    const set = (next: Partial<Choice>) => setChoices({ ...choices, [k]: { ...c, ...next } });
                    return (
                        <div key={k} className="flex flex-wrap items-center gap-3 text-sm">
                            <span className="w-44 text-primary">{NAMES[k]}</span>
                            <select
                                className={input}
                                aria-label={`${NAMES[k]} setting`}
                                value={c.mode}
                                onChange={(e) => set({ mode: e.target.value as Choice["mode"] })}
                            >
                                <option value="plan">Plan value ({plan?.limits[k] ?? "no limit"})</option>
                                <option value="set">Set a number</option>
                                <option value="none">No limit</option>
                            </select>
                            {c.mode === "set" && (
                                <input
                                    className={cx(input, "w-28")}
                                    inputMode="decimal"
                                    aria-label={NAMES[k]}
                                    value={c.value}
                                    onChange={(e) => set({ value: e.target.value })}
                                />
                            )}
                        </div>
                    );
                })}
            </fieldset>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                Reason (shown to the workspace&apos;s Admins)
                <input
                    className={cx(input, "max-w-xl")}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="For example, early tester: 500 AI credits for the pilot"
                />
            </label>
            <Button className="w-fit" isLoading={busy} onClick={save}>
                Save and log
            </Button>
            <div className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold text-secondary">History</h3>
                {history.length === 0 ? (
                    <p className="text-sm text-tertiary">No changes yet.</p>
                ) : (
                    <ul className="flex flex-col gap-1.5">
                        {history.map((h) => (
                            <li key={h.id} className="text-sm text-secondary">
                                {day(h.at)}: {h.oldPlan} to {h.newPlan},{" "}
                                {Object.entries(h.newOverrides)
                                    .map(([k, v]) => `${NAMES[k] ?? k} ${v ?? "no limit"}`)
                                    .join(", ") || "no overrides"}
                                . {h.reason} <span className="text-xs text-tertiary">({h.by ?? "staff"})</span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
};
