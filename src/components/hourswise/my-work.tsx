"use client";

import { useState, useTransition } from "react";
import { CheckSquare, ClipboardCheck, Flag05, Package, Target04 } from "@untitledui/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { updateActionAction } from "@/app/(app)/coordination-actions";
import { Button } from "@/components/base/buttons/button";
import { PageFrame } from "@/components/hourswise/app-shell";
import { FormAlert } from "@/components/hourswise/forms";
import { ProgressControl } from "@/components/hourswise/plan/progress-control";
import type { AssignedItem } from "@/server/ports";
import { cx } from "@/utils/cx";

const ICON = { task: CheckSquare, milestone: Flag05, deliverable: Package, phase: CheckSquare } as const;
const STATUS: Record<AssignedItem["status"], string> = {
    not_started: "Not started",
    in_progress: "In progress",
    done: "Done",
    blocked: "Blocked",
    cancelled: "Cancelled",
};
const fmt = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null);

/** Requests I'm chasing (M04.04, PM version): client actions waiting on the client, or on me to confirm. */
export type ChasingRow = {
    id: string;
    projectId: string;
    projectName: string;
    title: string;
    ownerLabel: string | null;
    dueDate: string | null;
    status: "open" | "waiting" | "done" | "cancelled";
    daysOverdue: number;
};

export type MyActionRow = { id: string; projectId: string; projectName: string; title: string; dueDate: string | null };
type Row = ({ kind: "task" } & AssignedItem) | ({ kind: "action" } & MyActionRow);
export type MyWorkGroupsData = { today: Row[]; upcoming: Row[]; waiting: Row[]; later: Row[] };

const GROUPS: { key: keyof MyWorkGroupsData; title: string; empty: string }[] = [
    { key: "today", title: "Today", empty: "Nothing due today. Pick something from Upcoming." },
    { key: "upcoming", title: "Upcoming", empty: "Nothing due in the next 7 working days." },
    { key: "waiting", title: "Waiting on others", empty: "Nothing you're blocked on." },
    { key: "later", title: "Later", empty: "" },
];

/** Builds the groups from a flat list (used by the gallery and tests); the page passes groups worked out on the server. */
export const toRows = (items: AssignedItem[]): Row[] => items.map((i) => ({ kind: "task" as const, ...i }));

/**
 * My work (Spec A M04.04): Today, Upcoming, Waiting on others and Later, across projects. Tasks update in place; action
 * items are marked done in place. Today follows the PM's Priority Board order (Ankit, 8 Dec 2026).
 */
export const MyWorkList = ({
    groups,
    today,
    stale = {},
    checkIn = null,
    chasing = [],
    preview = false,
}: {
    chasing?: ChasingRow[];
    groups: MyWorkGroupsData;
    today: string;
    /** Stale-Task Flag (M08.06): item id to "No update for 4 working days". */
    stale?: Record<string, string>;
    /** Today's check-in when it still waits for an answer (M08.03). */
    checkIn?: { dayLabel: string; missed: boolean } | null;
    preview?: boolean;
}) => {
    const [notice, setNotice] = useState<string | null>(null);
    return (
        <PageFrame title="My work" description="The work you own, across every project. Today follows your PMs' priorities.">
            <div className="flex flex-col gap-6">
                {checkIn && (
                    <div className="flex hw-rise flex-wrap items-center gap-3 rounded-xl border border-secondary bg-secondary px-4 py-3">
                        <ClipboardCheck className="size-5 text-fg-brand-primary" />
                        <p className="min-w-0 flex-1 text-sm text-secondary">
                            <span className="font-semibold text-primary">Your check-in for {checkIn.dayLabel}</span>{" "}
                            {checkIn.missed ? "was missed. You can still answer it." : "is waiting. It takes under 2 minutes."}
                        </p>
                        <Button size="sm" href={preview ? "#" : "/check-in"}>
                            Answer check-in
                        </Button>
                    </div>
                )}
                {notice && <FormAlert tone="success">{notice}</FormAlert>}
                {GROUPS.filter((g) => g.key !== "later" || groups.later.length > 0).map((g, n) => (
                    <section
                        key={g.key}
                        className="hw-rise rounded-xl border border-secondary"
                        style={{ animationDelay: `${n * 60}ms` }}
                        aria-labelledby={`g-${g.key}`}
                    >
                        <h2
                            id={`g-${g.key}`}
                            className="flex items-center gap-2 border-b border-secondary px-5 py-3 font-display text-md font-semibold text-primary"
                        >
                            {g.title} <span className="text-sm font-normal text-tertiary">{groups[g.key].length}</span>
                        </h2>
                        {groups[g.key].length === 0 ? (
                            <p className="px-5 py-4 text-sm text-tertiary">{g.empty}</p>
                        ) : (
                            <ul className="divide-y divide-secondary">
                                {groups[g.key].map((r) =>
                                    r.kind === "task" ? (
                                        <TaskRow key={`t${r.id}`} i={r} today={today} stale={stale[r.id]} preview={preview} onDone={setNotice} />
                                    ) : (
                                        <ActionRow key={`a${r.id}`} a={r} today={today} preview={preview} onDone={setNotice} />
                                    ),
                                )}
                            </ul>
                        )}
                    </section>
                ))}
                {chasing.length > 0 && (
                    <section className="hw-rise rounded-xl border border-secondary" aria-labelledby="g-chasing">
                        <h2
                            id="g-chasing"
                            className="flex items-center gap-2 border-b border-secondary px-5 py-3 font-display text-md font-semibold text-primary"
                        >
                            Requests I&apos;m chasing <span className="text-sm font-normal text-tertiary">{chasing.length}</span>
                        </h2>
                        <ul className="divide-y divide-secondary">
                            {chasing.map((c) => (
                                <li key={c.id} data-chasing-item>
                                    <Link
                                        href={preview ? "#" : `/projects/${c.projectId}/team/actions?action=${c.id}`}
                                        className="flex flex-wrap items-center gap-3 px-5 py-3 transition hover:bg-primary_hover"
                                    >
                                        <Target04 className="size-4 shrink-0 text-fg-quaternary" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm text-primary">{c.title}</span>
                                            <span className="block truncate text-xs text-tertiary">
                                                {c.projectName}
                                                {c.ownerLabel ? `, ${c.ownerLabel}` : ""}
                                            </span>
                                        </span>
                                        <span
                                            className={cx(
                                                "shrink-0 text-right text-sm",
                                                c.status === "waiting"
                                                    ? "font-medium text-brand-secondary"
                                                    : c.daysOverdue > 0
                                                      ? "font-medium text-error-primary"
                                                      : "text-tertiary",
                                            )}
                                        >
                                            {c.status === "waiting"
                                                ? "Confirm received"
                                                : c.daysOverdue > 0
                                                  ? `${c.daysOverdue} working day${c.daysOverdue === 1 ? "" : "s"} overdue`
                                                  : c.dueDate
                                                    ? `Due ${fmt(c.dueDate)}`
                                                    : "No date"}
                                        </span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
        </PageFrame>
    );
};

const TaskRow = ({
    i,
    today,
    stale,
    preview,
    onDone,
}: {
    i: AssignedItem;
    today: string;
    stale?: string;
    preview: boolean;
    onDone: (m: string | null) => void;
}) => {
    const Icon = ICON[i.type];
    const late = i.endDate !== null && i.endDate < today;
    return (
        <li className="flex flex-wrap items-center gap-3 px-5 py-3 transition hover:bg-primary_hover" data-my-work-item>
            <Link href={`/projects/${i.projectId}/plan?item=${i.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                <Icon className="size-4 shrink-0 text-fg-quaternary" />
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-primary">{i.title}</span>
                    <span className="block truncate text-xs text-tertiary">{i.projectName}</span>
                </span>
                {stale && <span className="shrink-0 rounded-full bg-warning-primary px-2 py-0.5 text-xs font-medium text-warning-primary">{stale}</span>}
                {i.priority === "high" && <span className="rounded-full bg-error-primary px-2 py-0.5 text-xs font-medium text-error-primary">High</span>}
                <span className={cx("w-28 shrink-0 text-right text-sm", late ? "font-medium text-error-primary" : "text-tertiary")}>
                    {i.endDate ? `${late ? "Overdue, was due" : "Due"} ${fmt(i.endDate)}` : "No date"}
                </span>
            </Link>
            {i.type === "phase" ? (
                <span className="text-xs text-tertiary">{STATUS[i.status]}</span>
            ) : (
                <ProgressControl
                    item={{ id: i.id, title: i.title, status: i.status, percentComplete: i.percentComplete ?? null }}
                    source="my_work"
                    canUpdate
                    compact
                    preview={preview}
                    onDone={onDone}
                />
            )}
        </li>
    );
};

const ActionRow = ({ a, today, preview, onDone }: { a: MyActionRow; today: string; preview: boolean; onDone: (m: string | null) => void }) => {
    const router = useRouter();
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const late = a.dueDate !== null && a.dueDate < today;
    const done = () =>
        start(async () => {
            if (preview) return onDone("This is a preview. Nothing is saved.");
            const r = await updateActionAction(a.id, { status: "done" }).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Try again.",
            }));
            if (!r.ok) return setError(r.message);
            onDone("Action marked done.");
            router.refresh();
        });
    return (
        <li className="flex flex-wrap items-center gap-3 px-5 py-3 transition hover:bg-primary_hover" data-my-work-item>
            <Link href={`/projects/${a.projectId}/team/actions`} className="flex min-w-0 flex-1 items-center gap-3">
                <Target04 className="size-4 shrink-0 text-fg-quaternary" />
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-primary">{a.title}</span>
                    <span className="block truncate text-xs text-tertiary">Action on {a.projectName}</span>
                </span>
                <span className={cx("w-28 shrink-0 text-right text-sm", late ? "font-medium text-error-primary" : "text-tertiary")}>
                    {a.dueDate ? `${late ? "Overdue, was due" : "Due"} ${fmt(a.dueDate)}` : "No date"}
                </span>
            </Link>
            <Button size="sm" color="secondary" isLoading={pending} onClick={done} aria-label={`Mark ${a.title} done`}>
                Mark done
            </Button>
            {error && <p className="w-full text-xs text-error-primary">{error}</p>}
        </li>
    );
};
