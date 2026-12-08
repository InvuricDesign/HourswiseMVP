"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle, FileCheck02, Send01, Stars02 } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { cx } from "@/utils/cx";

/* -------------------------------- Change control -------------------------------- */

export type ApplyNowRecord = {
    kind: "apply_now";
    reason: string;
    agreedByUser: string | null;
    agreedByName: string | null;
    agreedHow: "email" | "call" | "meeting" | "other";
    agreedOn: string;
    attachmentPath: null;
};
export type PendingDecision = {
    changes: string[];
    policy: "pm_decides" | "change_request" | "inform_only";
    retry: (decision: ApplyNowRecord | { kind: "change_request" }) => Promise<string | null>;
};

const field = "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const HOW = [
    ["email", "Email"],
    ["call", "Call"],
    ["meeting", "Meeting"],
    ["other", "Other"],
] as const;

/**
 * "This changes the agreed plan" (M07.07.S2). Nothing is saved until the PM chooses: Apply now
 * (agreed outside Hourswise, recorded, client informed), Raise a change request (Spec C), or Undo.
 */
export const DecisionDialog = ({
    pending,
    clientPeople,
    projectKind,
    onClose,
}: {
    pending: PendingDecision | null;
    clientPeople: { userId: string; name: string }[];
    projectKind: "client" | "internal";
    onClose: () => void;
}) => {
    const [mode, setMode] = useState<"choose" | "apply">("choose");
    const [reason, setReason] = useState("");
    const [who, setWho] = useState("");
    const [typed, setTyped] = useState("");
    const [how, setHow] = useState<ApplyNowRecord["agreedHow"] | "">("");
    const [when, setWhen] = useState(new Date().toISOString().slice(0, 10));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        if (!pending) return;
        setMode(pending.policy === "inform_only" ? "apply" : "choose");
        setReason("");
        setWho(clientPeople[0]?.userId ?? "");
        setTyped("");
        setHow("");
        setError(null);
    }, [pending, clientPeople]);
    if (!pending) return null;
    const crOnly = pending.policy === "change_request";
    const stakeholder = projectKind === "internal" ? "the internal stakeholder" : "the client";
    const typedName = who === "typed" || clientPeople.length === 0;
    const missing = !reason.trim()
        ? "Say why the plan changed."
        : typedName && !typed.trim()
          ? "Say who agreed."
          : !how
            ? "Pick how it was agreed."
            : !when
              ? "Pick when it was agreed."
              : null;

    const apply = async () => {
        if (missing) return setError(missing);
        setBusy(true);
        setError(null);
        const err = await pending.retry({
            kind: "apply_now",
            reason: reason.trim(),
            agreedByUser: typedName ? null : who,
            agreedByName: typedName ? typed.trim() : null,
            agreedHow: how as ApplyNowRecord["agreedHow"],
            agreedOn: when,
            attachmentPath: null,
        });
        setBusy(false);
        if (err) setError(err);
        else onClose();
    };

    const raise = async () => {
        setBusy(true);
        setError(null);
        const err = await pending.retry({ kind: "change_request" });
        setBusy(false);
        if (err) setError(err);
        else onClose();
    };

    return (
        <Sheet
            open
            onClose={onClose}
            title="This changes the agreed plan"
            description={`The baseline is what ${stakeholder} agreed. Choose how to handle this change. Nothing is saved until you do.`}
            width="max-w-xl"
            actions={
                mode === "apply" ? (
                    <>
                        {!crOnly && pending.policy !== "inform_only" && (
                            <Button size="md" color="tertiary" onClick={() => setMode("choose")}>
                                Back
                            </Button>
                        )}
                        {pending.policy === "inform_only" && (
                            <Button size="md" color="tertiary" isDisabled={busy} onClick={raise}>
                                Raise a change request
                            </Button>
                        )}
                        <Button size="md" color="secondary" onClick={onClose}>
                            Undo
                        </Button>
                        <Button size="md" isLoading={busy} showTextWhileLoading onClick={apply}>
                            Apply now
                        </Button>
                    </>
                ) : (
                    <Button size="md" color="secondary" onClick={onClose}>
                        Undo
                    </Button>
                )
            }
        >
            <div className="rounded-lg bg-secondary p-3">
                <p className="text-xs font-semibold tracking-wide text-tertiary uppercase">What changes</p>
                <ul className="mt-1.5 flex flex-col gap-1">
                    {pending.changes.map((c) => (
                        <li key={c} className="text-sm text-primary">
                            {c}
                        </li>
                    ))}
                </ul>
            </div>
            {error && <FormAlert tone="error">{error}</FormAlert>}
            {mode === "choose" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                    <button
                        type="button"
                        disabled={crOnly}
                        onClick={() => setMode("apply")}
                        className="flex flex-col gap-1 rounded-xl p-4 text-left ring-1 ring-secondary transition ring-inset hover:bg-primary_hover hover:ring-brand disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <CheckCircle className="size-5 text-fg-brand-primary" />
                        <span className="mt-1 font-display text-md font-semibold text-primary">Apply now</span>
                        <span className="text-sm text-tertiary">
                            Already agreed by email, call or in a meeting. Saved as a new baseline with a record, and {stakeholder} is informed.
                        </span>
                        {crOnly && <span className="text-sm font-medium text-warning-primary">This project sends every change through a change request.</span>}
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={raise}
                        className="flex flex-col gap-1 rounded-xl p-4 text-left ring-1 ring-secondary transition ring-inset hover:bg-primary_hover hover:ring-brand disabled:cursor-wait"
                    >
                        <FileCheck02 className="size-5 text-fg-brand-primary" />
                        <span className="mt-1 font-display text-md font-semibold text-primary">Raise a change request</span>
                        <span className="text-sm text-tertiary">
                            Nothing changes yet. The request opens with this change filled in, to assess and agree with {stakeholder} first.
                        </span>
                    </button>
                </div>
            ) : (
                <div className="flex flex-col gap-4">
                    <div>
                        <label htmlFor="apply-reason" className="mb-1.5 block text-sm font-medium text-secondary">
                            Why did it change?
                        </label>
                        <textarea
                            id="apply-reason"
                            rows={2}
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            className="w-full rounded-lg px-3 py-2 text-sm shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                            placeholder="For example: the client asked to move launch after Diwali"
                        />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                            <label htmlFor="apply-who" className="mb-1.5 block text-sm font-medium text-secondary">
                                Who agreed?
                            </label>
                            {clientPeople.length > 0 && (
                                <select id="apply-who" className={field} value={who} onChange={(e) => setWho(e.target.value)}>
                                    {clientPeople.map((c) => (
                                        <option key={c.userId} value={c.userId}>
                                            {c.name}
                                        </option>
                                    ))}
                                    <option value="typed">Someone else</option>
                                </select>
                            )}
                            {typedName && (
                                <input
                                    id={clientPeople.length ? "apply-who-name" : "apply-who"}
                                    aria-label="Name of who agreed"
                                    className={cx(field, clientPeople.length > 0 && "mt-2")}
                                    value={typed}
                                    onChange={(e) => setTyped(e.target.value)}
                                    placeholder="Their name"
                                />
                            )}
                        </div>
                        <div>
                            <label htmlFor="apply-when" className="mb-1.5 block text-sm font-medium text-secondary">
                                When?
                            </label>
                            <input id="apply-when" type="date" className={field} value={when} onChange={(e) => setWhen(e.target.value)} />
                        </div>
                    </div>
                    <fieldset>
                        <legend className="mb-1.5 text-sm font-medium text-secondary">How?</legend>
                        <div className="flex flex-wrap gap-2">
                            {HOW.map(([v, l]) => (
                                <button
                                    key={v}
                                    type="button"
                                    aria-pressed={how === v}
                                    onClick={() => setHow(v)}
                                    className={cx(
                                        "rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition ring-inset",
                                        how === v
                                            ? "bg-brand-primary text-brand-secondary ring-brand-200"
                                            : "text-secondary ring-primary hover:bg-primary_hover",
                                    )}
                                >
                                    {l}
                                </button>
                            ))}
                        </div>
                    </fieldset>
                    <p className="text-sm text-tertiary">Attaching the email as a file arrives with change control. For now, mention where it is in Why.</p>
                </div>
            )}
        </Sheet>
    );
};

/* ------------------------------------ Approve ------------------------------------ */

type CheckItem = { code: string; text: string; itemIds: string[] };

export const ApproveDialog = ({
    open,
    mustFix,
    outstanding,
    itemCount,
    span,
    busy,
    onClose,
    onApprove,
    onShow,
}: {
    open: boolean;
    mustFix: CheckItem[];
    outstanding: CheckItem[];
    itemCount: number;
    span: string;
    busy: boolean;
    onClose: () => void;
    onApprove: () => void;
    onShow: (ids: string[]) => void;
}) => (
    <Sheet
        open={open}
        onClose={onClose}
        title={mustFix.length ? "Fix these before approving" : "Approve the plan as baseline v1"}
        description={
            mustFix.length
                ? "These stop the plan from being a usable baseline."
                : `The plan is saved as it is now (${itemCount} items, ${span}). Progress and changes are measured against it. Details can still be open.`
        }
        width="max-w-xl"
        actions={
            <>
                <Button size="md" color="secondary" onClick={onClose}>
                    {mustFix.length ? "Back to the plan" : "Not yet"}
                </Button>
                <Button size="md" iconLeading={CheckCircle} isDisabled={mustFix.length > 0} isLoading={busy} showTextWhileLoading onClick={onApprove}>
                    Approve plan
                </Button>
            </>
        }
    >
        {mustFix.length > 0 && (
            <section aria-labelledby="must-fix">
                <h3 id="must-fix" className="text-sm font-semibold text-error-primary">
                    Must fix
                </h3>
                <ul className="mt-2 flex flex-col gap-2">
                    {mustFix.map((m) => (
                        <li key={m.code} className="flex items-start gap-2 rounded-lg bg-error-primary p-3 text-sm text-error-primary">
                            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                            <span className="flex-1">{m.text}</span>
                            {m.itemIds.length > 0 && (
                                <button type="button" onClick={() => onShow(m.itemIds)} className="shrink-0 font-semibold underline underline-offset-2">
                                    Show
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            </section>
        )}
        <section aria-labelledby="outstanding">
            <h3 id="outstanding" className="text-sm font-semibold text-secondary">
                Outstanding planning items {outstanding.length ? `(${outstanding.length})` : ""}
            </h3>
            {outstanding.length === 0 ? (
                <p className="mt-1 text-sm text-tertiary">None. Every task has dates and an owner.</p>
            ) : (
                <>
                    <p className="mt-0.5 text-sm text-tertiary">These don't block approval. They stay on the project overview as a checklist.</p>
                    <ul className="mt-2 flex flex-col gap-1.5">
                        {outstanding.map((o) => (
                            <li key={o.code} className="flex items-start gap-2 rounded-lg px-3 py-2 text-sm text-secondary ring-1 ring-secondary ring-inset">
                                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning-solid" />
                                <span className="flex-1">{o.text}</span>
                                {o.itemIds.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => onShow(o.itemIds)}
                                        className="shrink-0 font-semibold text-brand-secondary hover:underline"
                                    >
                                        Show
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
        {mustFix.length === 0 && (
            <div className="flex items-start gap-3 rounded-lg bg-secondary p-3 text-sm text-tertiary">
                <Send01 className="mt-0.5 size-4 shrink-0 text-fg-quaternary" />
                <span>
                    After approval you'll be able to send the plan to the client to acknowledge or approve.{" "}
                    <span className="font-medium text-secondary">Coming with the client portal.</span> Their response is recorded on the baseline, never
                    required for it.
                </span>
            </div>
        )}
    </Sheet>
);

/* ------------------------------------ AI draft ------------------------------------ */

export type DraftChoice = { documentIds: string[] | null; startDate: string; detail: "milestones" | "tasks"; mode: "add" | "replace" };

export const DraftDialog = ({
    open,
    sources,
    projectStart,
    hasPlan,
    busy,
    onClose,
    onDraft,
}: {
    open: boolean;
    sources: { id: string; title: string; outcome: string | null }[];
    projectStart: string | null;
    hasPlan: boolean;
    busy: boolean;
    onClose: () => void;
    onDraft: (choice: DraftChoice) => void;
}) => {
    const readable = sources.filter((s) => s.outcome === "read" || s.outcome === "not_project");
    const [picked, setPicked] = useState<Set<string>>(new Set(readable.filter((s) => s.outcome === "read").map((s) => s.id)));
    const [start, setStart] = useState(projectStart ?? new Date().toISOString().slice(0, 10));
    const [detail, setDetail] = useState<DraftChoice["detail"]>("tasks");
    const [mode, setMode] = useState<DraftChoice["mode"]>("add");
    useEffect(() => {
        if (!open) return;
        setPicked(new Set(sources.filter((s) => s.outcome === "read").map((s) => s.id)));
        setStart(projectStart ?? new Date().toISOString().slice(0, 10));
    }, [open, sources, projectStart]);
    const radio = (on: boolean) =>
        cx(
            "flex flex-1 cursor-pointer flex-col gap-0.5 rounded-xl p-3 text-left ring-1 transition ring-inset",
            on ? "bg-brand-primary/40 ring-2 ring-brand" : "ring-secondary hover:bg-primary_hover",
        );
    const unread = sources.filter((s) => s.outcome === null || s.outcome === "unreadable");

    return (
        <Sheet
            open={open}
            onClose={onClose}
            title="Draft a plan with AI"
            description="AI drafts from what Hourswise already understood about the project. It never reads the documents again. You keep, edit or remove each item before it joins the plan."
            width="max-w-xl"
            actions={
                <>
                    <Button size="md" color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        size="md"
                        iconLeading={Stars02}
                        isLoading={busy}
                        showTextWhileLoading
                        isDisabled={!start}
                        onClick={() => onDraft({ documentIds: readable.length ? [...picked] : null, startDate: start, detail, mode })}
                        className="border-0 hw-gradient ring-0 hover:opacity-95"
                    >
                        Draft
                    </Button>
                </>
            }
        >
            <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-secondary">Sources</legend>
                {readable.length === 0 ? (
                    <p className="text-sm text-tertiary">
                        No documents have been read yet, so AI will suggest a typical plan for this kind of project. Every item will be marked Suggested.
                    </p>
                ) : (
                    <div className="flex flex-col gap-1.5">
                        {readable.map((s) => (
                            <label key={s.id} className="flex items-center gap-3 rounded-lg px-3 py-2 ring-1 ring-secondary ring-inset">
                                <input
                                    type="checkbox"
                                    className="accent-[var(--color-brand-600)]"
                                    checked={picked.has(s.id)}
                                    onChange={() => setPicked((p) => (p.has(s.id) ? new Set([...p].filter((x) => x !== s.id)) : new Set([...p, s.id])))}
                                />
                                <span className="flex-1 truncate text-sm text-primary">{s.title}</span>
                                {s.outcome === "not_project" && <span className="text-xs text-warning-primary">Not a project document</span>}
                            </label>
                        ))}
                        {picked.size === 0 && <p className="text-sm text-tertiary">With no documents ticked, AI suggests a typical plan.</p>}
                    </div>
                )}
                {unread.length > 0 && (
                    <p className="mt-1.5 text-xs text-quaternary">
                        Not read yet, so not offered: {unread.map((u) => u.title).join(", ")}. Read them in Documents first.
                    </p>
                )}
            </fieldset>
            <div>
                <label htmlFor="draft-start" className="mb-1.5 block text-sm font-medium text-secondary">
                    Start date
                </label>
                <input id="draft-start" type="date" className={field} value={start} onChange={(e) => setStart(e.target.value)} />
                <p className="mt-1 text-sm text-tertiary">AI plans from exactly this day; nothing will start before it.</p>
            </div>
            <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-secondary">Level of detail</legend>
                <div className="flex gap-2">
                    <button
                        type="button"
                        aria-pressed={detail === "milestones"}
                        onClick={() => setDetail("milestones")}
                        className={radio(detail === "milestones")}
                    >
                        <span className="text-sm font-semibold text-primary">Phases and milestones</span>
                        <span className="text-sm text-tertiary">The shape of the plan</span>
                    </button>
                    <button type="button" aria-pressed={detail === "tasks"} onClick={() => setDetail("tasks")} className={radio(detail === "tasks")}>
                        <span className="text-sm font-semibold text-primary">Down to tasks</span>
                        <span className="text-sm text-tertiary">Deliverables and tasks too</span>
                    </button>
                </div>
            </fieldset>
            {hasPlan && (
                <fieldset>
                    <legend className="mb-1.5 text-sm font-medium text-secondary">You already have a plan</legend>
                    <div className="flex gap-2">
                        <button type="button" aria-pressed={mode === "add"} onClick={() => setMode("add")} className={radio(mode === "add")}>
                            <span className="text-sm font-semibold text-primary">Add what's missing</span>
                            <span className="text-sm text-tertiary">Your items stay</span>
                        </button>
                        <button type="button" aria-pressed={mode === "replace"} onClick={() => setMode("replace")} className={radio(mode === "replace")}>
                            <span className="text-sm font-semibold text-primary">Replace the plan</span>
                            <span className="text-sm text-tertiary">Only after you finish the review</span>
                        </button>
                    </div>
                </fieldset>
            )}
        </Sheet>
    );
};

/* ------------------------------- Delete a phase ------------------------------- */

export const DeletePhaseDialog = ({
    phase,
    others,
    onClose,
    onChoose,
}: {
    phase: { id: string; title: string; count: number } | null;
    others: { id: string; title: string }[];
    onClose: () => void;
    onChoose: (choice: { moveTo: string } | "delete") => void;
}) => {
    const [moveTo, setMoveTo] = useState("");
    useEffect(() => setMoveTo(others[0]?.id ?? ""), [phase, others]);
    if (!phase) return null;
    return (
        <Sheet
            open
            onClose={onClose}
            title={`Delete ${phase.title}?`}
            description={`It has ${phase.count} item${phase.count > 1 ? "s" : ""}. Move them to another phase, or delete them with it.`}
            actions={
                <>
                    <Button size="md" color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button size="md" color="secondary-destructive" onClick={() => onChoose("delete")}>
                        Delete with its items
                    </Button>
                    {others.length > 0 && (
                        <Button size="md" isDisabled={!moveTo} onClick={() => onChoose({ moveTo })}>
                            Move and delete
                        </Button>
                    )}
                </>
            }
        >
            {others.length > 0 ? (
                <div>
                    <label htmlFor="move-to" className="mb-1.5 block text-sm font-medium text-secondary">
                        Move the items to
                    </label>
                    <select id="move-to" className={field} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                        {others.map((o) => (
                            <option key={o.id} value={o.id}>
                                {o.title}
                            </option>
                        ))}
                    </select>
                </div>
            ) : (
                <p className="text-sm text-tertiary">There's no other phase to move them to.</p>
            )}
        </Sheet>
    );
};

/* ------------------------------- Finish review ------------------------------- */

export const FinishReviewDialog = ({
    counts,
    busy,
    onClose,
    onFinish,
}: {
    counts: { kept: number; discarded: number; replaced: number } | null;
    busy: boolean;
    onClose: () => void;
    onFinish: () => void;
}) => {
    if (!counts) return null;
    return (
        <Sheet
            open
            onClose={onClose}
            title="Finish the review?"
            description="Kept items join the plan. Removed items, and items you didn't review, are discarded."
            actions={
                <>
                    <Button size="md" color="secondary" onClick={onClose}>
                        Keep reviewing
                    </Button>
                    <Button size="md" isLoading={busy} showTextWhileLoading onClick={onFinish}>
                        Finish review
                    </Button>
                </>
            }
        >
            <ul className="flex flex-col gap-1.5 text-sm">
                <li className="text-primary">
                    <span className="font-semibold">{counts.kept}</span> item{counts.kept === 1 ? "" : "s"} join the plan
                </li>
                <li className={counts.discarded ? "text-warning-primary" : "text-tertiary"}>
                    <span className="font-semibold">{counts.discarded}</span> item{counts.discarded === 1 ? " is" : "s are"} discarded
                </li>
                {counts.replaced > 0 && (
                    <li className="text-error-primary">
                        Your current plan's <span className="font-semibold">{counts.replaced}</span> item{counts.replaced === 1 ? " is" : "s are"} replaced
                    </li>
                )}
            </ul>
        </Sheet>
    );
};
