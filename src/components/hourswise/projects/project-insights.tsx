"use client";

import { useState, useTransition } from "react";
import { ArrowRight, Copy01, RefreshCw01, Stars02, XClose } from "@untitledui/icons";
import { dismissStepAction, generateSummaryAction, refreshStepsAction } from "@/app/(app)/projects/[id]/insight-actions";
import { FormAlert } from "@/components/hourswise/forms";
import { AIUnavailableNotice, InlineSpinner } from "@/components/hourswise/states";
import type { NextStepsView, SummaryView } from "@/server/services/project-insight-service";
import { cx } from "@/utils/cx";

const when = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again.", aiOff: false };

const AiButton = ({ onClick, pending, children, disabled }: { onClick: () => void; pending: boolean; children: React.ReactNode; disabled?: boolean }) => (
    <button
        type="button"
        onClick={onClick}
        disabled={pending || disabled}
        className="inline-flex items-center gap-1.5 rounded-lg hw-gradient px-3 py-1.5 text-sm font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-60"
    >
        {pending ? <InlineSpinner /> : <Stars02 className="size-4" />}
        {children}
    </button>
);

/** AI summary (M05.06): on request only; Copy and Regenerate; "Out of date" when the project changed. */
export const SummaryCard = ({ projectId, initial, preview = false }: { projectId: string; initial: SummaryView; preview?: boolean }) => {
    const [view, setView] = useState(initial);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [pending, start] = useTransition();
    const run = () =>
        start(async () => {
            if (preview) return;
            setError(null);
            const r = await generateSummaryAction(projectId).catch(() => unreachable);
            if (r.ok) setView(r.summary);
            else if (r.aiOff) setView((v) => ({ ...v, ai: { available: false, message: r.message } }));
            else setError(r.message);
        });
    const copy = () => {
        if (!view.content) return;
        navigator.clipboard?.writeText(view.content).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        });
    };

    return (
        <section className="hw-rise rounded-xl border border-secondary p-5" aria-label="AI summary">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <h2 className="font-display text-md font-semibold text-primary">AI summary</h2>
                    {view.content && view.outOfDate && (
                        <span className="rounded-full bg-warning-primary px-2 py-0.5 text-xs font-medium text-warning-primary">Out of date</span>
                    )}
                </div>
                {view.content && (
                    <div className="flex items-center gap-1">
                        <button
                            type="button"
                            onClick={copy}
                            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold text-tertiary transition hover:bg-primary_hover hover:text-secondary"
                        >
                            <Copy01 className="size-4" /> {copied ? "Copied" : "Copy"}
                        </button>
                        {view.ai.available && (
                            <button
                                type="button"
                                onClick={run}
                                disabled={pending}
                                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold text-brand-secondary transition hover:bg-primary_hover disabled:opacity-60"
                            >
                                {pending ? <InlineSpinner /> : <RefreshCw01 className="size-4" />} Regenerate
                            </button>
                        )}
                    </div>
                )}
            </div>
            {error && (
                <div className="mb-3">
                    <FormAlert>{error}</FormAlert>
                </div>
            )}
            {view.content ? (
                <>
                    <div className="flex flex-col gap-1.5 text-sm text-secondary">
                        {view.content.split("\n").map((line, i) => (
                            <p key={i} className={cx(i === 0 && "font-medium text-primary")}>
                                {line}
                            </p>
                        ))}
                    </div>
                    <p className="mt-3 text-xs text-quaternary">
                        Written by AI from this project's records on {when(view.createdAt)}. Check before you share it.
                    </p>
                </>
            ) : view.ai.available ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-tertiary">A 5 to 8 line summary of where the project stands, from what Hourswise already holds.</p>
                    <AiButton onClick={run} pending={pending}>
                        Summarise
                    </AiButton>
                </div>
            ) : null}
            {!view.ai.available && (
                <div className={cx(view.content && "mt-3")}>
                    <AIUnavailableNotice
                        message={view.ai.message ?? "AI is unavailable right now."}
                        manualAction={
                            <a href={`/projects/${projectId}/plan`} className="text-sm font-semibold text-brand-secondary">
                                Open the plan
                            </a>
                        }
                    />
                </div>
            )}
        </section>
    );
};

/** Next steps (M05.08): up to 3, each with a reason and source; Do it, Add as action item (M09.02), Dismiss. */
export const NextStepsCard = ({
    projectId,
    initial,
    canAct,
    preview = false,
}: {
    projectId: string;
    initial: NextStepsView;
    canAct: boolean;
    preview?: boolean;
}) => {
    const [view, setView] = useState(initial);
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const refresh = () =>
        start(async () => {
            if (preview) return;
            setError(null);
            const r = await refreshStepsAction(projectId).catch(() => unreachable);
            if (r.ok) setView(r.steps);
            else if (r.aiOff) setView((v) => ({ ...v, ai: { available: false, message: r.message } }));
            else setError(r.message);
        });
    const dismiss = (key: string) =>
        start(async () => {
            setView((v) => ({ ...v, steps: v.steps.filter((s) => s.key !== key) }));
            if (preview) return;
            const r = await dismissStepAction(projectId, key).catch(() => unreachable);
            if (!r.ok) setError(r.message);
        });

    return (
        <section className="hw-rise rounded-xl border border-secondary p-5" aria-label="Next steps">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <h2 className="font-display text-md font-semibold text-primary">Next steps</h2>
                    {view.byAi && view.outOfDate && (
                        <span className="rounded-full bg-warning-primary px-2 py-0.5 text-xs font-medium text-warning-primary">Out of date</span>
                    )}
                </div>
                {canAct && view.ai.available && (
                    <AiButton onClick={refresh} pending={pending}>
                        {view.byAi ? "Suggest again" : "Suggest with AI"}
                    </AiButton>
                )}
            </div>
            {error && (
                <div className="mb-3">
                    <FormAlert>{error}</FormAlert>
                </div>
            )}
            {view.steps.length === 0 ? (
                <p className="text-sm text-tertiary">Nothing needs doing right now.</p>
            ) : (
                <ul className="flex flex-col divide-y divide-secondary">
                    {view.steps.map((s) => (
                        <li key={s.key} className="flex flex-wrap items-start gap-3 py-3 first:pt-0 last:pb-0">
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-primary">{s.title}</p>
                                <p className="text-sm text-tertiary">{s.reason}</p>
                                <p className="mt-0.5 text-xs text-quaternary">Source: {s.source}</p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                                <a
                                    href={s.href}
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold text-brand-secondary transition hover:bg-primary_hover"
                                >
                                    Do it <ArrowRight className="size-4" />
                                </a>
                                {canAct && (
                                    <a
                                        href={preview ? "#" : `/projects/${projectId}/team/actions?new=1&source=next_step&title=${encodeURIComponent(s.title)}`}
                                        className="rounded-lg px-2 py-1 text-sm font-semibold text-tertiary transition hover:bg-primary_hover hover:text-secondary"
                                    >
                                        Add as action item
                                    </a>
                                )}
                                {canAct && (
                                    <button
                                        type="button"
                                        aria-label={`Dismiss ${s.title}`}
                                        onClick={() => dismiss(s.key)}
                                        className="rounded-lg p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                    >
                                        <XClose className="size-4" />
                                    </button>
                                )}
                            </div>
                        </li>
                    ))}
                </ul>
            )}
            <p className="mt-3 text-xs text-quaternary">
                {view.byAi ? `Picked by AI from the project's open items on ${when(view.createdAt)}.` : "Worked out from the project's open items."}
                {!view.ai.available && view.ai.message ? ` ${view.ai.message}` : ""}
            </p>
        </section>
    );
};
