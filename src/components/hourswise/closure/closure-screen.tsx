"use client";

import { useState, useTransition } from "react";
import { CheckCircle, Download01, Flag01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import {
    type Verdict,
    addExceptionAction,
    closeProjectAction,
    confirmRequirementAction,
    draftClosureSummaryAction,
    draftHandoverAction,
    removeExceptionAction,
    reopenProjectAction,
    respondClosureAction,
    respondHandoverAction,
    saveClosureTextAction,
    sendAcceptanceAction,
    sendHandoverAction,
    startClosureAction,
    verifyRequirementsAction,
} from "@/app/(app)/closure-actions";
import { Button } from "@/components/base/buttons/button";
import { AiButton } from "@/components/hourswise/changes/change-dialogs";
import { FormAlert } from "@/components/hourswise/forms";
import { Pill, Sheet } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { CHECK_WORDS, type CheckItem, GROUPS, GROUP_TITLES, outstanding } from "@/server/domain/closure";
import type { ClosureView } from "@/server/services/closure-service";
import { cx } from "@/utils/cx";

const area = "w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const select = "h-10 rounded-lg bg-primary px-3 text-sm text-secondary shadow-xs ring-1 ring-primary ring-inset";
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
const day = (iso: string | null) =>
    iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : null;
type Notice = { tone: "success" | "error"; text: string } | null;
type Act = () => Promise<{ ok: true; message?: string } | { ok: false; message: string }>;
const TONE: Record<CheckItem["state"], "success" | "warning" | "brand" | "muted"> = {
    complete: "success",
    incomplete: "warning",
    unverified: "brand",
    exception: "muted",
};
const ACCEPT_WORDS = { not_sent: "Not sent", pending: "Waiting for an answer", accepted: "Accepted", rejected: "Rejected" } as const;
const HANDOVER_WORDS = { not_sent: "Not sent", sent: "Sent, waiting", accepted: "Accepted", question: "Question asked" } as const;

const Card = ({ title, children, aside, label }: { title: string; children: React.ReactNode; aside?: React.ReactNode; label?: string }) => (
    <section className="flex hw-rise flex-col gap-4 rounded-xl border border-secondary bg-primary p-5" aria-label={label ?? title}>
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-md font-semibold text-primary">{title}</h2>
            {aside}
        </div>
        {children}
    </section>
);

/** Closure (Spec D M17): checklist, exceptions, summary, acceptance, handover, close. */
export const ClosureScreen = ({ projectId, view, preview = false }: { projectId: string; view: ClosureView; preview?: boolean }) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [notice, setNotice] = useState<Notice>(null);
    const closed = view.project.status === "closed";
    const run = (fn: Act) =>
        start(async () => {
            if (preview) return setNotice({ tone: "success", text: "Preview only: nothing is saved." });
            const r = await fn().catch(() => unreachable);
            setNotice(r.ok ? { tone: "success", text: r.message ?? "Done." } : { tone: "error", text: r.message });
            if (r.ok) router.refresh();
        });
    const c = view.closure;
    const open = outstanding(view.checklist);
    const can = view.canManage && !closed;

    return (
        <>
            <ProjectHeader projectId={projectId} projectName={view.project.name} active="closure" assistant={!preview} archived={closed} />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
                <div className="flex hw-rise flex-wrap items-end justify-between gap-3">
                    <div>
                        <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Closure</h1>
                        <p className="text-md text-tertiary">
                            Prove everything promised was delivered or accepted, get the client&apos;s acceptance, hand over, then close.
                        </p>
                    </div>
                    <Pill tone={closed ? "success" : c ? "brand" : "neutral"}>
                        {closed ? `Closed ${day(view.project.closedAt) ?? ""}` : c ? "Closure in progress" : "Not started"}
                    </Pill>
                </div>
                {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}
                {closed && (
                    <FormAlert tone="info">
                        This project is closed and read only.{" "}
                        {view.project.closedWithoutAcceptance
                            ? `It closed without client acceptance: ${view.project.closedWithoutAcceptance}`
                            : "The client accepted it."}
                    </FormAlert>
                )}

                {!c ? (
                    <PreviewEmptyState
                        icon={Flag01}
                        title="Ready to wrap up?"
                        description={`Start closure to see everything that must be true before closing. Right now ${open.length} ${open.length === 1 ? "item needs" : "items need"} attention.`}
                        actions={
                            can ? (
                                <Button isLoading={busy} onClick={() => run(() => startClosureAction(projectId))}>
                                    Start closure
                                </Button>
                            ) : undefined
                        }
                        preview={<GhostTable rows={6} />}
                    />
                ) : (
                    <>
                        <Checklist projectId={projectId} view={view} can={can} busy={busy} run={run} preview={preview} />
                        <SummaryCard projectId={projectId} view={view} can={can} busy={busy} run={run} />
                        <AcceptanceCard projectId={projectId} view={view} can={can} busy={busy} run={run} />
                        <HandoverCard projectId={projectId} view={view} can={can} busy={busy} run={run} preview={preview} />
                        <CloseCard projectId={projectId} view={view} can={can} busy={busy} run={run} closed={closed} />
                    </>
                )}
            </div>
        </>
    );
};

type Part = { projectId: string; view: ClosureView; can: boolean; busy: boolean; run: (fn: Act) => void; preview?: boolean };

/* ------------------------------ M17.01, M17.02 ------------------------------ */

const Checklist = ({ projectId, view, can, busy, run, preview }: Part) => {
    const [excepting, setExcepting] = useState<CheckItem | null>(null);
    const [verdicts, setVerdicts] = useState<Verdict[] | null>(null);
    const [checking, startCheck] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const counts = { complete: 0, incomplete: 0, unverified: 0, exception: 0 };
    for (const i of view.checklist) counts[i.state]++;
    const check = () =>
        startCheck(async () => {
            setError(null);
            if (preview) return;
            const r = await verifyRequirementsAction(projectId).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            setVerdicts(r.verdicts);
        });
    return (
        <Card
            title="Closure checklist"
            label="Closure checklist"
            aside={
                <span className="flex flex-wrap gap-2 text-xs">
                    {(Object.keys(counts) as CheckItem["state"][]).map((k) => (
                        <Pill key={k} tone={TONE[k]}>
                            {counts[k]} {CHECK_WORDS[k]}
                        </Pill>
                    ))}
                </span>
            }
        >
            {error && <FormAlert tone="error">{error}</FormAlert>}
            {view.checklist.length === 0 && (
                <p className="text-sm text-tertiary">Nothing to check yet: the project has no plan items, requirements or open records.</p>
            )}
            {GROUPS.map((g) => {
                const items = view.checklist.filter((i) => i.group === g);
                if (!items.length) return null;
                return (
                    <div key={g} className="flex flex-col gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-secondary">{GROUP_TITLES[g]}</h3>
                            {g === "requirements" && can && view.aiAvailable && items.some((i) => i.state !== "complete") && (
                                <AiButton busy={checking} onClick={check}>
                                    Verify requirements
                                </AiButton>
                            )}
                        </div>
                        {g === "requirements" && verdicts && (
                            <div className="flex flex-col gap-2 rounded-lg bg-secondary p-3" aria-label="AI suggestions">
                                <p className="text-xs text-tertiary">AI compared each requirement with the delivered evidence. Confirm each one.</p>
                                {verdicts.length === 0 && <p className="text-sm text-tertiary">AI couldn&apos;t judge any requirement from the evidence.</p>}
                                {verdicts.map((v) => (
                                    <div key={v.id} className="flex flex-wrap items-start justify-between gap-2 text-sm">
                                        <span className="min-w-0 flex-1">
                                            <span className="font-semibold text-primary">{v.code}</span>{" "}
                                            {v.verdict === "verified" ? "looks verified" : "not shown by the evidence"}
                                            {v.evidence && <span className="block text-xs text-tertiary">Used: {v.evidence}</span>}
                                        </span>
                                        <span className="flex gap-2">
                                            <Button
                                                size="sm"
                                                isDisabled={busy}
                                                onClick={() => (
                                                    run(() => confirmRequirementAction(projectId, v.id, true)),
                                                    setVerdicts(verdicts.filter((x) => x.id !== v.id))
                                                )}
                                            >
                                                Mark verified
                                            </Button>
                                            <Button size="sm" color="tertiary" onClick={() => setVerdicts(verdicts.filter((x) => x.id !== v.id))}>
                                                Not yet
                                            </Button>
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                        <ul className="flex flex-col divide-y divide-secondary rounded-lg ring-1 ring-secondary" aria-label={GROUP_TITLES[g]}>
                            {items.map((i) => {
                                const ex = view.exceptions.find((e) => e.itemKey === i.key);
                                return (
                                    <li key={i.key} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm" data-check={i.key}>
                                        <Pill tone={TONE[i.state]}>{CHECK_WORDS[i.state]}</Pill>
                                        <span className="min-w-0 flex-1">
                                            <a href={preview ? "#" : i.href} className="font-semibold text-primary hover:text-brand-secondary hover:underline">
                                                {i.title}
                                            </a>
                                            <span className="block text-xs text-tertiary">
                                                {[
                                                    ex ? `Exception: ${ex.reason}` : i.note,
                                                    i.owner ? `Owner ${i.owner}` : null,
                                                    i.deadline ? `Due ${day(i.deadline)}` : null,
                                                    i.source,
                                                ]
                                                    .filter(Boolean)
                                                    .join(" · ")}
                                            </span>
                                        </span>
                                        {can && i.group === "requirements" && i.state === "unverified" && !preview && (
                                            <Button
                                                size="sm"
                                                color="secondary"
                                                isDisabled={busy}
                                                onClick={() => run(() => confirmRequirementAction(projectId, i.key.split(":")[1], true))}
                                            >
                                                Mark verified
                                            </Button>
                                        )}
                                        {can && (i.state === "incomplete" || i.state === "unverified") && (
                                            <Button size="sm" color="tertiary" onClick={() => setExcepting(i)}>
                                                Accept as exception
                                            </Button>
                                        )}
                                        {can && ex && (
                                            <Button size="sm" color="tertiary" isDisabled={busy} onClick={() => run(() => removeExceptionAction(ex.id))}>
                                                Remove exception
                                            </Button>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                );
            })}
            {excepting && <ExceptionSheet projectId={projectId} item={excepting} preview={!!preview} onClose={() => setExcepting(null)} />}
        </Card>
    );
};

const ExceptionSheet = ({ projectId, item, preview, onClose }: { projectId: string; item: CheckItem; preview: boolean; onClose: () => void }) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [d, setD] = useState({ reason: "", impact: "", clientFacing: false });
    const save = () =>
        start(async () => {
            if (preview) return onClose();
            const r = await addExceptionAction(projectId, { itemKey: item.key, ...d }).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            router.refresh();
            onClose();
        });
    return (
        <Sheet
            open
            onClose={onClose}
            title="Accept as an exception"
            description={item.title}
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={busy} onClick={save}>
                        Accept as exception
                    </Button>
                </>
            }
        >
            {error && <FormAlert tone="error">{error}</FormAlert>}
            <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                Why it won&apos;t be finished
                <textarea className={area} rows={3} value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} autoFocus />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                The impact
                <textarea className={area} rows={3} value={d.impact} onChange={(e) => setD({ ...d, impact: e.target.value })} />
            </label>
            <label className="flex items-center gap-2 text-sm text-secondary">
                <input type="checkbox" checked={d.clientFacing} onChange={(e) => setD({ ...d, clientFacing: e.target.checked })} />
                Client facing: list it in the client&apos;s acceptance request
            </label>
        </Sheet>
    );
};

/* ------------------------------ M17.03 ------------------------------ */

const TextField = ({
    label,
    value,
    ai,
    can,
    busy,
    onSave,
    hint,
}: {
    label: string;
    value: string | null;
    ai: boolean;
    can: boolean;
    busy: boolean;
    onSave: (t: string | null) => void;
    hint?: string;
}) => {
    const [t, setT] = useState(value ?? "");
    const dirty = t.trim() !== (value ?? "").trim();
    return (
        <div className="flex flex-col gap-1.5">
            <span className="flex items-center gap-2 text-sm font-medium text-secondary">
                {label}
                {ai && <span className="rounded-full hw-gradient px-2 py-0.5 text-xs font-semibold text-white">Draft to review</span>}
            </span>
            {hint && <span className="text-xs text-quaternary">{hint}</span>}
            <textarea className={area} rows={5} value={t} disabled={!can} aria-label={label} onChange={(e) => setT(e.target.value)} />
            {can && (dirty || ai) && (
                <Button className="w-fit" size="sm" color={dirty ? "primary" : "secondary"} isDisabled={busy} onClick={() => onSave(t)}>
                    {dirty ? "Save" : "Keep as it is"}
                </Button>
            )}
        </div>
    );
};

const SummaryCard = ({ projectId, view, can, busy, run }: Part) => {
    const c = view.closure!;
    return (
        <Card
            title="Closing summary"
            aside={
                can &&
                (view.aiAvailable ? (
                    <AiButton busy={busy} onClick={() => run(() => draftClosureSummaryAction(projectId))}>
                        Draft summary
                    </AiButton>
                ) : (
                    <Button size="sm" color="secondary" isDisabled={busy} onClick={() => run(() => draftClosureSummaryAction(projectId))}>
                        Draft from data
                    </Button>
                ))
            }
        >
            <TextField
                key={`i${c.internalSummary}`}
                label="Internal summary"
                value={c.internalSummary}
                ai={!!c.aiDrafted.internal}
                can={can}
                busy={busy}
                onSave={(t) => run(() => saveClosureTextAction(projectId, "internal", t))}
            />
            <TextField
                key={`c${c.clientSummary}`}
                label="Client facing summary"
                hint="Client visible facts only. It goes with the acceptance request and stays in the portal as the final record."
                value={c.clientSummary}
                ai={!!c.aiDrafted.client}
                can={can}
                busy={busy}
                onSave={(t) => run(() => saveClosureTextAction(projectId, "client", t))}
            />
            <TextField
                key={`l${c.lessons}`}
                label="Lessons learned (internal)"
                value={c.lessons}
                ai={!!c.aiDrafted.lessons}
                can={can}
                busy={busy}
                onSave={(t) => run(() => saveClosureTextAction(projectId, "lessons", t))}
            />
        </Card>
    );
};

/* ------------------------------ M17.04 ------------------------------ */

const AcceptanceCard = ({ projectId, view, can, busy, run }: Part) => {
    const c = view.closure!;
    const client = view.project.kind === "client";
    const approvers = client ? view.people.clients.filter((p) => p.approver) : view.people.members;
    const [to, setTo] = useState<string[]>(approvers.slice(0, 1).map((a) => a.userId));
    const [reason, setReason] = useState("");
    return (
        <Card
            title={client ? "Client acceptance" : "Acceptance"}
            aside={
                <Pill tone={c.acceptanceStatus === "accepted" ? "success" : c.acceptanceStatus === "rejected" ? "warning" : "neutral"}>
                    {ACCEPT_WORDS[c.acceptanceStatus]}
                </Pill>
            }
        >
            {c.acceptanceStatus === "rejected" && c.acceptanceReason && <FormAlert tone="error">Rejected: {c.acceptanceReason}</FormAlert>}
            {c.acceptanceStatus === "accepted" && (
                <p className="flex items-center gap-1.5 text-sm font-semibold text-success-primary">
                    <CheckCircle className="size-4" /> Accepted {c.acceptanceAt ? day(c.acceptanceAt) : ""}
                </p>
            )}
            {view.isApprover && (
                <div className="flex flex-col gap-2 rounded-lg bg-secondary p-4">
                    <p className="text-sm text-secondary">You were asked to accept this project. Read the summary above, then answer.</p>
                    <textarea
                        className={area}
                        rows={2}
                        placeholder="Reasons, if you reject it"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        aria-label="Reasons"
                    />
                    <span className="flex gap-2">
                        <Button size="sm" isDisabled={busy} onClick={() => run(() => respondClosureAction(projectId, "accepted", null))}>
                            Accept the project
                        </Button>
                        <Button
                            size="sm"
                            color="secondary-destructive"
                            isDisabled={busy}
                            onClick={() => run(() => respondClosureAction(projectId, "rejected", reason))}
                        >
                            Reject
                        </Button>
                    </span>
                </div>
            )}
            {can && c.acceptanceStatus !== "pending" && c.acceptanceStatus !== "accepted" && (
                <div className="flex flex-col gap-3">
                    <p className="text-sm text-tertiary">
                        {client
                            ? "Sent as an approve request with the client facing summary and client facing exceptions. A client user with Approver answers in the portal."
                            : "For an internal project, someone on the project other than you accepts it here."}
                    </p>
                    {client ? (
                        approvers.length === 0 ? (
                            <p className="text-sm text-quaternary">No client user has Approver yet. Give someone Approver on the Team page.</p>
                        ) : (
                            <fieldset className="flex flex-col gap-2">
                                {approvers.map((a) => (
                                    <label key={a.userId} className="flex items-center gap-2 text-sm text-secondary">
                                        <input
                                            type="checkbox"
                                            checked={to.includes(a.userId)}
                                            onChange={(e) => setTo(e.target.checked ? [...to, a.userId] : to.filter((x) => x !== a.userId))}
                                        />
                                        {a.name}
                                    </label>
                                ))}
                            </fieldset>
                        )
                    ) : (
                        <select className={select} aria-label="Approver" value={to[0] ?? ""} onChange={(e) => setTo([e.target.value])}>
                            <option value="">Pick who accepts it</option>
                            {approvers.map((a) => (
                                <option key={a.userId} value={a.userId}>
                                    {a.name}
                                </option>
                            ))}
                        </select>
                    )}
                    <Button
                        className="w-fit"
                        size="sm"
                        isDisabled={busy || !to.length}
                        onClick={() =>
                            run(() =>
                                sendAcceptanceAction(projectId, client ? { recipients: to, approverId: null } : { recipients: [], approverId: to[0] ?? null }),
                            )
                        }
                    >
                        {c.acceptanceStatus === "rejected" ? "Send again" : "Send for acceptance"}
                    </Button>
                </div>
            )}
        </Card>
    );
};

/* ------------------------------ M17.05 ------------------------------ */

const HandoverCard = ({ projectId, view, can, busy, run, preview }: Part) => {
    const c = view.closure!;
    const people = [...view.people.members.map((m) => ({ ...m, kind: "Team" })), ...view.people.clients.map((m) => ({ ...m, kind: "Client" }))];
    const [receiver, setReceiver] = useState(c.handoverReceiver ?? "");
    const [question, setQuestion] = useState("");
    const receiverName = people.find((p) => p.userId === c.handoverReceiver)?.name;
    return (
        <Card
            title="Handover"
            aside={
                <Pill tone={c.handoverStatus === "accepted" ? "success" : c.handoverStatus === "question" ? "warning" : "neutral"}>
                    {HANDOVER_WORDS[c.handoverStatus]}
                </Pill>
            }
        >
            <p className="text-sm text-tertiary">
                The pack holds the final documents, decisions log, change log, accepted exceptions, open defects, key contacts and your notes. It downloads as a
                ZIP with a PDF index.
            </p>
            {c.handoverStatus === "question" && c.handoverQuestion && (
                <FormAlert tone="info">
                    {receiverName ?? "The receiver"} asked: {c.handoverQuestion}
                </FormAlert>
            )}
            <TextField
                key={`h${c.handoverNotes}`}
                label="Notes"
                value={c.handoverNotes}
                ai={!!c.aiDrafted.handover}
                can={can}
                busy={busy}
                onSave={(t) => run(() => saveClosureTextAction(projectId, "handover", t))}
            />
            <div className="flex flex-wrap items-center gap-2">
                {can &&
                    (view.aiAvailable ? (
                        <AiButton busy={busy} onClick={() => run(() => draftHandoverAction(projectId))}>
                            Draft notes
                        </AiButton>
                    ) : (
                        <Button size="sm" color="secondary" isDisabled={busy} onClick={() => run(() => draftHandoverAction(projectId))}>
                            Draft notes from data
                        </Button>
                    ))}
                <Button size="sm" color="secondary" iconLeading={Download01} href={preview ? "#" : `/projects/${projectId}/closure/handover`}>
                    Download the pack
                </Button>
            </div>
            {can && (
                <div className="flex flex-wrap items-center gap-2 border-t border-secondary pt-4">
                    <select className={select} aria-label="Receiving owner" value={receiver} onChange={(e) => setReceiver(e.target.value)}>
                        <option value="">Who takes over?</option>
                        {people.map((p) => (
                            <option key={p.userId} value={p.userId}>
                                {p.name} ({p.kind})
                            </option>
                        ))}
                    </select>
                    <Button size="sm" isDisabled={busy || !receiver} onClick={() => run(() => sendHandoverAction(projectId, receiver))}>
                        {c.handoverStatus === "not_sent" ? "Send handover" : "Send again"}
                    </Button>
                </div>
            )}
            {view.isReceiver && (
                <div className="flex flex-col gap-2 rounded-lg bg-secondary p-4">
                    <p className="text-sm text-secondary">You are taking over this work. Accept the handover, or ask the PM a question.</p>
                    <textarea
                        className={area}
                        rows={2}
                        placeholder="Your question"
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        aria-label="Question"
                    />
                    <span className="flex gap-2">
                        <Button size="sm" isDisabled={busy} onClick={() => run(() => respondHandoverAction(projectId, "accepted", null))}>
                            Accept the handover
                        </Button>
                        <Button
                            size="sm"
                            color="secondary"
                            isDisabled={busy || !question.trim()}
                            onClick={() => run(() => respondHandoverAction(projectId, "question", question))}
                        >
                            Ask for clarification
                        </Button>
                    </span>
                </div>
            )}
        </Card>
    );
};

/* ------------------------------ M17.06 ------------------------------ */

const CloseCard = ({ projectId, view, can, busy, run, closed }: Part & { closed: boolean }) => {
    const c = view.closure!;
    const [reason, setReason] = useState("");
    const [reopen, setReopen] = useState("");
    const [confirm, setConfirm] = useState(false);
    const needsReason = c.acceptanceStatus !== "accepted";
    const open = outstanding(view.checklist).length;
    if (closed)
        return view.isAdmin ? (
            <Card title="Reopen">
                <p className="text-sm text-tertiary">
                    An Admin can reopen a closed project with a reason. It then counts toward your plan&apos;s active projects again.
                </p>
                <textarea
                    className={area}
                    rows={2}
                    placeholder="Why it is reopening"
                    value={reopen}
                    onChange={(e) => setReopen(e.target.value)}
                    aria-label="Why it is reopening"
                />
                <Button
                    className="w-fit"
                    size="sm"
                    color="secondary"
                    isDisabled={busy || !reopen.trim()}
                    onClick={() => run(() => reopenProjectAction(projectId, reopen))}
                >
                    Reopen the project
                </Button>
            </Card>
        ) : null;
    if (!can) return null;
    const blocked = open > 0 || (needsReason && !reason.trim());
    return (
        <Card title="Close the project">
            <p className="text-sm text-tertiary">
                Closing makes the project read only for everyone, stops check-ins and digests, and shows the final record in the client portal. Closed projects
                don&apos;t count toward your plan&apos;s active projects.
            </p>
            {open > 0 && <FormAlert tone="info">{view.block}</FormAlert>}
            {needsReason && (
                <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                    Closing without acceptance? Say why
                    <span className="text-xs font-normal text-quaternary">For example, the client stopped responding. It is kept on the record.</span>
                    <textarea className={area} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
                </label>
            )}
            {confirm ? (
                <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-secondary">Close {view.project.name} now?</span>
                    <Button size="sm" isDisabled={busy} onClick={() => run(() => closeProjectAction(projectId, needsReason ? reason : null))}>
                        Yes, close it
                    </Button>
                    <Button size="sm" color="secondary" onClick={() => setConfirm(false)}>
                        Not yet
                    </Button>
                </span>
            ) : (
                <Button className={cx("w-fit")} size="sm" isDisabled={blocked} onClick={() => setConfirm(true)}>
                    Close the project
                </Button>
            )}
        </Card>
    );
};
