"use client";

import { ArrowRight, CheckSquare, ClipboardCheck, Flag05, Package } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { useState } from "react";
import { FormAlert } from "@/components/hourswise/forms";
import { ProgressControl } from "@/components/hourswise/plan/progress-control";
import Link from "next/link";
import { PageFrame } from "@/components/hourswise/app-shell";
import type { AssignedItem } from "@/server/ports";
import { cx } from "@/utils/cx";

const ICON = { task: CheckSquare, milestone: Flag05, deliverable: Package, phase: CheckSquare } as const;
const STATUS: Record<AssignedItem["status"], string> = { not_started: "Not started", in_progress: "In progress", done: "Done", blocked: "Blocked", cancelled: "Cancelled" };
const fmt = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null);

/**
 * My work: the plan items you own, across projects, soonest due first (M07.06).
 * Check-ins, actions and approvals join this list with Spec C.
 */
export const MyWorkList = ({
    items,
    today,
    stale = {},
    checkIn = null,
    preview = false,
}: {
    items: AssignedItem[];
    today: string;
    /** Stale-Task Flag (M08.06): item id to "No update for 4 working days". */
    stale?: Record<string, string>;
    /** Today's check-in when it still waits for an answer (M08.03). */
    checkIn?: { dayLabel: string; missed: boolean } | null;
    preview?: boolean;
}) => {
    const projects = [...new Map(items.map((i) => [i.projectId, i.projectName])).entries()];
    const [notice, setNotice] = useState<string | null>(null);
    return (
        <PageFrame title="My work" description="The work you own, across every project. Update progress right here.">
            <div className="flex flex-col gap-6">
                {checkIn && (
                    <div className="flex hw-rise flex-wrap items-center gap-3 rounded-xl border border-secondary bg-secondary px-4 py-3">
                        <ClipboardCheck className="size-5 text-fg-brand-primary" />
                        <p className="min-w-0 flex-1 text-sm text-secondary">
                            <span className="font-semibold text-primary">Your check-in for {checkIn.dayLabel}</span> {checkIn.missed ? "was missed. You can still answer it." : "is waiting. It takes under 2 minutes."}
                        </p>
                        <Button size="sm" href={preview ? "#" : "/check-in"}>
                            Answer check-in
                        </Button>
                    </div>
                )}
                {notice && <FormAlert tone="success">{notice}</FormAlert>}
                {projects.map(([projectId, name], n) => (
                    <section key={projectId} className="hw-rise rounded-xl border border-secondary" style={{ animationDelay: `${n * 60}ms` }} aria-labelledby={`p-${projectId}`}>
                        <div className="flex items-center justify-between border-b border-secondary px-5 py-3">
                            <h2 id={`p-${projectId}`} className="font-display text-md font-semibold text-primary">
                                {name}
                            </h2>
                            <Link href={`/projects/${projectId}/plan`} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-secondary hover:underline">
                                Plan <ArrowRight className="size-4" />
                            </Link>
                        </div>
                        <ul className="divide-y divide-secondary">
                            {items
                                .filter((i) => i.projectId === projectId)
                                .map((i) => {
                                    const Icon = ICON[i.type];
                                    const late = i.endDate !== null && i.endDate < today;
                                    return (
                                        <li key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-3 transition hover:bg-primary_hover" data-my-work-item>
                                            <Link href={`/projects/${projectId}/plan?item=${i.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                                                <Icon className="size-4 shrink-0 text-fg-quaternary" />
                                                <span className="min-w-0 flex-1 truncate text-sm text-primary">{i.title}</span>
                                                {stale[i.id] && <span className="shrink-0 rounded-full bg-warning-primary px-2 py-0.5 text-xs font-medium text-warning-primary">{stale[i.id]}</span>}
                                                {i.priority === "high" && <span className="rounded-full bg-error-primary px-2 py-0.5 text-xs font-medium text-error-primary">High</span>}
                                                <span className={cx("w-28 shrink-0 text-right text-sm", late ? "font-medium text-error-primary" : "text-tertiary")}>
                                                    {i.endDate ? `${late ? "Was due" : "Due"} ${fmt(i.endDate)}` : "No date"}
                                                </span>
                                            </Link>
                                            {i.type === "phase" ? (
                                                <span className="text-xs text-tertiary">{STATUS[i.status]}</span>
                                            ) : (
                                                <ProgressControl item={{ id: i.id, title: i.title, status: i.status, percentComplete: i.percentComplete ?? null }} source="my_work" canUpdate compact preview={preview} onDone={setNotice} />
                                            )}
                                        </li>
                                    );
                                })}
                        </ul>
                    </section>
                ))}
            </div>
        </PageFrame>
    );
};
