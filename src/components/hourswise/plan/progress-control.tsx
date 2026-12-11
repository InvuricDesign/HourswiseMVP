"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateProgressAction } from "@/app/(app)/execution-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { SEVERITIES, SEVERITY_LABELS, type Severity, WAITING_ON, WAITING_ON_LABELS, type WaitingOn } from "@/server/domain/risk";
import { cx } from "@/utils/cx";

type ProgressStatus = "not_started" | "in_progress" | "done" | "blocked" | "cancelled";
const STATUS_LABELS: Record<ProgressStatus, string> = {
    not_started: "Not started",
    in_progress: "In progress",
    done: "Done",
    blocked: "Blocked",
    cancelled: "Cancelled",
};
const QUICK: ProgressStatus[] = ["not_started", "in_progress", "done", "blocked"];
const field = "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";

/**
 * Task progress (M08.01): status plus percent in steps of 10 for work in progress. Blocked asks what is blocking it
 * and who or what it waits on, and raises a blocker (M10.01). Only the owner and the PM see this as editable.
 */

/** A status choice chip (here and in the daily check-in): green when Done, red when Blocked, brand for the others. */
export const statusChipClass = (s: string, chosen: boolean) =>
    cx(
        "rounded-full px-2.5 py-1 text-xs font-semibold ring-1 transition",
        chosen
            ? s === "done"
                ? "ring-success-200 bg-success-primary text-success-primary"
                : s === "blocked"
                  ? "ring-error-200 bg-error-primary text-error-primary"
                  : "bg-brand-primary text-brand-secondary ring-brand-200"
            : "bg-primary text-tertiary ring-secondary hover:bg-primary_hover hover:text-secondary",
    );

export const ProgressControl = ({
    item,
    source,
    members = [],
    canUpdate,
    compact = false,
    preview = false,
    onDone,
}: {
    item: { id: string; title: string; status: ProgressStatus; percentComplete: number | null };
    source: "task" | "my_work" | "check_in" | "pm";
    members?: { userId: string; name: string }[];
    canUpdate: boolean;
    compact?: boolean;
    preview?: boolean;
    onDone?: (message: string | null) => void;
}) => {
    const router = useRouter();
    const [status, setStatus] = useState<ProgressStatus>(item.status);
    const [percent, setPercent] = useState<number | null>(item.percentComplete);
    const [error, setError] = useState<string | null>(null);
    const [blocking, setBlocking] = useState(false);
    const [pending, start] = useTransition();

    const send = (
        next: ProgressStatus,
        pct: number | null,
        blocked?: { reason: string; waitingOn: WaitingOn; waitingOnText: string | null; waitingOnUserId: string | null; severity: Severity },
    ) =>
        start(async () => {
            setError(null);
            const before = { status, percent };
            setStatus(next);
            setPercent(next === "done" ? 100 : next === "not_started" || next === "cancelled" ? null : pct);
            if (preview) {
                onDone?.("This is a preview. Nothing is saved.");
                return;
            }
            const r = await updateProgressAction(item.id, { status: next, percent: pct, source, blocked }).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Try again.",
            }));
            if (!r.ok) {
                setStatus(before.status);
                setPercent(before.percent);
                setError(r.message);
                return;
            }
            setBlocking(false);
            onDone?.(r.message ?? null);
            router.refresh();
        });

    if (!canUpdate)
        return (
            <span className="text-sm text-tertiary">
                {STATUS_LABELS[status]}
                {status === "in_progress" && percent !== null ? `, ${percent}%` : ""}
            </span>
        );

    return (
        <div className="flex flex-col gap-2">
            <div className={cx("flex flex-wrap items-center gap-1.5", compact && "justify-end")} role="group" aria-label={`Progress of ${item.title}`}>
                {QUICK.map((s) => (
                    <button
                        key={s}
                        type="button"
                        disabled={pending}
                        aria-pressed={status === s}
                        onClick={() => (s === "blocked" ? setBlocking(true) : s !== status && send(s, s === "in_progress" ? (percent ?? null) : null))}
                        className={cx(statusChipClass(s, status === s), "disabled:opacity-60")}
                    >
                        {STATUS_LABELS[s]}
                    </button>
                ))}
                {!compact && status !== "cancelled" && (
                    <button
                        type="button"
                        disabled={pending}
                        onClick={() => send("cancelled", null)}
                        className="rounded-full px-2.5 py-1 text-xs font-semibold text-quaternary transition hover:text-secondary"
                    >
                        Cancel task
                    </button>
                )}
            </div>
            {(status === "in_progress" || (status === "blocked" && percent !== null)) && (
                <div className={cx("flex items-center gap-2", compact && "justify-end")}>
                    <input
                        type="range"
                        min={0}
                        max={100}
                        step={10}
                        value={percent ?? 50}
                        disabled={pending}
                        aria-label="Percent complete"
                        onChange={(e) => setPercent(Number(e.target.value))}
                        onPointerUp={(e) => send(status, Number((e.target as HTMLInputElement).value))}
                        onKeyUp={(e) =>
                            ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) && send(status, Number((e.target as HTMLInputElement).value))
                        }
                        className="w-32 accent-[var(--color-brand-600)]"
                    />
                    <span className="w-16 text-xs text-tertiary tabular-nums">{percent === null ? "Not set" : `${percent}%`}</span>
                </div>
            )}
            {error && <p className="text-xs text-error-primary">{error}</p>}
            <BlockedDialog
                open={blocking}
                title={item.title}
                members={members}
                pending={pending}
                onClose={() => setBlocking(false)}
                onSubmit={(b) => send("blocked", percent, b)}
            />
        </div>
    );
};

/** "What is blocking it?" (M08.01, M10.01). The blocker is raised with the task linked. */
const BlockedDialog = ({
    open,
    title,
    members,
    pending,
    onClose,
    onSubmit,
}: {
    open: boolean;
    title: string;
    members: { userId: string; name: string }[];
    pending: boolean;
    onClose: () => void;
    onSubmit: (b: { reason: string; waitingOn: WaitingOn; waitingOnText: string | null; waitingOnUserId: string | null; severity: Severity }) => void;
}) => {
    const [reason, setReason] = useState("");
    const [waitingOn, setWaitingOn] = useState<WaitingOn>("teammate");
    const [who, setWho] = useState("");
    const [text, setText] = useState("");
    const [severity, setSeverity] = useState<Severity>("medium");
    const [error, setError] = useState<string | null>(null);
    const submit = () => {
        if (!reason.trim()) return setError("Say what is blocking it.");
        setError(null);
        onSubmit({
            reason: reason.trim(),
            waitingOn,
            waitingOnText: text.trim() || null,
            waitingOnUserId: waitingOn === "teammate" && who ? who : null,
            severity,
        });
    };
    return (
        <Sheet
            open={open}
            onClose={onClose}
            title="What is blocking it?"
            description={`${title} will show as Blocked, and a blocker goes to the project's register so your PM can act on it.`}
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={pending} onClick={submit}>
                        Mark blocked
                    </Button>
                </>
            }
        >
            {error && <FormAlert>{error}</FormAlert>}
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">What is blocking it</span>
                <input
                    className={field}
                    value={reason}
                    maxLength={200}
                    autoFocus
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="For example: waiting for the client's brand assets"
                />
            </label>
            <fieldset className="flex flex-col gap-1.5 text-sm">
                <legend className="mb-1.5 font-medium text-secondary">Waiting on</legend>
                <div className="flex flex-wrap gap-2">
                    {WAITING_ON.map((w) => (
                        <button
                            key={w}
                            type="button"
                            aria-pressed={waitingOn === w}
                            onClick={() => setWaitingOn(w)}
                            className={cx(
                                "rounded-full px-3 py-1 text-sm ring-1 transition",
                                waitingOn === w
                                    ? "bg-brand-primary font-semibold text-brand-secondary ring-brand-200"
                                    : "text-secondary ring-secondary hover:bg-primary_hover",
                            )}
                        >
                            {WAITING_ON_LABELS[w]}
                        </button>
                    ))}
                </div>
            </fieldset>
            {waitingOn === "teammate" && members.length > 0 ? (
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Who</span>
                    <select className={field} value={who} onChange={(e) => setWho(e.target.value)}>
                        <option value="">Choose a teammate</option>
                        {members.map((m) => (
                            <option key={m.userId} value={m.userId}>
                                {m.name}
                            </option>
                        ))}
                    </select>
                </label>
            ) : (
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Who or what (optional)</span>
                    <input
                        className={field}
                        value={text}
                        maxLength={200}
                        onChange={(e) => setText(e.target.value)}
                        placeholder={waitingOn === "client" ? "For example: Charito at Flick" : "For example: the payment gateway vendor"}
                    />
                </label>
            )}
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">How serious is it</span>
                <select className={field} value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
                    {SEVERITIES.map((s) => (
                        <option key={s} value={s}>
                            {SEVERITY_LABELS[s]}
                        </option>
                    ))}
                </select>
            </label>
        </Sheet>
    );
};
