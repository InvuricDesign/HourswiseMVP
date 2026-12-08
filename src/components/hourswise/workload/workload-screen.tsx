"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Stars02, Users01, XClose } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { applyFixAction, suggestFixesAction } from "@/app/(app)/workload-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { AIUnavailableNotice } from "@/components/hourswise/states";
import { LOAD_TONE, ReassignDialog } from "@/components/hourswise/workload/reassign-dialog";
import { LOAD_LABELS, type WeekCell, type WorkloadRow, weekLabel, weekOf } from "@/server/domain/workload";
import type { Suggestion, WorkloadView } from "@/server/services/capacity-service";
import { cx } from "@/utils/cx";

const short = (monday: string) => new Date(`${monday}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
const hrs = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}h`;

/**
 * Workload (M12.03) and the capacity forecast (M12.04): people by week, booked hours against capacity with one
 * colour each. Click a cell for the work behind it. On a project, PMs reassign from here and ask for suggestions (M12.05).
 */
export const WorkloadScreen = ({
    view,
    weekCount,
    projectId = null,
    baseHref,
    preview = false,
}: {
    view: WorkloadView;
    weekCount: 4 | 8;
    /** Set on a project's Team, Workload tab: Reassign and Suggest fixes work there. */
    projectId?: string | null;
    baseHref: string;
    preview?: boolean;
}) => {
    const [open, setOpen] = useState<{ row: WorkloadRow; cell: WeekCell } | null>(null);
    const [reassign, setReassign] = useState<{ id: string; title: string; ownerId: string } | null>(null);
    const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const forecast = weekCount === 8;
    const href = (w: 4 | 8) => (preview ? "#" : `${baseHref}${baseHref.includes("?") ? "&" : "?"}weeks=${w}`);

    return (
        <div className="flex flex-col gap-5">
            <div className="flex hw-rise flex-wrap items-center gap-3">
                <nav className="flex gap-1 rounded-lg bg-secondary p-1" aria-label="Range">
                    {([4, 8] as const).map((w) => (
                        <a
                            key={w}
                            href={href(w)}
                            aria-current={w === weekCount ? "page" : undefined}
                            className={cx(
                                "rounded-md px-3 py-1.5 text-sm font-semibold transition",
                                w === weekCount ? "bg-primary text-primary shadow-xs ring-1 ring-secondary" : "text-tertiary hover:text-secondary",
                            )}
                        >
                            {w === 4 ? "Next 4 weeks" : "8 week forecast"}
                        </a>
                    ))}
                </nav>
                <ul className="flex flex-wrap items-center gap-3 text-xs text-tertiary" aria-label="Colours">
                    {(["available", "partly", "busy", "leave"] as const).map((l) => (
                        <li key={l} className="flex items-center gap-1.5">
                            <span className={cx("size-3 rounded-sm ring-1 ring-inset", LOAD_TONE[l])} />
                            {LOAD_LABELS[l]}
                            {l === "available" ? " (under 70%)" : l === "partly" ? " (70 to 100%)" : l === "busy" ? " (over 100%)" : ""}
                        </li>
                    ))}
                    <li>* includes tasks without an effort, at 4 hours a day</li>
                </ul>
            </div>
            {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}

            {view.rows.length === 0 ? (
                <PreviewEmptyState
                    icon={Users01}
                    title="No one to show yet"
                    description="Each person's booked hours per week, across all their projects, show here once people are on projects and own dated work."
                    actions={<Button href={preview ? "#" : "/projects"}>Open projects</Button>}
                    preview={<GhostTable rows={5} avatar />}
                />
            ) : (
                <div className="hw-rise overflow-x-auto rounded-xl border border-secondary" style={{ animationDelay: "60ms" }}>
                    <table className="w-full min-w-[720px] border-collapse text-sm">
                        <thead className="border-b border-secondary bg-secondary/40">
                            <tr>
                                <th scope="col" className="w-56 px-4 py-2 text-left text-xs font-medium text-tertiary">
                                    Person
                                </th>
                                {view.weeks.map((w) => (
                                    <th key={w} scope="col" className="px-2 py-2 text-left text-xs font-medium text-tertiary">
                                        {short(w)}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {view.rows.map((r) => (
                                <tr key={r.person.userId} className="border-t border-secondary first:border-t-0">
                                    <th scope="row" className="px-4 py-2 text-left font-normal">
                                        <span className="block truncate font-medium text-primary">{r.person.name}</span>
                                        <span className="block text-xs text-tertiary">{r.person.roleTitle ?? "No role title"}</span>
                                    </th>
                                    {r.cells.map((c) => (
                                        <td key={c.weekStart} className="px-1.5 py-1.5">
                                            <button
                                                type="button"
                                                onClick={() => setOpen({ row: r, cell: c })}
                                                aria-label={`${r.person.name}, ${weekLabel(c.weekStart)}: ${LOAD_LABELS[c.level]}, ${hrs(c.booked)} of ${hrs(c.capacity)}`}
                                                className={cx(
                                                    "flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left ring-1 transition ring-inset hover:brightness-95",
                                                    LOAD_TONE[c.level],
                                                )}
                                            >
                                                <span className="text-sm font-semibold tabular-nums">
                                                    {c.level === "leave" ? "On leave" : c.percent === null ? "No hours" : `${c.percent}%`}
                                                    {c.estimated ? "*" : ""}
                                                </span>
                                                <span className="text-xs tabular-nums opacity-80">
                                                    {hrs(c.booked)} of {hrs(c.capacity)}
                                                </span>
                                            </button>
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {forecast && view.rows.length > 0 && <Forecast view={view} />}

            {projectId && view.canReassign && view.rows.length > 0 && (
                <Suggestions projectId={projectId} preview={preview} onDone={(text) => setNotice({ tone: "success", text })} />
            )}

            {open && (
                <CellPanel
                    row={open.row}
                    cell={open.cell}
                    projectId={projectId}
                    canReassign={!!projectId && view.canReassign}
                    preview={preview}
                    onClose={() => setOpen(null)}
                    onReassign={(t) => setReassign({ id: t.id, title: t.title, ownerId: open.row.person.userId })}
                />
            )}
            {reassign && projectId && (
                <ReassignDialog
                    open
                    projectId={projectId}
                    items={[reassign]}
                    assignees={view.assignees}
                    preview={preview}
                    onClose={() => setReassign(null)}
                    onDone={(text) => (setReassign(null), setOpen(null), setNotice({ tone: "success", text }))}
                />
            )}
        </div>
    );
};

/** The work behind one cell, grouped by project; other projects only as hours (M12.03). */
const CellPanel = ({
    row,
    cell,
    projectId,
    canReassign,
    preview,
    onClose,
    onReassign,
}: {
    row: WorkloadRow;
    cell: WeekCell;
    projectId: string | null;
    canReassign: boolean;
    preview: boolean;
    onClose: () => void;
    onReassign: (t: { id: string; title: string }) => void;
}) => {
    const groups = new Map<string, WeekCell["tasks"]>();
    for (const t of cell.tasks) (groups.get(t.projectName) ?? groups.set(t.projectName, []).get(t.projectName)!).push(t);
    return (
        <section className="hw-rise rounded-xl border border-secondary p-5" aria-label={`${row.person.name}, ${weekLabel(cell.weekStart)}`}>
            <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                    <h2 className="font-display text-md font-semibold text-primary">
                        {row.person.name}, {weekOf(cell.weekStart)}
                    </h2>
                    <p className="text-sm text-tertiary">
                        {hrs(cell.booked)} booked of {hrs(cell.capacity)}
                        {cell.leaveDays ? `, ${cell.leaveDays} day${cell.leaveDays === 1 ? "" : "s"} of leave` : ""}. {LOAD_LABELS[cell.level]}.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="rounded-md p-1.5 text-quaternary transition hover:bg-primary_hover hover:text-secondary"
                >
                    <XClose className="size-5" />
                </button>
            </div>
            {cell.tasks.length === 0 && cell.otherHours === 0 && <p className="text-sm text-tertiary">No dated work this week.</p>}
            {[...groups].map(([project, tasks]) => (
                <div key={project} className="mb-3">
                    <h3 className="mb-1 text-xs font-semibold text-tertiary">{project}</h3>
                    <ul className="divide-y divide-secondary rounded-lg ring-1 ring-secondary ring-inset">
                        {tasks.map((t) => (
                            <li key={t.id} className="flex items-center gap-3 px-3 py-2">
                                <a
                                    href={preview ? "#" : `/projects/${t.projectId}/plan?item=${t.id}`}
                                    className="min-w-0 flex-1 truncate text-sm text-primary hover:underline"
                                >
                                    {t.title}
                                </a>
                                <span className="text-xs text-tertiary tabular-nums">
                                    {hrs(t.hours)}
                                    {t.estimated ? " estimated" : ""}
                                </span>
                                {canReassign && t.projectId === projectId && (
                                    <Button size="sm" color="secondary" onClick={() => onReassign(t)}>
                                        Reassign
                                    </Button>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            ))}
            {cell.otherHours > 0 && <p className="text-sm text-tertiary">{hrs(cell.otherHours)} on other projects.</p>}
        </section>
    );
};

/** Capacity forecast (M12.04): hours needed against available per role, and the flags. No AI. */
const Forecast = ({ view }: { view: WorkloadView }) => (
    <>
        {view.flags.length > 0 && (
            <section className="hw-rise rounded-xl border border-secondary p-5" aria-label="Coming problems">
                <h2 className="mb-2 font-display text-md font-semibold text-primary">Coming problems</h2>
                <ul className="flex flex-col gap-1.5">
                    {view.flags.map((f, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm text-secondary">
                            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-fg-warning-primary" />
                            {f.itemId && f.projectId ? (
                                <a href={`/projects/${f.projectId}/plan?item=${f.itemId}`} className="hover:underline">
                                    {f.text}
                                </a>
                            ) : (
                                f.text
                            )}
                        </li>
                    ))}
                </ul>
            </section>
        )}
        <section className="hw-rise overflow-x-auto rounded-xl border border-secondary" aria-label="Hours by role">
            <h2 className="px-5 pt-4 font-display text-md font-semibold text-primary">Hours by role</h2>
            <p className="px-5 pb-3 text-sm text-tertiary">
                Hours needed against hours available each week. Set role titles on each person's availability page.
            </p>
            <table className="w-full min-w-[720px] border-collapse text-sm">
                <thead className="border-y border-secondary bg-secondary/40">
                    <tr>
                        <th scope="col" className="w-56 px-4 py-2 text-left text-xs font-medium text-tertiary">
                            Role
                        </th>
                        {view.weeks.map((w) => (
                            <th key={w} scope="col" className="px-2 py-2 text-left text-xs font-medium text-tertiary">
                                {short(w)}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {view.roles.map((r) => (
                        <tr key={r.roleTitle} className="border-t border-secondary first:border-t-0">
                            <th scope="row" className="px-4 py-2 text-left font-medium text-primary">
                                {r.roleTitle}
                            </th>
                            {r.weeks.map((w) => (
                                <td
                                    key={w.weekStart}
                                    className="px-2 py-2 align-top text-xs tabular-nums"
                                    title={w.overloaded.length ? `Over 100%: ${w.overloaded.join(", ")}` : undefined}
                                >
                                    <span className="block text-secondary">
                                        {hrs(w.needed)} of {hrs(w.available)}
                                    </span>
                                    {w.short > 0 && <span className="block font-semibold text-error-primary">Short {hrs(w.short)}</span>}
                                    {w.overloaded.length > 0 && <span className="block text-tertiary">{w.overloaded.join(", ")}</span>}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </section>
    </>
);

/** AI resource recommendations (M12.05), on request. Apply runs the normal rules; Dismiss hides it. */
const Suggestions = ({ projectId, preview, onDone }: { projectId: string; preview: boolean; onDone: (text: string) => void }) => {
    const router = useRouter();
    const [list, setList] = useState<Suggestion[] | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [unavailable, setUnavailable] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const ask = () =>
        start(async () => {
            setError(null);
            setUnavailable(null);
            if (preview) {
                setList([
                    {
                        key: "a",
                        kind: "reassign",
                        itemId: "t1",
                        text: 'Move "Checkout page design" from Priya Nair (130%) to Ananya Iyer (55%), both Designers.',
                        reason: "Ananya has the most room this week and the task isn't started yet.",
                        effect: "Priya Nair 130% to 95%, Ananya Iyer 55% to 90% in the week of 18 Jan",
                    },
                    {
                        key: "b",
                        kind: "shift",
                        itemId: "t2",
                        text: 'Shift "QA round 2" 3 working days later; it is not on the critical path.',
                        reason: "It has 4 days of slack, so the end date doesn't move.",
                        effect: "Dev Menon 115% to about 90% in the week of 25 Jan",
                    },
                ]);
                return;
            }
            const r = await suggestFixesAction(projectId).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Try again.",
                aiUnavailable: false,
            }));
            if (!r.ok) return "aiUnavailable" in r && r.aiUnavailable ? setUnavailable(r.message) : setError(r.message);
            setList(r.suggestions);
            setMessage(r.message);
        });
    const apply = (s: Suggestion) =>
        start(async () => {
            if (preview) return setError("This is a preview. Nothing is saved.");
            const r = await applyFixAction(projectId, s.key).catch(() => ({ ok: false as const, message: "We couldn't reach Hourswise. Try again." }));
            if (!r.ok) return setError(r.message);
            setList((l) => (l ?? []).filter((x) => x.itemId !== s.itemId));
            onDone(r.message ?? "Applied.");
            router.refresh();
        });
    return (
        <section className="hw-rise rounded-xl border border-secondary p-5" aria-label="Suggested fixes">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="font-display text-md font-semibold text-primary">Fix overloads</h2>
                    <p className="text-sm text-tertiary">Suggestions move work only within the same role, and never move critical path dates.</p>
                </div>
                <button
                    type="button"
                    onClick={ask}
                    disabled={pending}
                    className="inline-flex items-center gap-1.5 rounded-lg hw-gradient px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-60"
                >
                    <Stars02 className="size-4" /> {pending && !list ? "Thinking" : list ? "Suggest again" : "Suggest fixes"}
                </button>
            </div>
            {error && (
                <div className="mt-3">
                    <FormAlert>{error}</FormAlert>
                </div>
            )}
            {unavailable && (
                <div className="mt-3">
                    <AIUnavailableNotice message={`${unavailable} Click a busy week above to see its work and reassign it by hand.`} onRetry={ask} />
                </div>
            )}
            {message && list?.length === 0 && <p className="mt-3 text-sm text-tertiary">{message}</p>}
            {list && list.length > 0 && (
                <ul className="mt-4 flex flex-col gap-2">
                    {list.map((s) => (
                        <li key={s.key} className="rounded-lg p-3 ring-1 ring-secondary ring-inset">
                            <p className="text-sm font-medium text-primary">{s.text}</p>
                            {s.reason && <p className="mt-0.5 text-sm text-tertiary">{s.reason}</p>}
                            <p className="mt-0.5 text-xs text-quaternary">{s.effect}</p>
                            <div className="mt-2 flex gap-2">
                                <Button size="sm" isDisabled={pending} onClick={() => apply(s)}>
                                    Apply
                                </Button>
                                <Button size="sm" color="secondary" onClick={() => setList((l) => (l ?? []).filter((x) => x.key !== s.key))}>
                                    Dismiss
                                </Button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
};
