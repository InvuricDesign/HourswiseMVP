"use client";

import { useState, useTransition } from "react";
import { AlertCircle, ArrowRight, Edit05, Flag05 } from "@untitledui/icons";
import { setHealthNoteAction } from "@/app/(app)/projects/[id]/insight-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { HEALTH_LABEL, type HealthLevel, type HealthView } from "@/server/domain/health";
import { cx } from "@/utils/cx";

const TONE: Record<HealthLevel, { dot: string; pill: string }> = {
    off_track: { dot: "bg-error-solid", pill: "bg-error-primary text-error-primary ring-error-200" },
    at_risk: { dot: "bg-warning-solid", pill: "bg-warning-primary text-warning-primary ring-warning-200" },
    on_track: { dot: "bg-success-solid", pill: "bg-success-primary text-success-primary ring-success-200" },
    no_data: { dot: "bg-fg-quaternary", pill: "bg-secondary text-tertiary ring-secondary" },
};

/** The health pill used on the overview, the Projects list and Home. */
export const HealthPill = ({ level, size = "md" }: { level: HealthLevel; size?: "sm" | "md" }) => (
    <span
        className={cx(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full font-medium ring-1 ring-inset",
            TONE[level].pill,
            size === "sm" ? "px-2 py-0.5 text-xs" : "px-2.5 py-0.5 text-sm",
        )}
    >
        <span className={cx("size-1.5 rounded-full", TONE[level].dot)} />
        {HEALTH_LABEL[level]}
    </span>
);

const day = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "?");
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

type Note = { text: string; byName: string | null; at: string } | null;

/** Health with its reasons, the PM's note beside it, and when it was worked out (M05.05). */
export const HealthCard = ({ projectId, health, note, canNote }: { projectId: string; health: HealthView; note: Note; canNote: boolean }) => {
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState(note?.text ?? "");
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const save = (value: string) =>
        start(async () => {
            setError(null);
            const r = await setHealthNoteAction(projectId, value).catch(() => ({ ok: false as const, message: "We couldn't reach Hourswise. Try again." }));
            if (r.ok) setEditing(false);
            else setError(r.message);
        });

    return (
        <section className="hw-rise rounded-xl border border-secondary p-5" id="health" aria-label="Health">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <h2 className="font-display text-md font-semibold text-primary">Health</h2>
                    <HealthPill level={health.level} />
                    {health.basedOnOutdated && <span className="text-xs font-medium text-warning-primary">Based on outdated updates</span>}
                </div>
                <span className="text-xs text-quaternary">Calculated at {time(health.computedAt)}</span>
            </div>

            {health.level === "no_data" ? (
                <p className="mt-3 text-sm text-tertiary">
                    Health is measured once the plan is approved.{" "}
                    <a href={`/projects/${projectId}/plan`} className="font-semibold text-brand-secondary hover:underline">
                        Open the plan
                    </a>
                </p>
            ) : health.reasons.length === 0 ? (
                <p className="mt-3 text-sm text-tertiary">
                    {health.startsIn !== null ? `Starts in ${health.startsIn} day${health.startsIn === 1 ? "" : "s"}. ` : ""}Nothing is flagged.
                </p>
            ) : (
                <ul className="mt-3 flex flex-col gap-1">
                    {health.reasons.map((r) => (
                        <li key={r.text}>
                            <a
                                href={r.itemId ? `/projects/${projectId}/plan?item=${r.itemId}` : `/projects/${projectId}/plan`}
                                className="-mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-secondary transition hover:bg-primary_hover"
                            >
                                <AlertCircle className={cx("size-4 shrink-0", r.level === "off_track" ? "text-fg-error-primary" : "text-fg-warning-primary")} />
                                <span className="flex-1">{r.text}</span>
                                <ArrowRight className="size-4 text-fg-quaternary" />
                            </a>
                        </li>
                    ))}
                </ul>
            )}

            <div className="mt-4 border-t border-secondary pt-3">
                {error && (
                    <div className="mb-2">
                        <FormAlert>{error}</FormAlert>
                    </div>
                )}
                {editing ? (
                    <div className="flex flex-col gap-2">
                        <label htmlFor="health-note" className="text-sm font-medium text-secondary">
                            Note on health
                        </label>
                        <textarea
                            id="health-note"
                            value={text}
                            maxLength={500}
                            rows={2}
                            autoFocus
                            onChange={(e) => setText(e.target.value)}
                            placeholder="For example: Client agreed the new date on a call"
                            className="w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                        />
                        <p className="text-xs text-quaternary">Shown beside health. It doesn't change the calculated health.</p>
                        <div className="flex gap-2">
                            <Button size="sm" isLoading={pending} onClick={() => save(text)}>
                                Save note
                            </Button>
                            <Button size="sm" color="secondary" isDisabled={pending} onClick={() => setEditing(false)}>
                                Cancel
                            </Button>
                            {note && (
                                <Button size="sm" color="tertiary" isDisabled={pending} onClick={() => save("")}>
                                    Remove note
                                </Button>
                            )}
                        </div>
                    </div>
                ) : note ? (
                    <div className="flex items-start gap-3">
                        <p className="flex-1 text-sm text-secondary">
                            <span className="font-medium text-primary">PM note:</span> {note.text}
                            <span className="ml-2 text-xs text-quaternary">
                                {note.byName ? `${note.byName}, ` : ""}
                                {day(note.at.slice(0, 10))}
                            </span>
                        </p>
                        {canNote && (
                            <button
                                type="button"
                                onClick={() => setEditing(true)}
                                className="shrink-0 text-sm font-semibold text-brand-secondary hover:underline"
                            >
                                Edit
                            </button>
                        )}
                    </div>
                ) : canNote ? (
                    <button
                        type="button"
                        onClick={() => setEditing(true)}
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-tertiary transition hover:text-secondary"
                    >
                        <Edit05 className="size-4" /> Add a note on health
                    </button>
                ) : (
                    <p className="text-xs text-quaternary">No note from the PM.</p>
                )}
            </div>
        </section>
    );
};

const Bar = ({ value, className }: { value: number; className: string }) => (
    <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
        <div className={cx("h-full rounded-full", className)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
);

/** Planned against actual, as of today, against the baseline; days ahead or behind on the end date. */
export const ProgressCard = ({ projectId, health }: { projectId: string; health: HealthView }) => {
    const p = health.progress;
    return (
        <section className="hw-rise rounded-xl border border-secondary p-5" aria-label="Progress">
            <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="font-display text-md font-semibold text-primary">Progress</h2>
                <a href={`/projects/${projectId}/plan`} className="text-sm font-semibold text-brand-secondary hover:underline">
                    Open plan
                </a>
            </div>
            {p.planned === null || p.actual === null ? (
                <p className="text-sm text-tertiary">Progress is measured against the approved plan. It shows here once the plan is approved.</p>
            ) : (
                <div className="flex flex-col gap-3">
                    <div className="flex items-center gap-3 text-sm">
                        <span className="w-28 shrink-0 text-tertiary">Planned by today</span>
                        <Bar value={p.planned} className="bg-quaternary" />
                        <span className="w-10 shrink-0 text-right font-medium text-secondary tabular-nums">{p.planned}%</span>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                        <span className="w-28 shrink-0 text-tertiary">Done</span>
                        <Bar value={p.actual} className="bg-brand-solid" />
                        <span className="w-10 shrink-0 text-right font-medium text-primary tabular-nums">{p.actual}%</span>
                    </div>
                    {p.daysAhead !== null && (
                        <p className={cx("text-sm", p.daysAhead < 0 ? "text-warning-primary" : "text-tertiary")}>
                            {p.daysAhead === 0
                                ? `On schedule for ${day(p.baselineEnd)}.`
                                : p.daysAhead > 0
                                  ? `${p.daysAhead} working day${p.daysAhead === 1 ? "" : "s"} ahead: forecast end ${day(p.forecastEnd)}, agreed ${day(p.baselineEnd)}.`
                                  : `${-p.daysAhead} working day${p.daysAhead === -1 ? "" : "s"} behind: forecast end ${day(p.forecastEnd)}, agreed ${day(p.baselineEnd)}.`}
                        </p>
                    )}
                </div>
            )}
        </section>
    );
};

const STATE = {
    on_time: { label: "On time", cls: "text-success-primary" },
    at_risk: { label: "At risk", cls: "text-warning-primary" },
    late: { label: "Late", cls: "text-error-primary" },
} as const;

/** The next 3 milestones with date, owner and on time, at risk or late. */
export const MilestonesCard = ({ projectId, health, owners }: { projectId: string; health: HealthView; owners: Record<string, string> }) => (
    <section className="hw-rise rounded-xl border border-secondary p-5" aria-label="Next milestones">
        <h2 className="mb-3 font-display text-md font-semibold text-primary">Next milestones</h2>
        {health.nextMilestones.length === 0 ? (
            <p className="text-sm text-tertiary">
                No milestones ahead.{" "}
                <a href={`/projects/${projectId}/plan`} className="font-semibold text-brand-secondary hover:underline">
                    Add one in the plan
                </a>
            </p>
        ) : (
            <ul className="-mx-2 flex flex-col">
                {health.nextMilestones.map((m) => (
                    <li key={m.id}>
                        <a
                            href={`/projects/${projectId}/plan?item=${m.id}`}
                            className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm transition hover:bg-primary_hover"
                        >
                            <Flag05 className="size-4 shrink-0 text-fg-quaternary" />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium text-primary">{m.title}</span>
                                <span className="block text-xs text-tertiary">
                                    {day(m.date)}
                                    {m.ownerId ? `, ${owners[m.ownerId] ?? "Owner"}` : ", no owner"}
                                </span>
                            </span>
                            <span className={cx("shrink-0 text-xs font-semibold", STATE[m.state].cls)}>{STATE[m.state].label}</span>
                        </a>
                    </li>
                ))}
            </ul>
        )}
    </section>
);
