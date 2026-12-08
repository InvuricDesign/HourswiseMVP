"use client";

import { useMemo, useState, useTransition } from "react";
import { AlertTriangle, ArrowRight, CheckCircle, Paperclip, Plus, Trash01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import {
    applyChangeAction,
    applyNowChangeAction,
    attachToChangeAction,
    changeFileLinkAction,
    decideChangeAction,
    draftImpactAction,
    removeChangeAction,
    reopenChangeAction,
    reviseChangeAction,
    saveImpactAction,
    updateChangeAction,
} from "@/app/(app)/change-actions";
import { Button } from "@/components/base/buttons/button";
import { AiButton, ApplyNowDialog, BroadcastDialog, SendDialog, area, field } from "@/components/hourswise/changes/change-dialogs";
import { STATUS_TONE } from "@/components/hourswise/changes/change-log-screen";
import { FormAlert } from "@/components/hourswise/forms";
import { Pill } from "@/components/hourswise/people/people-kit";
import { Gantt, type GanttItem } from "@/components/hourswise/plan/gantt";
import { AIUnavailableNotice } from "@/components/hourswise/states";
import {
    type AddOp,
    CHANGE_STATUS_LABELS,
    CHANGE_TYPE_LABELS,
    type ChangeOp,
    type ChangeType,
    type Impact,
    type ImpactDraft,
    effectText,
    formatMoney,
    isNewId,
    newId,
    previewChange,
    shortDate,
} from "@/server/domain/change";
import { WorkCalendar, normaliseItem } from "@/server/domain/plan";
import type { ChangeDetailView, PickItem } from "@/server/services/change-service";
import { cx } from "@/utils/cx";

const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
const PREVIEW = "This is a preview. Nothing is saved.";
const TYPE_WORD = { phase: "Phase", milestone: "Milestone", deliverable: "Deliverable", task: "Task" } as const;
let keyN = 0;
const nextKey = () => `new-${Date.now().toString(36)}-${(++keyN).toString(36)}`.slice(0, 40);

const Section = ({ title, hint, children, delay = 0, id }: { title: string; hint?: string; children: React.ReactNode; delay?: number; id?: string }) => (
    <section id={id} className="flex hw-rise flex-col gap-4 rounded-xl border border-secondary bg-primary p-5" style={{ animationDelay: `${delay}ms` }}>
        <div>
            <h2 className="font-display text-md font-semibold text-primary">{title}</h2>
            {hint && <p className="text-sm text-tertiary">{hint}</p>}
        </div>
        {children}
    </section>
);

/** A change request (M11.01 to M11.06): details, impact with the plan preview, decision, client step, apply and broadcast. */
export const ChangeScreen = ({
    view,
    today,
    raised = false,
    preview = false,
}: {
    view: ChangeDetailView;
    today: string;
    raised?: boolean;
    preview?: boolean;
}) => {
    const router = useRouter();
    const { cr, project } = view;
    const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(
        raised ? { tone: "info", text: "Raised from your plan change. Nothing in the plan changed. Check the impact, then decide." } : null,
    );
    const [pending, start] = useTransition();
    const [dialog, setDialog] = useState<null | "send" | "applyNow" | "broadcast">(null);
    const [applyError, setApplyError] = useState<string | null>(null);
    const href = (p: string) => (preview ? "#" : p);
    const run = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) =>
        start(async () => {
            if (preview) return setNotice({ tone: "error", text: PREVIEW });
            const r = await fn().catch(() => unreachable);
            setNotice({ tone: r.ok ? "success" : "error", text: r.message ?? (r.ok ? "Saved." : "Try again.") });
            if (r.ok) {
                after?.();
                router.refresh();
            }
        });
    const clients = view.team.filter((p) => p.role === "client");
    const applied = cr.status === "applied";
    const requester = cr.requestedByName ?? (cr.requestedByUser ? (view.names[cr.requestedByUser] ?? "Someone") : "Someone");

    return (
        <div className="flex flex-col gap-5">
            <div className="flex hw-rise flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-sm font-medium text-tertiary">
                        {view.code}
                        {cr.version > 1 ? `, version ${cr.version}` : ""}
                    </p>
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">{cr.title}</h1>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-tertiary">
                        <Pill tone={STATUS_TONE[cr.status]}>{CHANGE_STATUS_LABELS[cr.status]}</Pill>
                        Requested by {requester}, {shortDate(cr.requestedOn)}
                        {cr.types.length > 0 && <span>· {cr.types.map((t) => CHANGE_TYPE_LABELS[t]).join(", ")}</span>}
                        {view.source &&
                            (view.source.href ? (
                                <a href={href(view.source.href)} className="font-semibold text-brand-secondary hover:underline">
                                    {view.source.label}
                                </a>
                            ) : (
                                <span>· {view.source.label}</span>
                            ))}
                    </p>
                </div>
                {cr.status === "captured" && view.canEdit && (
                    <Button
                        size="sm"
                        color="tertiary"
                        iconLeading={Trash01}
                        onClick={() =>
                            start(async () => {
                                if (preview) return setNotice({ tone: "error", text: PREVIEW });
                                const r = await removeChangeAction(cr.id).catch(() => unreachable);
                                if (!r.ok) return setNotice({ tone: "error", text: r.message });
                                router.push(`/projects/${project.id}/changes`);
                            })
                        }
                    >
                        Remove
                    </Button>
                )}
            </div>
            {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}
            {view.duplicate && (
                <FormAlert tone="info" title={`This may duplicate CR-${String(view.duplicate.number).padStart(2, "0")}`}>
                    It touches some of the same work.{" "}
                    <a href={href(`/projects/${project.id}/changes/${view.duplicate.id}`)} className="font-semibold text-brand-secondary hover:underline">
                        Open it
                    </a>
                </FormAlert>
            )}

            <Outcome view={view} preview={preview} pending={pending} run={run} openDialog={setDialog} />

            <Details view={view} run={run} pending={pending} preview={preview} setNotice={setNotice} />
            <ImpactEditor view={view} run={run} pending={pending} preview={preview} setNotice={setNotice} />

            {dialog === "send" && (
                <SendDialog
                    open
                    onClose={() => setDialog(null)}
                    changeId={cr.id}
                    kinds={view.kinds}
                    clients={clients}
                    canSeeBudget={view.canSeeBudget}
                    hasCost={!!view.cost}
                    aiAvailable={view.aiAvailable}
                    version={cr.version}
                    preview={preview}
                    onDone={(text) => {
                        setDialog(null);
                        setNotice({ tone: "success", text });
                        router.refresh();
                    }}
                />
            )}
            {dialog === "applyNow" && (
                <ApplyNowDialog
                    open
                    onClose={() => setDialog(null)}
                    people={view.team}
                    today={today}
                    busy={pending}
                    error={applyError}
                    onSubmit={(form) =>
                        start(async () => {
                            if (preview) return setApplyError(PREVIEW);
                            const r = await applyNowChangeAction(cr.id, form).catch(() => unreachable);
                            if (!r.ok) return setApplyError(r.message);
                            setApplyError(null);
                            setNotice({ tone: "success", text: r.message ?? "Applied." });
                            setDialog("broadcast");
                            router.refresh();
                        })
                    }
                />
            )}
            {dialog === "broadcast" && applied && (
                <BroadcastDialog
                    open
                    onClose={() => setDialog(null)}
                    changeId={cr.id}
                    aiAvailable={view.aiAvailable}
                    preview={preview}
                    sample={
                        preview
                            ? {
                                  message: `${view.code} ${cr.title} has been applied to the plan.\n\nWhat changed:\n- New task: Payment testing\n- Plan end: +5 working days`,
                                  recipients: [
                                      {
                                          userId: "u2",
                                          name: "Priya Nair",
                                          role: "member",
                                          selected: true,
                                          own: ["Build: 11 Jan to 15 Jan is now 18 Jan to 22 Jan"],
                                      },
                                      { userId: "u4", name: "Paul Grant", role: "client", selected: true, own: [] },
                                  ],
                              }
                            : undefined
                    }
                    onDone={(text) => {
                        setDialog(null);
                        setNotice({ tone: "success", text });
                        router.refresh();
                    }}
                />
            )}
        </div>
    );
};

/* ------------------------------ Where it stands, and what's next ------------------------------ */

const Outcome = ({
    view,
    preview,
    pending,
    run,
    openDialog,
}: {
    view: ChangeDetailView;
    preview: boolean;
    pending: boolean;
    run: (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) => void;
    openDialog: (d: "send" | "applyNow" | "broadcast") => void;
}) => {
    const { cr, project, steps } = view;
    const [mode, setMode] = useState<null | "reject" | "defer">(null);
    const [reason, setReason] = useState("");
    const [until, setUntil] = useState("");
    const names = view.names;
    const recipients = cr.recipients.map((r) => names[r] ?? "the client").join(", ");
    const hasClients = view.team.some((p) => p.role === "client");
    const applyNow = view.canManage && steps.applyNow && (
        <Button size="sm" color="secondary" onClick={() => openDialog("applyNow")} isDisabled={!view.hasBaseline}>
            Apply now
        </Button>
    );

    if (cr.status === "applied")
        return (
            <section className="flex hw-rise flex-col gap-3 rounded-xl bg-success-primary p-5 ring-1 ring-secondary ring-inset" data-outcome="applied">
                <p className="flex items-center gap-2 font-display text-md font-semibold text-primary">
                    <CheckCircle className="size-5 text-fg-success-primary" /> Applied {cr.appliedAt ? shortDate(cr.appliedAt) : ""}
                </p>
                <p className="text-sm text-secondary">
                    {view.agreedLabel}. Saved as{" "}
                    <a href={preview ? "#" : `/projects/${project.id}/plan/baselines`} className="font-semibold text-brand-secondary hover:underline">
                        baseline v{cr.baselineVersion}
                    </a>
                    ; earlier baselines are kept. End date: {effectText(cr.endEffectDays)}.
                </p>
                {view.progress && (
                    <p className="text-sm text-secondary">
                        New work from this change: {view.progress.done} of {view.progress.total} done.
                    </p>
                )}
                {cr.agreed?.mode === "outside" && cr.agreed.attachmentPath && (
                    <FileLink changeId={cr.id} path={cr.agreed.attachmentPath} name={cr.agreed.attachmentName ?? "Attachment"} preview={preview} />
                )}
                {view.canManage && (
                    <div className="flex flex-wrap items-center gap-3">
                        <Button size="sm" onClick={() => openDialog("broadcast")}>
                            {cr.broadcastAt ? "Broadcast again" : "Tell everyone affected"}
                        </Button>
                        {cr.broadcastAt && <span className="text-sm text-tertiary">Broadcast sent {shortDate(cr.broadcastAt)}.</span>}
                    </div>
                )}
            </section>
        );

    return (
        <section className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary bg-primary p-5" data-outcome={cr.status}>
            <h2 className="font-display text-md font-semibold text-primary">Decision and agreement</h2>
            {!view.hasBaseline && <FormAlert tone="info">The plan isn't approved yet. Change requests are applied to an approved plan.</FormAlert>}
            {view.missing.length > 0 && <p className="text-sm text-tertiary">Add {view.missing.join(", ")} before deciding.</p>}

            {cr.status === "rejected" && <p className="text-sm text-secondary">Rejected: {cr.decisionReason}</p>}
            {cr.status === "deferred" && (
                <div className="flex flex-wrap items-center gap-3 text-sm text-secondary">
                    Deferred until {cr.deferUntil ? shortDate(cr.deferUntil) : "later"}
                    {cr.decisionReason ? `: ${cr.decisionReason}` : ""}.
                    {view.canManage && (
                        <Button size="sm" color="secondary" isLoading={pending} onClick={() => run(() => reopenChangeAction(cr.id))}>
                            Reopen
                        </Button>
                    )}
                </div>
            )}

            {steps.decide && view.canManage && (
                <>
                    <p className="text-sm text-tertiary">
                        Decide once the impact is clear. Reject tells the requester; Defer brings it back on the date you pick.
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <Button size="sm" isLoading={pending && !mode} onClick={() => run(() => decideChangeAction(cr.id, { decision: "proceed" }))}>
                            Proceed
                        </Button>
                        <Button size="sm" color="secondary" onClick={() => setMode(mode === "reject" ? null : "reject")}>
                            Reject
                        </Button>
                        <Button size="sm" color="secondary" onClick={() => setMode(mode === "defer" ? null : "defer")}>
                            Defer
                        </Button>
                        {applyNow}
                    </div>
                    {mode && (
                        <div className="flex flex-col gap-3 rounded-lg bg-secondary p-3">
                            {mode === "defer" && (
                                <label className="flex flex-col gap-1.5 text-sm">
                                    <span className="font-medium text-secondary">Look at it again on</span>
                                    <input type="date" className={cx(field, "max-w-48")} value={until} onChange={(e) => setUntil(e.target.value)} />
                                </label>
                            )}
                            <label className="flex flex-col gap-1.5 text-sm">
                                <span className="font-medium text-secondary">{mode === "reject" ? "Why it is rejected" : "Why (optional)"}</span>
                                <textarea className={area} value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
                            </label>
                            <span>
                                <Button
                                    size="sm"
                                    isLoading={pending}
                                    onClick={() =>
                                        run(
                                            () =>
                                                mode === "reject"
                                                    ? decideChangeAction(cr.id, { decision: "reject", reason })
                                                    : decideChangeAction(cr.id, { decision: "defer", until, reason: reason || null }),
                                            () => setMode(null),
                                        )
                                    }
                                >
                                    {mode === "reject" ? "Reject request" : "Defer request"}
                                </Button>
                            </span>
                        </div>
                    )}
                </>
            )}

            {cr.status === "proceeding" && view.canManage && (
                <>
                    <p className="text-sm text-tertiary">
                        {project.kind === "client" && hasClients
                            ? view.rule === "required"
                                ? "This project needs the client's approval for plan changes. Send it to them, or use Apply now if they already agreed."
                                : "Send it to the client, or use Apply now if it was agreed elsewhere."
                            : "Record who agreed with Apply now."}
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {project.kind === "client" && (
                            <Button size="sm" onClick={() => openDialog("send")} isDisabled={!hasClients}>
                                Send to client
                            </Button>
                        )}
                        {applyNow}
                    </div>
                    {project.kind === "client" && !hasClients && (
                        <p className="text-xs text-tertiary">Add a client user to the project's team to send it to them.</p>
                    )}
                </>
            )}

            {cr.status === "sent" && (
                <>
                    <p className="text-sm text-secondary">
                        Sent to {recipients} {cr.sentAt ? shortDate(cr.sentAt) : ""} to {cr.sendKind === "approve" ? "approve" : "acknowledge"} (version{" "}
                        {cr.sentVersion}){cr.dueOn ? `, answer due ${shortDate(cr.dueOn)}` : ""}.
                    </p>
                    <p className="text-sm text-tertiary">
                        The client answers in their portal once it is ready. If they agreed by email or a call, use Apply now.
                    </p>
                    <div className="flex flex-wrap gap-2">{applyNow}</div>
                </>
            )}

            {(cr.status === "approved" || cr.status === "acknowledged") && (
                <>
                    <p className="flex items-center gap-2 text-sm font-semibold text-primary">
                        <CheckCircle className="size-5 text-fg-success-primary" />
                        {cr.status === "approved" ? "Approved" : "Acknowledged"} by {cr.responseBy ? (names[cr.responseBy] ?? "the client") : "the client"}
                        {cr.responseAt ? `, ${shortDate(cr.responseAt)}` : ""} (version {cr.responseVersion})
                    </p>
                    {view.canManage && (
                        <div className="flex flex-wrap gap-2">
                            {steps.apply ? (
                                <Button
                                    size="sm"
                                    isLoading={pending}
                                    isDisabled={!view.hasBaseline}
                                    onClick={() =>
                                        run(
                                            () => applyChangeAction(cr.id),
                                            () => openDialog("broadcast"),
                                        )
                                    }
                                >
                                    Apply to the plan
                                </Button>
                            ) : (
                                <span className="text-sm text-tertiary">
                                    This project needs the client's approval. Use Apply now if they approved elsewhere.
                                </span>
                            )}
                            {applyNow}
                        </div>
                    )}
                </>
            )}

            {cr.status === "client_rejected" && (
                <>
                    <p className="flex items-center gap-2 text-sm text-secondary">
                        <AlertTriangle className="size-5 text-fg-warning-primary" />
                        {cr.responseBy ? (names[cr.responseBy] ?? "The client") : "The client"} rejected version {cr.responseVersion}
                        {cr.responseReason ? `: ${cr.responseReason}` : "."}
                    </p>
                    {view.canManage && (
                        <span>
                            <Button size="sm" isLoading={pending} onClick={() => run(() => reviseChangeAction(cr.id))}>
                                Revise as version {cr.version + 1}
                            </Button>
                        </span>
                    )}
                </>
            )}
            {!view.canManage && !["rejected", "deferred"].includes(cr.status) && (
                <p className="text-sm text-tertiary">The project's PM decides and applies changes.</p>
            )}
        </section>
    );
};

const FileLink = ({ changeId, path, name, preview }: { changeId: string; path: string; name: string; preview: boolean }) => {
    const [error, setError] = useState<string | null>(null);
    return (
        <span className="inline-flex flex-col gap-1">
            <button
                type="button"
                className="inline-flex items-center gap-1 text-sm font-semibold text-brand-secondary hover:underline"
                onClick={async () => {
                    if (preview) return setError(PREVIEW);
                    const r = await changeFileLinkAction(changeId, path).catch(() => unreachable);
                    if (r.ok) window.open(r.url, "_blank", "noopener");
                    else setError(r.message);
                }}
            >
                <Paperclip className="size-4" /> {name}
            </button>
            {error && <span className="text-xs text-error-primary">{error}</span>}
        </span>
    );
};

/* ------------------------------------- Details (M11.01) ------------------------------------- */

type RunFn = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) => void;

const Details = ({
    view,
    run,
    pending,
    preview,
    setNotice,
}: {
    view: ChangeDetailView;
    run: RunFn;
    pending: boolean;
    preview: boolean;
    setNotice: (n: { tone: "success" | "error" | "info"; text: string }) => void;
}) => {
    const { cr } = view;
    const [d, setD] = useState({
        title: cr.title,
        description: cr.description ?? "",
        requestedByUser: cr.requestedByUser ?? "",
        requestedByName: cr.requestedByName ?? "",
        requestedOn: cr.requestedOn,
        reason: cr.reason ?? "",
        types: cr.types,
        requirementIds: cr.impact.requirementIds,
    });
    const edit = view.canEdit;
    const save = () =>
        run(() =>
            updateChangeAction(cr.id, {
                title: d.title,
                description: d.description || null,
                requestedByUser: d.requestedByUser || null,
                requestedByName: d.requestedByUser ? null : d.requestedByName || null,
                requestedOn: d.requestedOn,
                reason: d.reason || null,
                types: d.types,
                requirementIds: d.requirementIds,
            }),
        );
    return (
        <Section title="The request" hint="What was asked for, by whom and why. Internal until it is sent to the client." delay={60}>
            {edit ? (
                <>
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Title</span>
                        <input className={field} value={d.title} maxLength={200} onChange={(e) => setD({ ...d, title: e.target.value })} />
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Description</span>
                        <textarea className={area} value={d.description} maxLength={5000} onChange={(e) => setD({ ...d, description: e.target.value })} />
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Requested by</span>
                            <select className={field} value={d.requestedByUser} onChange={(e) => setD({ ...d, requestedByUser: e.target.value })}>
                                <option value="">Someone else (type below)</option>
                                {view.team.map((p) => (
                                    <option key={p.userId} value={p.userId}>
                                        {p.name}
                                        {p.role === "client" ? " (client)" : ""}
                                    </option>
                                ))}
                            </select>
                            {!d.requestedByUser && (
                                <input
                                    className={field}
                                    value={d.requestedByName}
                                    placeholder="Name"
                                    aria-label="Name of who requested it"
                                    maxLength={160}
                                    onChange={(e) => setD({ ...d, requestedByName: e.target.value })}
                                />
                            )}
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Date requested</span>
                            <input type="date" className={field} value={d.requestedOn} onChange={(e) => setD({ ...d, requestedOn: e.target.value })} />
                        </label>
                    </div>
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Reason (optional)</span>
                        <textarea className={cx(area, "min-h-16")} value={d.reason} maxLength={2000} onChange={(e) => setD({ ...d, reason: e.target.value })} />
                    </label>
                    <fieldset className="flex flex-wrap gap-4 text-sm">
                        <legend className="mb-1.5 w-full font-medium text-secondary">Type</legend>
                        {(Object.keys(CHANGE_TYPE_LABELS) as ChangeType[]).map((t) => (
                            <label key={t} className="flex items-center gap-2 text-primary">
                                <input
                                    type="checkbox"
                                    checked={d.types.includes(t)}
                                    onChange={(e) => setD({ ...d, types: e.target.checked ? [...d.types, t] : d.types.filter((x) => x !== t) })}
                                />
                                {CHANGE_TYPE_LABELS[t]}
                            </label>
                        ))}
                    </fieldset>
                    {view.requirements.length > 0 && (
                        <Chips
                            label="Affected requirements"
                            options={view.requirements.map((r) => ({ id: r.id, title: `${r.code} ${r.statement}` }))}
                            value={d.requirementIds}
                            onChange={(v) => setD({ ...d, requirementIds: v })}
                        />
                    )}
                    <span>
                        <Button size="sm" color="secondary" isLoading={pending} onClick={save}>
                            Save details
                        </Button>
                    </span>
                </>
            ) : (
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div className="sm:col-span-2">
                        <dt className="text-tertiary">Description</dt>
                        <dd className="whitespace-pre-wrap text-primary">{cr.description || "None"}</dd>
                    </div>
                    <div>
                        <dt className="text-tertiary">Reason</dt>
                        <dd className="text-primary">{cr.reason || "None"}</dd>
                    </div>
                    <div>
                        <dt className="text-tertiary">Affected requirements</dt>
                        <dd className="text-primary">
                            {cr.impact.requirementIds
                                .map((id) => view.requirements.find((r) => r.id === id)?.code)
                                .filter(Boolean)
                                .join(", ") || "None"}
                        </dd>
                    </div>
                </dl>
            )}
            <div className="flex flex-col gap-2">
                <span className="text-sm font-medium text-secondary">Attachments</span>
                {cr.attachments.length === 0 && <span className="text-sm text-tertiary">None yet.</span>}
                {cr.attachments.map((a) => (
                    <FileLink key={a.path} changeId={cr.id} path={a.path} name={a.fileName} preview={preview} />
                ))}
                {edit && (
                    <form
                        className="flex flex-wrap items-center gap-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            const form = new FormData(e.currentTarget);
                            const f = form.get("file");
                            if (!(f instanceof File) || !f.size) return setNotice({ tone: "error", text: "Choose a file first." });
                            const el = e.currentTarget;
                            run(
                                () => attachToChangeAction(cr.id, form),
                                () => el.reset(),
                            );
                        }}
                    >
                        <input type="file" name="file" aria-label="File to attach" className="text-sm text-secondary" />
                        <Button size="sm" color="secondary" type="submit" isLoading={pending}>
                            Attach
                        </Button>
                    </form>
                )}
            </div>
        </Section>
    );
};

const Chips = ({
    label,
    options,
    value,
    onChange,
}: {
    label: string;
    options: { id: string; title: string }[];
    value: string[];
    onChange: (v: string[]) => void;
}) => (
    <fieldset className="flex flex-col gap-1.5 text-sm">
        <legend className="mb-1.5 font-medium text-secondary">{label}</legend>
        <div className="flex flex-wrap gap-2">
            {options.map((o) => {
                const on = value.includes(o.id);
                return (
                    <button
                        key={o.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])}
                        className={cx(
                            "max-w-80 truncate rounded-full px-2.5 py-1 text-xs font-medium ring-1 transition ring-inset",
                            on ? "bg-brand-primary text-brand-secondary ring-brand" : "text-secondary ring-secondary hover:bg-primary_hover",
                        )}
                    >
                        {o.title}
                    </button>
                );
            })}
        </div>
    </fieldset>
);

/* ------------------------------------- Impact (M11.02) ------------------------------------- */

const ImpactEditor = ({
    view,
    run,
    pending,
    preview,
    setNotice,
}: {
    view: ChangeDetailView;
    run: RunFn;
    pending: boolean;
    preview: boolean;
    setNotice: (n: { tone: "success" | "error" | "info"; text: string }) => void;
}) => {
    const { cr } = view;
    const [impact, setImpact] = useState<Impact>(cr.impact);
    const [cost, setCost] = useState(view.cost ? String(view.cost.amount) : "");
    const [costTouched, setCostTouched] = useState(false);
    const [aiBusy, setAiBusy] = useState(false);
    const [aiError, setAiError] = useState<string | null>(null);
    const [adding, setAdding] = useState<string | null>(null);
    const [newReq, setNewReq] = useState("");
    const edit = view.canEdit && !["sent", "approved", "acknowledged"].includes(cr.status);
    const applied = cr.status === "applied";
    const ops = impact.ops;
    const setOps = (next: ChangeOp[]) => setImpact({ ...impact, ops: next });
    const byId = useMemo(() => new Map(view.plan.map((i) => [i.id, i])), [view.plan]);
    const phases = view.plan.filter((i) => i.type === "phase");
    const internal = view.team.filter((p) => p.role !== "client");
    const cal = useMemo(() => new WorkCalendar(view.workingDays, view.holidays), [view.workingDays, view.holidays]);

    // The preview is worked out here from the plan as it is, the same way the server does (never by AI).
    const live = useMemo(() => {
        if (!ops.length || applied) return null;
        const snapshot = {
            items: view.plan.map((p) =>
                normaliseItem({ id: p.id, type: p.type, title: p.title, parentId: p.parentId, startDate: p.startDate, endDate: p.endDate }),
            ),
            dependencies: view.dependencies.map((d, n) => ({ id: `d${n}`, ...d })),
        };
        return previewChange(snapshot, ops, cal);
    }, [ops, view.plan, view.dependencies, cal, applied]);

    const gantt: GanttItem[] = useMemo(() => {
        if (!live) return [];
        const added = new Set(live.added);
        return live.proposed.items.map((i, n) => ({
            id: i.id,
            parentId: i.parentId,
            type: i.type,
            title: i.title,
            ownerLabel: i.ownerId ? (view.names[i.ownerId] ?? null) : (byId.get(i.id)?.owner ?? null),
            startDate: i.startDate,
            endDate: i.endDate,
            sortOrder: n,
            basis: "manual",
            review: added.has(i.id) ? "pending" : null,
            status: "not_started",
            clientVisible: false,
        }));
    }, [live, byId, view.names]);
    const phaseSpans = useMemo(() => {
        const out: Record<string, { startDate: string | null; endDate: string | null }> = {};
        for (const g of gantt.filter((x) => x.type === "phase")) {
            const kids = gantt.filter((x) => x.parentId === g.id && x.startDate && x.endDate);
            out[g.id] = {
                startDate: kids.reduce<string | null>((m, k) => (!m || k.startDate! < m ? k.startDate : m), null),
                endDate: kids.reduce<string | null>((m, k) => (!m || k.endDate! > m ? k.endDate : m), null),
            };
        }
        return out;
    }, [gantt]);
    const oldBars = useMemo(() => {
        const out: Record<string, { startDate: string; endDate: string }> = {};
        for (const id of live?.moved ?? []) {
            const was = byId.get(id);
            if (was?.startDate && was.endDate) out[id] = { startDate: was.startDate, endDate: was.endDate };
        }
        return out;
    }, [live, byId]);

    // Dragging a bar in the preview changes the request, never the live plan.
    const changeDates = (id: string, startDate: string, endDate: string) => {
        if (!edit) return;
        if (isNewId(id)) return setOps(ops.map((o) => (o.op === "add" && newId(o.key) === id ? { ...o, startDate, endDate } : o)));
        const has = ops.some((o) => o.op === "move" && o.itemId === id);
        setOps(
            has
                ? ops.map((o) => (o.op === "move" && o.itemId === id ? { ...o, startDate, endDate } : o))
                : [...ops, { op: "move", itemId: id, startDate, endDate }],
        );
    };
    const link = (p: string, s: string) => {
        if (!edit) return;
        if (isNewId(s))
            return setOps(
                ops.map((o) => (o.op === "add" && newId(o.key) === s ? { ...o, after: [...new Set([...o.after, isNewId(p) ? p.slice(4) : p])] } : o)),
            );
        if (isNewId(p)) return setOps(ops.map((o) => (o.op === "add" && newId(o.key) === p ? { ...o, before: [...new Set([...o.before, s])] } : o)));
        setNotice({ tone: "info", text: "Links between existing items are made in the plan itself." });
    };
    const addItem = (type: AddOp["type"], title = "", parentId: string | null = phases[0]?.id ?? null) =>
        setOps([
            ...ops,
            {
                op: "add",
                key: nextKey(),
                type,
                parentId: type === "phase" ? null : parentId,
                title,
                startDate: null,
                endDate: null,
                ownerId: null,
                effortHours: null,
                after: [],
                before: [],
                requirementIds: [],
            },
        ]);

    const draft = () => {
        setAiBusy(true);
        setAiError(null);
        (preview ? Promise.resolve({ ok: false as const, message: PREVIEW }) : draftImpactAction(cr.id))
            .catch(() => unreachable)
            .then((r) => {
                setAiBusy(false);
                if (r.ok) setImpact((i) => ({ ...i, draft: r.draft }));
                else setAiError(r.message);
            });
    };
    const save = () => {
        const amount = cost.trim() === "" ? null : Number(cost.replace(/[, ]/g, ""));
        if (amount !== null && Number.isNaN(amount)) return setNotice({ tone: "error", text: "Enter the cost change as a number, such as 1200 or -300." });
        const sendCost = view.canSeeBudget && costTouched ? (amount === null ? null : { amount, currency: view.currency, note: null }) : undefined;
        run(
            () => saveImpactAction(cr.id, impact, sendCost),
            () => setCostTouched(false),
        );
    };

    return (
        <Section
            title="Impact"
            id="impact"
            hint={
                applied
                    ? "What this change did."
                    : "What the change does to scope, dates, effort and cost. The effect on dates is worked out from the plan, not by AI."
            }
            delay={120}
        >
            {edit && !applied && (
                <div className="flex flex-wrap items-center gap-3">
                    {view.aiAvailable ? (
                        <AiButton busy={aiBusy} onClick={draft}>
                            {aiBusy ? "Reading the request" : "Draft impact"}
                        </AiButton>
                    ) : (
                        <div className="w-full">
                            <AIUnavailableNotice
                                message={`${view.aiOffReason ? "AI is unavailable right now." : ""} Fill in the impact by hand below.`.trim()}
                            />
                        </div>
                    )}
                    {aiError && <span className="text-sm text-error-primary">{aiError} You can fill it in by hand.</span>}
                </div>
            )}
            {impact.draft && edit && (
                <DraftPanel
                    draft={impact.draft}
                    plan={view.plan}
                    requirements={view.requirements}
                    onItem={(id) => setImpact((i) => ({ ...i, itemIds: [...new Set([...i.itemIds, id])] }))}
                    onReq={(code) => {
                        const r = view.requirements.find((x) => x.code.toUpperCase() === code.toUpperCase());
                        if (r) setImpact((i) => ({ ...i, requirementIds: [...new Set([...i.requirementIds, r.id])] }));
                    }}
                    onTask={(t) =>
                        setOps([
                            ...ops,
                            {
                                op: "add",
                                key: nextKey(),
                                type: "task",
                                parentId: t.phaseId ?? phases[0]?.id ?? null,
                                title: t.title,
                                startDate: null,
                                endDate: null,
                                ownerId: null,
                                effortHours: t.effortHours,
                                after: [],
                                before: [],
                                requirementIds: [],
                            },
                        ])
                    }
                    onEffort={(h) => setImpact((i) => ({ ...i, effortHours: h }))}
                    onScope={(s) => setImpact((i) => ({ ...i, scope: s }))}
                />
            )}

            <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
                    <span className="font-medium text-secondary">Scope change</span>
                    <textarea
                        className={cx(area, "min-h-16")}
                        disabled={!edit}
                        value={impact.scope ?? ""}
                        maxLength={5000}
                        onChange={(e) => setImpact({ ...impact, scope: e.target.value || null })}
                    />
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Effort change (hours)</span>
                    <input
                        className={field}
                        inputMode="decimal"
                        disabled={!edit}
                        value={impact.effortHours ?? ""}
                        onChange={(e) =>
                            setImpact({ ...impact, effortHours: e.target.value === "" || Number.isNaN(Number(e.target.value)) ? null : Number(e.target.value) })
                        }
                    />
                </label>
                {view.canSeeBudget ? (
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Cost change{view.currency ? ` (${view.currency})` : ""}, internal</span>
                        <input
                            className={field}
                            inputMode="decimal"
                            disabled={!edit}
                            placeholder="For example 1200 or -300"
                            value={cost}
                            onChange={(e) => (setCost(e.target.value), setCostTouched(true))}
                        />
                        {view.cost && !costTouched && <span className="text-xs text-tertiary">{formatMoney(view.cost.amount, view.cost.currency)}</span>}
                    </label>
                ) : (
                    <p className="self-end text-sm text-tertiary">The cost change is shown only to people who can see the budget.</p>
                )}
            </div>
            {internal.length > 0 && (
                <Chips
                    label="People affected"
                    options={internal.map((p) => ({ id: p.userId, title: p.name }))}
                    value={impact.people}
                    onChange={(v) => edit && setImpact({ ...impact, people: v })}
                />
            )}

            <div className="flex flex-col gap-2">
                <span className="text-sm font-medium text-secondary">Plan changes</span>
                {ops.length === 0 && <p className="text-sm text-tertiary">No plan changes yet. Add, move or remove items, then check the preview.</p>}
                {ops.map((o, n) => (
                    <OpRow
                        key={o.op === "add" ? o.key : `${o.op}:${o.itemId}`}
                        op={o}
                        edit={edit}
                        plan={view.plan}
                        phases={phases}
                        others={ops}
                        people={internal}
                        onChange={(next) => setOps(ops.map((x, i) => (i === n ? next : x)))}
                        onRemove={() => setOps(ops.filter((_, i) => i !== n))}
                        byId={byId}
                    />
                ))}
                {edit && (
                    <div className="flex flex-wrap gap-2">
                        <Button size="sm" color="secondary" iconLeading={Plus} onClick={() => addItem("task")}>
                            New item
                        </Button>
                        <Button
                            size="sm"
                            color="secondary"
                            onClick={() => {
                                const first = view.plan.find((i) => i.type !== "phase" && i.startDate && !ops.some((o) => o.op !== "add" && o.itemId === i.id));
                                if (first)
                                    setOps([...ops, { op: "move", itemId: first.id, startDate: first.startDate!, endDate: first.endDate ?? first.startDate! }]);
                            }}
                        >
                            Move an item
                        </Button>
                        <Button
                            size="sm"
                            color="secondary"
                            onClick={() => {
                                const first = view.plan.find((i) => i.type !== "phase" && !ops.some((o) => o.op !== "add" && o.itemId === i.id));
                                if (first) setOps([...ops, { op: "remove", itemId: first.id }]);
                            }}
                        >
                            Remove an item
                        </Button>
                    </div>
                )}
            </div>

            {live && (
                <div className="flex flex-col gap-3" data-preview>
                    <div className="grid gap-3 sm:grid-cols-3">
                        <Stat
                            label="End date"
                            value={effectText(live.endDays)}
                            sub={live.endDays && live.endTo ? `Ends ${shortDate(live.endTo)}` : undefined}
                            warn={live.endDays > 0}
                        />
                        <Stat
                            label="Milestones moved"
                            value={String(live.milestones.length)}
                            sub={live.milestones.map((m) => `${m.title} to ${shortDate(m.to)}`).join(", ") || undefined}
                        />
                        <Stat
                            label="Work pushed later"
                            value={String(live.knockOn.length)}
                            sub={live.knockOn.length ? "Items waiting on this change" : undefined}
                        />
                    </div>
                    {live.problems.length > 0 && <FormAlert tone="error">{live.problems.join(" ")}</FormAlert>}
                    <p className="text-xs text-tertiary">
                        New items are dashed; moved items show where they were. Drag a bar to change the request. The live plan doesn't change until the request
                        is applied.
                    </p>
                    <div className="overflow-hidden rounded-xl border border-secondary">
                        <Gantt
                            items={gantt}
                            dependencies={live.proposed.dependencies}
                            phaseSpans={phaseSpans}
                            critical={new Set()}
                            showCritical={false}
                            flagged={new Set()}
                            workingDays={view.workingDays}
                            holidays={view.holidays}
                            projectStart={null}
                            projectEnd={null}
                            zoom="week"
                            baselineBars={oldBars}
                            baselineLabel="Before this change"
                            selectedId={null}
                            readOnly={!edit}
                            onSelect={() => undefined}
                            onChangeDates={changeDates}
                            onLink={link}
                            onMove={() => undefined}
                            onQuickAdd={(parentId, type, title) =>
                                setOps([
                                    ...ops,
                                    {
                                        op: "add",
                                        key: nextKey(),
                                        type,
                                        parentId,
                                        title,
                                        startDate: null,
                                        endDate: null,
                                        ownerId: null,
                                        effortHours: null,
                                        after: [],
                                        before: [],
                                        requirementIds: [],
                                    },
                                ])
                            }
                            onAddPhase={(title) => addItem("phase", title)}
                            adding={adding}
                            onAddingChange={setAdding}
                        />
                    </div>
                </div>
            )}
            {applied && cr.endEffectDays !== null && <p className="text-sm text-secondary">Effect on the end date: {effectText(cr.endEffectDays)}.</p>}

            <div className="flex flex-col gap-2">
                <span className="text-sm font-medium text-secondary">New requirements</span>
                {impact.newRequirements.map((q, n) => (
                    <div key={`${q.statement}-${n}`} className="flex items-center gap-2 text-sm text-primary">
                        <span className="flex-1">{q.statement}</span>
                        {edit && (
                            <button
                                type="button"
                                aria-label={`Remove ${q.statement}`}
                                className="text-quaternary hover:text-secondary"
                                onClick={() => setImpact({ ...impact, newRequirements: impact.newRequirements.filter((_, i) => i !== n) })}
                            >
                                <Trash01 className="size-4" />
                            </button>
                        )}
                    </div>
                ))}
                {!impact.newRequirements.length && !edit && <span className="text-sm text-tertiary">None.</span>}
                {edit && (
                    <div className="flex gap-2">
                        <input
                            className={field}
                            value={newReq}
                            placeholder="A requirement this change adds"
                            maxLength={1000}
                            onChange={(e) => setNewReq(e.target.value)}
                            aria-label="New requirement"
                        />
                        <Button
                            size="sm"
                            color="secondary"
                            onClick={() => {
                                if (!newReq.trim()) return;
                                setImpact({ ...impact, newRequirements: [...impact.newRequirements, { statement: newReq.trim(), priority: "should" }] });
                                setNewReq("");
                            }}
                        >
                            Add
                        </Button>
                    </div>
                )}
            </div>
            {edit && (
                <span>
                    <Button isLoading={pending} onClick={save}>
                        Save impact
                    </Button>
                </span>
            )}
        </Section>
    );
};

const Stat = ({ label, value, sub, warn = false }: { label: string; value: string; sub?: string; warn?: boolean }) => (
    <div className="rounded-lg bg-secondary p-3">
        <p className="text-xs font-medium text-tertiary">{label}</p>
        <p className={cx("font-display text-lg font-semibold", warn ? "text-warning-primary" : "text-primary")} data-stat={label}>
            {value}
        </p>
        {sub && <p className="text-xs text-tertiary">{sub}</p>}
    </div>
);

const OpRow = ({
    op,
    edit,
    plan,
    phases,
    others,
    people,
    onChange,
    onRemove,
    byId,
}: {
    op: ChangeOp;
    edit: boolean;
    plan: PickItem[];
    phases: PickItem[];
    others: ChangeOp[];
    people: { userId: string; name: string }[];
    onChange: (o: ChangeOp) => void;
    onRemove: () => void;
    byId: Map<string, PickItem>;
}) => {
    const small =
        "h-9 rounded-lg bg-primary px-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand disabled:bg-secondary";
    const work = plan.filter((i) => i.type !== "phase");
    const remove = edit && (
        <button type="button" aria-label="Remove this plan change" onClick={onRemove} className="text-quaternary hover:text-secondary">
            <Trash01 className="size-4" />
        </button>
    );
    if (op.op === "add") {
        const newOnes = others.filter((o): o is AddOp => o.op === "add" && o.key !== op.key);
        return (
            <div className="flex flex-col gap-2 rounded-lg border border-dashed border-brand p-3" data-op="add">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-brand-secondary uppercase">New</span>
                    <select
                        aria-label="Type"
                        className={small}
                        disabled={!edit}
                        value={op.type}
                        onChange={(e) => onChange({ ...op, type: e.target.value as AddOp["type"] })}
                    >
                        {Object.entries(TYPE_WORD).map(([v, l]) => (
                            <option key={v} value={v}>
                                {l}
                            </option>
                        ))}
                    </select>
                    <input
                        aria-label="New item title"
                        className={cx(small, "min-w-48 flex-1")}
                        disabled={!edit}
                        value={op.title}
                        placeholder="Title"
                        maxLength={200}
                        onChange={(e) => onChange({ ...op, title: e.target.value })}
                    />
                    {remove}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm text-tertiary">
                    {op.type !== "phase" && (
                        <select
                            aria-label="Phase"
                            className={small}
                            disabled={!edit}
                            value={op.parentId ?? ""}
                            onChange={(e) => onChange({ ...op, parentId: e.target.value || null })}
                        >
                            <option value="">No phase</option>
                            {phases.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.title}
                                </option>
                            ))}
                            {newOnes
                                .filter((o) => o.type === "phase")
                                .map((o) => (
                                    <option key={o.key} value={o.key}>
                                        {o.title || "New phase"}
                                    </option>
                                ))}
                        </select>
                    )}
                    {op.type !== "phase" && (
                        <>
                            <input
                                aria-label="Start"
                                type="date"
                                className={small}
                                disabled={!edit}
                                value={op.startDate ?? ""}
                                onChange={(e) =>
                                    onChange({
                                        ...op,
                                        startDate: e.target.value || null,
                                        endDate: op.type === "milestone" ? e.target.value || null : op.endDate,
                                    })
                                }
                            />
                            {op.type !== "milestone" && (
                                <>
                                    to
                                    <input
                                        aria-label="End"
                                        type="date"
                                        className={small}
                                        disabled={!edit}
                                        value={op.endDate ?? ""}
                                        onChange={(e) => onChange({ ...op, endDate: e.target.value || null })}
                                    />
                                </>
                            )}
                            <select
                                aria-label="Owner"
                                className={small}
                                disabled={!edit}
                                value={op.ownerId ?? ""}
                                onChange={(e) => onChange({ ...op, ownerId: e.target.value || null })}
                            >
                                <option value="">No owner</option>
                                {people.map((p) => (
                                    <option key={p.userId} value={p.userId}>
                                        {p.name}
                                    </option>
                                ))}
                            </select>
                            <select
                                aria-label="Starts after"
                                className={small}
                                disabled={!edit}
                                value={op.after[0] ?? ""}
                                onChange={(e) => onChange({ ...op, after: e.target.value ? [e.target.value] : [] })}
                            >
                                <option value="">Starts after nothing</option>
                                {work.map((i) => (
                                    <option key={i.id} value={i.id}>
                                        After {i.title}
                                    </option>
                                ))}
                            </select>
                            <select
                                aria-label="Comes before"
                                className={small}
                                disabled={!edit}
                                value={op.before[0] ?? ""}
                                onChange={(e) => onChange({ ...op, before: e.target.value ? [e.target.value] : [] })}
                            >
                                <option value="">Holds up nothing</option>
                                {work.map((i) => (
                                    <option key={i.id} value={i.id}>
                                        Before {i.title}
                                    </option>
                                ))}
                            </select>
                        </>
                    )}
                </div>
            </div>
        );
    }
    const item = byId.get(op.itemId);
    const choices = (
        <select
            aria-label={op.op === "move" ? "Item to move" : "Item to remove"}
            className={cx(small, "min-w-48")}
            disabled={!edit}
            value={op.itemId}
            onChange={(e) => {
                const it = byId.get(e.target.value);
                if (!it) return;
                onChange(
                    op.op === "move"
                        ? { ...op, itemId: it.id, startDate: it.startDate ?? op.startDate, endDate: it.endDate ?? op.endDate }
                        : { ...op, itemId: it.id },
                );
            }}
        >
            {!item && <option value={op.itemId}>An item no longer in the plan</option>}
            {plan
                .filter((i) => op.op === "remove" || i.type !== "phase")
                .map((i) => (
                    <option key={i.id} value={i.id}>
                        {i.title}
                    </option>
                ))}
        </select>
    );
    if (op.op === "remove")
        return (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-secondary p-3" data-op="remove">
                <span className="text-xs font-semibold text-error-primary uppercase">Remove</span>
                {choices}
                {item?.type === "phase" && <span className="text-xs text-tertiary">Its items are removed too.</span>}
                <span className="ml-auto">{remove}</span>
            </div>
        );
    return (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-secondary p-3 text-sm text-tertiary" data-op="move">
            <span className="text-xs font-semibold text-secondary uppercase">Move</span>
            {choices}
            {item?.startDate && (
                <span className="inline-flex items-center gap-1">
                    {shortDate(item.startDate)} <ArrowRight className="size-3" />
                </span>
            )}
            <input
                aria-label="New start"
                type="date"
                className={small}
                disabled={!edit}
                value={op.startDate}
                onChange={(e) => onChange({ ...op, startDate: e.target.value, endDate: item?.type === "milestone" ? e.target.value : op.endDate })}
            />
            {item?.type !== "milestone" && (
                <>
                    to
                    <input
                        aria-label="New end"
                        type="date"
                        className={small}
                        disabled={!edit}
                        value={op.endDate}
                        onChange={(e) => onChange({ ...op, endDate: e.target.value })}
                    />
                </>
            )}
            <span className="ml-auto">{remove}</span>
        </div>
    );
};

const DraftPanel = ({
    draft,
    plan,
    requirements,
    onItem,
    onReq,
    onTask,
    onEffort,
    onScope,
}: {
    draft: ImpactDraft;
    plan: PickItem[];
    requirements: { id: string; code: string; statement: string }[];
    onItem: (id: string) => void;
    onReq: (code: string) => void;
    onTask: (t: ImpactDraft["newTasks"][number]) => void;
    onEffort: (h: number) => void;
    onScope: (s: string) => void;
}) => {
    const [used, setUsed] = useState<Set<string>>(new Set());
    const use = (k: string, fn: () => void) => (fn(), setUsed((u) => new Set(u).add(k)));
    const title = (id: string) => plan.find((i) => i.id === id)?.title ?? "An item";
    const row = (k: string, text: string, reason: string, action?: { label: string; fn: () => void }) => (
        <li key={k} className="flex items-start justify-between gap-3 text-sm">
            <span>
                <span className="font-medium text-primary">{text}</span>
                <span className="block text-tertiary">{reason}</span>
            </span>
            {action && (
                <Button size="sm" color="secondary" isDisabled={used.has(k)} onClick={() => use(k, action.fn)}>
                    {used.has(k) ? "Added" : action.label}
                </Button>
            )}
        </li>
    );
    const empty = !draft.affectedItems.length && !draft.affectedRequirements.length && !draft.newTasks.length && !draft.documents.length && !draft.tests.length;
    return (
        <div className="flex flex-col gap-3 rounded-xl bg-secondary p-4" data-ai-draft>
            <p className="text-xs font-semibold tracking-wide text-tertiary uppercase">Suggested by AI. Use what fits.</p>
            {empty && <p className="text-sm text-tertiary">AI found nothing specific to suggest. Fill in the impact by hand.</p>}
            {draft.scopeNote && <ul>{row("scope", "Scope", draft.scopeNote, { label: "Use", fn: () => onScope(draft.scopeNote!) })}</ul>}
            {draft.effortHours !== null && (
                <ul>
                    {row("effort", `About ${draft.effortHours} hours of extra effort`, "Estimated from the new and redone work.", {
                        label: "Use",
                        fn: () => onEffort(draft.effortHours!),
                    })}
                </ul>
            )}
            {draft.newTasks.length > 0 && (
                <ul className="flex flex-col gap-2">
                    {draft.newTasks.map((t, n) =>
                        row(`t${n}`, `New task: ${t.title}${t.effortHours ? `, ${t.effortHours} h` : ""}`, t.reason, { label: "Add", fn: () => onTask(t) }),
                    )}
                </ul>
            )}
            {draft.affectedItems.length > 0 && (
                <ul className="flex flex-col gap-2">
                    {draft.affectedItems.map((a) => row(`i${a.id}`, `Affects ${title(a.id)}`, a.reason, { label: "Add", fn: () => onItem(a.id) }))}
                </ul>
            )}
            {draft.affectedRequirements.length > 0 && (
                <ul className="flex flex-col gap-2">
                    {draft.affectedRequirements.map((r) =>
                        row(`r${r.code}`, `${r.code} ${requirements.find((q) => q.code.toUpperCase() === r.code.toUpperCase())?.statement ?? ""}`, r.reason, {
                            label: "Add",
                            fn: () => onReq(r.code),
                        }),
                    )}
                </ul>
            )}
            {draft.documents.length > 0 && (
                <ul className="flex flex-col gap-2">{draft.documents.map((d, n) => row(`d${n}`, `Update: ${d.title}`, d.reason))}</ul>
            )}
            {draft.tests.length > 0 && <ul className="flex flex-col gap-2">{draft.tests.map((t, n) => row(`x${n}`, `Test again: ${t.what}`, t.reason))}</ul>}
        </div>
    );
};
