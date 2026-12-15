"use client";

import { useState, useTransition } from "react";
import { ArrowLeft, ArrowRight, ClockRewind, Mail01, Minus, Plus } from "@untitledui/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { sendBaselineAction } from "@/app/(app)/coordination-actions";
import { compareBaselinesAction, setPlanChangesAction } from "@/app/(app)/projects/[id]/plan/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { LocalTime } from "@/components/hourswise/local-time";
import { PageTitle } from "@/components/hourswise/page-title";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { DAY_MEDIUM, formatDay } from "@/lib/dates";
import { PLAN_CHANGE_LABELS, type PlanChangePolicy } from "@/server/domain/company";
import type { PlanComparison } from "@/server/domain/plan";
import { cx } from "@/utils/cx";

export type BaselineRow = {
    version: number;
    approvedAt: string;
    approvedByName: string | null;
    kind: "approval" | "apply_now" | "change_request";
    record: { reason: string | null; agreedByName: string | null; agreedHow: string | null; agreedOn: string | null; changes: string[] };
    clientResponse: { response: string; by: string; at: string } | null;
};

const fmt = (iso: string) => formatDay(iso);
const KIND = { approval: "Plan approved", apply_now: "Applied by PM, agreed outside Hourswise", change_request: "Change request approved" } as const;
const HOW: Record<string, string> = { email: "by email", call: "on a call", meeting: "in a meeting", other: "" };
const RESPONDED: Record<string, string> = { approved: "Approved", acknowledged: "Acknowledged", rejected: "Rejected" };
const days = (n: number) => `${n > 0 ? "+" : ""}${n} working day${Math.abs(n) === 1 ? "" : "s"}`;

/** Baselines (M07.08): every version with its record, and a comparison of any two. */
export const BaselinesScreen = ({
    projectId,
    projectName,
    baselines,
    canEdit,
    planChanges,
    projectOverride,
    workspaceDefault,
    preview = false,
    initialCompare = null,
    clients = null,
}: {
    /** Client users the PM can send the newest version to (Spec D M14.05); null hides Send to client. */
    clients?: { userId: string; name: string; approver: boolean }[] | null;
    projectId: string;
    projectName: string;
    baselines: BaselineRow[];
    canEdit: boolean;
    planChanges: PlanChangePolicy;
    projectOverride: PlanChangePolicy | null;
    workspaceDefault: PlanChangePolicy;
    preview?: boolean;
    initialCompare?: (PlanComparison & { from: number; to: number }) | null;
}) => {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const newest = baselines[0]?.version ?? 1;
    const [from, setFrom] = useState(Math.max(1, newest - 1));
    const [to, setTo] = useState(baselines.length > 1 ? newest : 0);
    const [result, setResult] = useState(initialCompare);
    const [error, setError] = useState<string | null>(null);
    const [saved, setSaved] = useState<string | null>(null);
    const [sending, setSending] = useState<number | null>(null);

    const compare = () =>
        startTransition(async () => {
            if (preview) return;
            setError(null);
            try {
                const r = await compareBaselinesAction(projectId, from, to);
                if (r.ok) setResult(r.data);
                else setError(r.error.message);
            } catch {
                setError("We couldn't reach Hourswise. Check your connection and try again.");
            }
        });
    const label = (v: number) => (v === 0 ? "The plan now" : `Baseline v${v}`);
    const select = "h-9 rounded-lg bg-primary px-2.5 text-sm text-primary ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";

    return (
        <>
            <ProjectHeader projectId={projectId} projectName={projectName} active="plan" />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 pt-8 pb-16 lg:px-8">
                <div className="flex hw-rise flex-col gap-2">
                    <Link
                        href={`/projects/${projectId}/plan`}
                        className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-tertiary hover:text-secondary"
                    >
                        <ArrowLeft className="size-4" /> Plan
                    </Link>
                    <PageTitle>Baselines</PageTitle>
                    <p className="max-w-2xl text-md text-tertiary">
                        Each version of the agreed plan, why it changed and who agreed. Use it to explain to the client how and why the plan moved.
                    </p>
                </div>

                {baselines.length === 0 ? (
                    <div className="flex hw-rise flex-col items-start gap-3 rounded-xl border border-secondary p-6">
                        <ClockRewind className="size-6 text-fg-quaternary" />
                        <p className="font-display text-md font-semibold text-primary">No baseline yet</p>
                        <p className="text-sm text-tertiary">Approve the plan to save baseline v1. Every agreed change after that adds a version here.</p>
                        <Button size="sm" href={`/projects/${projectId}/plan`}>
                            Go to the plan
                        </Button>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
                        <section className="flex hw-rise flex-col gap-3" aria-labelledby="versions">
                            <h2 id="versions" className="font-display text-md font-semibold text-primary">
                                Versions
                            </h2>
                            <ol className="flex flex-col gap-3">
                                {baselines.map((b) => (
                                    <li key={b.version} className="rounded-xl border border-secondary p-5" data-baseline={b.version}>
                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                            <span className="rounded-full bg-brand-primary px-2.5 py-0.5 text-xs font-semibold text-brand-secondary">
                                                v{b.version}
                                            </span>
                                            <span className="text-sm font-semibold text-primary">{KIND[b.kind]}</span>
                                            <span className="text-sm text-tertiary">
                                                <LocalTime iso={b.approvedAt} options={DAY_MEDIUM} />
                                                {b.approvedByName ? ` by ${b.approvedByName}` : ""}
                                            </span>
                                        </div>
                                        {b.record.changes.length > 0 && (
                                            <ul className="mt-3 flex flex-col gap-1">
                                                {b.record.changes.map((c) => (
                                                    <li key={c} className="text-sm text-secondary">
                                                        {c}
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                        {b.kind === "apply_now" && (
                                            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg bg-secondary p-3 text-sm">
                                                <dt className="text-tertiary">Why</dt>
                                                <dd className="text-primary">{b.record.reason}</dd>
                                                <dt className="text-tertiary">Agreed</dt>
                                                <dd className="text-primary">
                                                    {b.record.agreedByName ?? "Someone"} {HOW[b.record.agreedHow ?? "other"]}
                                                    {b.record.agreedOn ? `, ${fmt(b.record.agreedOn)}` : ""}
                                                </dd>
                                            </dl>
                                        )}
                                        <div className="mt-3 flex flex-wrap items-center gap-3">
                                            <p className="flex flex-1 items-center gap-1.5 text-sm text-tertiary">
                                                <Mail01 className="size-4 text-fg-quaternary" />
                                                {b.clientResponse ? (
                                                    <span>
                                                        {`${RESPONDED[b.clientResponse.response] ?? b.clientResponse.response} by ${b.clientResponse.by}, `}
                                                        <LocalTime iso={b.clientResponse.at} options={DAY_MEDIUM} />
                                                    </span>
                                                ) : (
                                                    "No client response recorded."
                                                )}
                                            </p>
                                            {clients && b.version === newest && (
                                                <Button size="sm" color="secondary" onClick={() => setSending(b.version)} isDisabled={!clients.length}>
                                                    Send to client
                                                </Button>
                                            )}
                                        </div>
                                        {clients && !clients.length && b.version === newest && (
                                            <p className="mt-1 text-xs text-quaternary">Invite a client user to this project to send them the plan.</p>
                                        )}
                                    </li>
                                ))}
                            </ol>
                        </section>

                        <div className="flex flex-col gap-6">
                            <section className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary p-5" aria-labelledby="compare">
                                <h2 id="compare" className="font-display text-md font-semibold text-primary">
                                    Compare
                                </h2>
                                <div className="flex flex-wrap items-center gap-2">
                                    <select aria-label="From" className={select} value={from} onChange={(e) => setFrom(Number(e.target.value))}>
                                        {baselines.map((b) => (
                                            <option key={b.version} value={b.version}>
                                                {label(b.version)}
                                            </option>
                                        ))}
                                    </select>
                                    <ArrowRight className="size-4 text-fg-quaternary" />
                                    <select aria-label="To" className={select} value={to} onChange={(e) => setTo(Number(e.target.value))}>
                                        <option value={0}>{label(0)}</option>
                                        {baselines.map((b) => (
                                            <option key={b.version} value={b.version}>
                                                {label(b.version)}
                                            </option>
                                        ))}
                                    </select>
                                    <Button size="sm" color="secondary" isLoading={pending} onClick={compare}>
                                        Compare
                                    </Button>
                                </div>
                                {error && <FormAlert tone="error">{error}</FormAlert>}
                                {result && (
                                    <div className="flex flex-col gap-3" data-comparison>
                                        <p className="text-sm text-tertiary">
                                            {label(result.from)} to {label(result.to)}
                                        </p>
                                        <div
                                            className={cx(
                                                "rounded-lg p-3 text-sm",
                                                result.endDays > 0
                                                    ? "bg-warning-primary text-warning-primary"
                                                    : result.endDays < 0
                                                      ? "bg-success-primary text-success-primary"
                                                      : "bg-secondary text-secondary",
                                            )}
                                        >
                                            <span className="font-semibold">End date: </span>
                                            {result.endDays === 0
                                                ? "unchanged"
                                                : `${days(result.endDays)}${result.endFrom && result.endTo ? ` (${fmt(result.endFrom)} to ${fmt(result.endTo)})` : ""}`}
                                        </div>
                                        {result.moved.length + result.added.length + result.removed.length === 0 ? (
                                            <p className="text-sm text-tertiary">Nothing moved, was added or removed.</p>
                                        ) : (
                                            <ul className="flex flex-col divide-y divide-secondary text-sm">
                                                {result.moved.map((m) => (
                                                    <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                                                        <span className="truncate text-primary">{m.title}</span>
                                                        <span
                                                            className={cx(
                                                                "shrink-0 font-medium",
                                                                m.endDays > 0 ? "text-warning-primary" : "text-success-primary",
                                                            )}
                                                        >
                                                            {days(m.type === "milestone" ? m.endDays : m.endDays || m.startDays)}
                                                        </span>
                                                    </li>
                                                ))}
                                                {result.added.map((a) => (
                                                    <li key={a.id} className="flex items-center gap-2 py-2 text-primary">
                                                        <Plus className="size-4 text-fg-success-primary" /> {a.title}{" "}
                                                        <span className="text-tertiary">added</span>
                                                    </li>
                                                ))}
                                                {result.removed.map((r) => (
                                                    <li key={r.id} className="flex items-center gap-2 py-2 text-primary">
                                                        <Minus className="size-4 text-fg-error-primary" /> {r.title}{" "}
                                                        <span className="text-tertiary">removed</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>
                                )}
                            </section>

                            <section className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary p-5" aria-labelledby="changes-setting">
                                <h2 id="changes-setting" className="font-display text-md font-semibold text-primary">
                                    Changes to the agreed plan
                                </h2>
                                <p className="text-sm text-tertiary">What Hourswise offers when a milestone, a deliverable's end or the end date moves.</p>
                                <select
                                    aria-label="How changes to the agreed plan are handled"
                                    className={select}
                                    disabled={!canEdit || pending}
                                    value={projectOverride ?? ""}
                                    onChange={(e) =>
                                        startTransition(async () => {
                                            if (preview) return;
                                            const r = await setPlanChangesAction(projectId, e.target.value || null);
                                            setSaved(r.ok ? "Saved." : "message" in r ? r.message : null);
                                            router.refresh();
                                        })
                                    }
                                >
                                    <option value="">Workspace default ({PLAN_CHANGE_LABELS[workspaceDefault].label})</option>
                                    {(Object.keys(PLAN_CHANGE_LABELS) as PlanChangePolicy[]).map((k) => (
                                        <option key={k} value={k}>
                                            {PLAN_CHANGE_LABELS[k].label}
                                        </option>
                                    ))}
                                </select>
                                <p className="text-sm text-tertiary">{PLAN_CHANGE_LABELS[planChanges].hint}</p>
                                {saved && (
                                    <p className="text-sm text-success-primary" role="status">
                                        {saved}
                                    </p>
                                )}
                            </section>
                        </div>
                    </div>
                )}
            </div>
            {sending !== null && clients && (
                <SendPlanSheet
                    projectId={projectId}
                    version={sending}
                    clients={clients}
                    preview={preview}
                    onClose={() => setSending(null)}
                    onSent={(text) => (setSending(null), setSaved(text), router.refresh())}
                />
            )}
        </>
    );
};

/** Send a plan version to client users to acknowledge or approve (M14.05). Approve goes to Approvers only. */
const SendPlanSheet = ({
    projectId,
    version,
    clients,
    preview,
    onClose,
    onSent,
}: {
    projectId: string;
    version: number;
    clients: { userId: string; name: string; approver: boolean }[];
    preview: boolean;
    onClose: () => void;
    onSent: (text: string) => void;
}) => {
    const canApprove = clients.some((c) => c.approver);
    const [kind, setKind] = useState<"acknowledge" | "approve">(canApprove ? "approve" : "acknowledge");
    const [to, setTo] = useState<Set<string>>(
        new Set(
            clients
                .filter((c) => (canApprove ? c.approver : true))
                .map((c) => c.userId)
                .slice(0, 1),
        ),
    );
    const [summary, setSummary] = useState(`Here is version ${version} of the plan for your ${canApprove ? "approval" : "review"}.`);
    const [due, setDue] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const eligible = clients.filter((c) => kind === "acknowledge" || c.approver);
    const send = () =>
        start(async () => {
            setError(null);
            if (preview) return setError("This is a preview. Nothing is sent.");
            const recipients = [...to].filter((id) => eligible.some((c) => c.userId === id));
            const r = await sendBaselineAction(projectId, { version, kind, summary, recipients, dueDate: due || null }).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Try again.",
            }));
            if (!r.ok) return setError(r.message);
            onSent(r.message ?? "Sent.");
        });
    return (
        <Sheet
            open
            onClose={onClose}
            title={`Send plan v${version} to the client`}
            description="They see the plan in their portal and answer there. The first answer from the people you pick counts."
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={pending} onClick={send} isDisabled={!to.size}>
                        Send
                    </Button>
                </>
            }
        >
            {error && <FormAlert>{error}</FormAlert>}
            <fieldset className="flex flex-col gap-2 text-sm">
                <legend className="mb-1 font-medium text-secondary">What you need</legend>
                <label className="flex items-center gap-2">
                    <input type="radio" name="kind" checked={kind === "approve"} disabled={!canApprove} onChange={() => setKind("approve")} /> Approval
                    {!canApprove && <span className="text-xs text-quaternary">No client user on this project is an Approver.</span>}
                </label>
                <label className="flex items-center gap-2">
                    <input type="radio" name="kind" checked={kind === "acknowledge"} onChange={() => setKind("acknowledge")} /> Acknowledgement
                </label>
            </fieldset>
            <fieldset className="flex flex-col gap-2 text-sm">
                <legend className="mb-1 font-medium text-secondary">Who answers</legend>
                {eligible.map((c) => (
                    <label key={c.userId} className="flex items-center gap-2">
                        <input
                            type="checkbox"
                            checked={to.has(c.userId)}
                            onChange={(e) =>
                                setTo((x) => {
                                    const n = new Set(x);
                                    if (e.target.checked) n.add(c.userId);
                                    else n.delete(c.userId);
                                    return n;
                                })
                            }
                        />
                        {c.name}
                        {c.approver && <span className="text-xs text-tertiary">Approver</span>}
                    </label>
                ))}
            </fieldset>
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Note for the client</span>
                <textarea
                    rows={3}
                    maxLength={5000}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    className="w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Answer by (optional)</span>
                <input
                    type="date"
                    value={due}
                    onChange={(e) => setDue(e.target.value)}
                    className="h-10 rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary ring-inset"
                />
            </label>
        </Sheet>
    );
};
