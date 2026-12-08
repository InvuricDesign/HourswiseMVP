"use client";

import { type PointerEvent as ReactPointerEvent, memo, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckSquare, ChevronDown, ChevronRight, DotsGrid, Flag05, LayersThree01, Package, Plus, Stars02 } from "@untitledui/icons";
import { addDays, toDay, weekdayOf } from "@/lib/plan-dates";
import { cx } from "@/utils/cx";

/**
 * Gantt chart for the project plan (M07.03). Drag a bar to move it, drag its edges to change
 * dates, drag the dot at its end onto another bar to link them, drag a row's handle to reorder
 * or move it to another phase. Every action also works by keyboard: arrows move a focused bar
 * (Shift changes the end), Alt with Up or Down reorders a focused row.
 */

export type GanttItem = {
    id: string;
    parentId: string | null;
    type: "phase" | "milestone" | "deliverable" | "task";
    title: string;
    /** The owner's name; for an AI role without a person, "Unassigned (Designer)". */
    ownerLabel: string | null;
    startDate: string | null;
    endDate: string | null;
    sortOrder: number;
    basis: "manual" | "document" | "suggested";
    review: "pending" | null;
    status: string;
    clientVisible: boolean;
};

/** Which add row is open: a phase id (add an item to it), "phase" (add a phase) or none. */
export type AddingRow = string | null;

export type Zoom = "day" | "week" | "month";
const DAY_WIDTH: Record<Zoom, number> = { day: 36, week: 14, month: 5 };
const ROW = 40;
const HEADER = 56;
const LEFT_WIDE = 340;
const LEFT_NARROW = 176;

type Bars = Record<string, { startDate: string; endDate: string }>;

type Props = {
    items: GanttItem[];
    dependencies: { predecessorId: string; successorId: string }[];
    phaseSpans: Record<string, { startDate: string | null; endDate: string | null }>;
    critical: ReadonlySet<string>;
    showCritical: boolean;
    flagged: ReadonlySet<string>;
    workingDays: number[];
    holidays?: string[];
    projectStart: string | null;
    projectEnd: string | null;
    zoom: Zoom;
    /** Baseline (or chosen version) bars drawn thin under each item, so slips are visible. */
    baselineBars?: Bars | null;
    baselineLabel?: string;
    selectedId: string | null;
    readOnly?: boolean;
    /** Review state of AI draft items (M07.05.S2). */
    decisions?: Record<string, "keep" | "remove">;
    onDecide?: (ids: string[], decision: "keep" | "remove" | null) => void;
    onSelect: (id: string) => void;
    onChangeDates: (id: string, startDate: string, endDate: string) => void;
    onLink: (predecessorId: string, successorId: string) => void;
    onMove: (id: string, parentId: string | null, index: number) => void;
    onQuickAdd: (parentId: string, type: "task" | "milestone" | "deliverable", title: string) => void;
    onAddPhase: (title: string) => void;
    adding: AddingRow;
    onAddingChange: (row: AddingRow) => void;
};

type Row =
    | { kind: "phase"; item: GanttItem; childCount: number }
    | { kind: "item"; item: GanttItem; index: number }
    | { kind: "add"; parentId: string }
    | { kind: "addPhase" };

const TYPE_ICON = { task: CheckSquare, milestone: Flag05, deliverable: Package } as const;
const fmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export const Gantt = memo(function Gantt(props: Props) {
    const {
        items,
        dependencies,
        phaseSpans,
        critical,
        showCritical,
        flagged,
        workingDays,
        holidays = [],
        projectStart,
        projectEnd,
        zoom,
        baselineBars,
        baselineLabel = "Baseline",
        selectedId,
        readOnly = false,
        decisions = {},
        onDecide,
        onSelect,
        onChangeDates,
        onLink,
        onMove,
        onQuickAdd,
        onAddPhase,
        adding,
        onAddingChange: setAdding,
    } = props;
    const dayWidth = DAY_WIDTH[zoom];
    const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
    const [preview, setPreview] = useState<{ id: string; startDate: string; endDate: string } | null>(null);
    const [linking, setLinking] = useState<{ from: string; x: number; y: number } | null>(null);
    const [dragRow, setDragRow] = useState<{ id: string; overIndex: number } | null>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const timeline = useRef<HTMLDivElement>(null);
    const working = useMemo(() => new Set(workingDays), [workingDays]);
    const holidayDays = useMemo(() => new Set(holidays.map((h) => Math.round(Date.parse(`${h}T00:00:00Z`) / 86_400_000))), [holidays]);
    const isOff = (d: number) => !working.has(weekdayOf(d)) || holidayDays.has(d);
    const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
    const [LEFT, setLeft] = useState(LEFT_WIDE);
    useEffect(() => {
        const mq = window.matchMedia("(max-width: 640px)");
        const update = () => setLeft(mq.matches ? LEFT_NARROW : LEFT_WIDE);
        update();
        mq.addEventListener("change", update);
        return () => mq.removeEventListener("change", update);
    }, []);

    /* Rows: phases in order with their items. */
    const rows = useMemo<Row[]>(() => {
        const children = new Map<string, GanttItem[]>();
        items.forEach((i) => i.parentId && (children.get(i.parentId) ?? children.set(i.parentId, []).get(i.parentId)!).push(i));
        const byOrder = (a: GanttItem, b: GanttItem) => a.sortOrder - b.sortOrder || (a.startDate ?? "").localeCompare(b.startDate ?? "");
        const out: Row[] = [];
        items
            .filter((i) => i.type === "phase")
            .sort(byOrder)
            .forEach((phase) => {
                const kids = (children.get(phase.id) ?? []).sort(byOrder);
                out.push({ kind: "phase", item: phase, childCount: kids.length });
                if (!collapsed.has(phase.id)) {
                    kids.forEach((k, n) => out.push({ kind: "item", item: k, index: n }));
                    if (!readOnly && phase.review === null) out.push({ kind: "add", parentId: phase.id });
                }
            });
        if (!readOnly) out.push({ kind: "addPhase" });
        return out;
    }, [items, collapsed, readOnly]);

    /* Visible date range, padded and aligned to a Monday. */
    const range = useMemo(() => {
        let min = Infinity;
        let max = -Infinity;
        const see = (iso: string | null | undefined) => {
            if (!iso) return;
            const d = toDay(iso);
            if (d < min) min = d;
            if (d > max) max = d;
        };
        items.forEach((i) => (see(i.startDate), see(i.endDate)));
        Object.values(baselineBars ?? {}).forEach((b) => (see(b.startDate), see(b.endDate)));
        see(projectStart);
        see(projectEnd);
        const today = toDay(new Date().toISOString().slice(0, 10));
        if (!Number.isFinite(min)) ((min = today), (max = today + 42));
        const start = min - 7 - weekdayOf(min - 7);
        const end = Math.max(max + 21, start + 56);
        return { start, end, days: end - start + 1 };
    }, [items, baselineBars, projectStart, projectEnd]);

    const x = (iso: string) => (toDay(iso) - range.start) * dayWidth;
    const datesOf = (i: GanttItem) => (preview?.id === i.id ? preview : i);

    /* Scroll to the plan start when the chart first appears or the zoom changes. */
    useEffect(() => {
        if (!scroller.current) return;
        const first = items.find((i) => i.startDate)?.startDate;
        const target = first ? toDay(first) : toDay(new Date().toISOString().slice(0, 10));
        scroller.current.scrollLeft = Math.max(0, (target - range.start - 7) * dayWidth);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [zoom]);

    /*
     * Drag a bar to move or resize. While dragging only the held bar moves (its style is set
     * directly), so a 300 item plan stays smooth; the chart redraws once, on release (M07.03).
     */
    const drag = useRef<{
        id: string;
        mode: "move" | "start" | "end";
        originX: number;
        startDate: string;
        endDate: string;
        moved: boolean;
        el: HTMLElement;
        left: number;
        width: number;
        last: { startDate: string; endDate: string };
    } | null>(null);
    const onPointerDown = (e: ReactPointerEvent, item: GanttItem, mode: "move" | "start" | "end") => {
        if (!item.startDate || !item.endDate) return;
        e.stopPropagation();
        if (readOnly) return onSelect(item.id);
        const el = (e.target as HTMLElement).closest<HTMLElement>("[data-bar]");
        if (!el) return;
        (e.target as Element).setPointerCapture(e.pointerId);
        drag.current = {
            id: item.id,
            mode,
            originX: e.clientX,
            startDate: item.startDate,
            endDate: item.endDate,
            moved: false,
            el,
            left: el.offsetLeft,
            width: el.offsetWidth,
            last: { startDate: item.startDate, endDate: item.endDate },
        };
    };
    const onPointerMove = (e: ReactPointerEvent) => {
        if (linking && timeline.current) {
            const box = timeline.current.getBoundingClientRect();
            setLinking({ ...linking, x: e.clientX - box.left, y: e.clientY - box.top });
            return;
        }
        const d = drag.current;
        if (!d) return;
        const delta = Math.round((e.clientX - d.originX) / dayWidth);
        if (delta !== 0) d.moved = true;
        let { startDate, endDate } = d;
        if (d.mode === "move") ((startDate = addDays(d.startDate, delta)), (endDate = addDays(d.endDate, delta)));
        if (d.mode === "end") endDate = addDays(d.endDate, delta) < d.startDate ? d.startDate : addDays(d.endDate, delta);
        if (d.mode === "start") startDate = addDays(d.startDate, delta) > d.endDate ? d.endDate : addDays(d.startDate, delta);
        if (startDate === d.last.startDate && endDate === d.last.endDate) return;
        d.last = { startDate, endDate };
        const shiftLeft = (toDay(startDate) - toDay(d.startDate)) * dayWidth;
        const grow = (toDay(endDate) - toDay(d.endDate)) * dayWidth - shiftLeft;
        d.el.style.left = `${d.left + shiftLeft}px`;
        if (d.mode !== "move") d.el.style.width = `${Math.max(dayWidth, d.width + grow)}px`;
        d.el.setAttribute("aria-valuetext", `${startDate} to ${endDate}`);
    };
    const onPointerUp = (e: ReactPointerEvent) => {
        if (linking) {
            // Dropped on a bar: link from the dragged bar's end to that bar's start (finish to start).
            const target = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-bar]")?.dataset.bar;
            if (target && target !== linking.from) onLink(linking.from, target);
            setLinking(null);
            return;
        }
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        if (!d.moved) return onSelect(d.id);
        const { startDate, endDate } = d.last;
        if (startDate === d.startDate && endDate === d.endDate) return;
        // Keep the new position until fresh data arrives, so the bar doesn't jump back.
        setPreview({ id: d.id, startDate, endDate });
        onChangeDates(d.id, startDate, endDate);
        setTimeout(() => setPreview(null), 1500);
    };

    const onBarKey = (e: React.KeyboardEvent, item: GanttItem) => {
        if (!item.startDate || !item.endDate) return;
        if (e.key === "Enter" || e.key === " ") return (e.preventDefault(), onSelect(item.id));
        if (readOnly) return;
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        if (e.shiftKey && item.type !== "milestone") {
            const end = addDays(item.endDate, step);
            if (end >= item.startDate) onChangeDates(item.id, item.startDate, end);
        } else onChangeDates(item.id, addDays(item.startDate, step), addDays(item.endDate, step));
    };

    /* Reorder: Alt + Up or Down on a focused row; at the edge of a phase it moves to the next one. */
    const phases = useMemo(() => items.filter((i) => i.type === "phase").sort((a, b) => a.sortOrder - b.sortOrder), [items]);
    const siblingsOf = (item: GanttItem) =>
        items.filter((i) => i.parentId === item.parentId && (i.type === "phase") === (item.type === "phase")).sort((a, b) => a.sortOrder - b.sortOrder);
    const onRowKey = (e: React.KeyboardEvent, item: GanttItem) => {
        if (readOnly || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
        e.preventDefault();
        const up = e.key === "ArrowUp";
        const sibs = siblingsOf(item);
        const at = sibs.findIndex((s) => s.id === item.id);
        if (item.type === "phase") return onMove(item.id, null, Math.max(0, at + (up ? -1 : 1)));
        if ((up && at > 0) || (!up && at < sibs.length - 1)) return onMove(item.id, item.parentId, at + (up ? -1 : 1));
        const p = phases.findIndex((ph) => ph.id === item.parentId);
        const next = phases[p + (up ? -1 : 1)];
        if (next) onMove(item.id, next.id, up ? items.filter((i) => i.parentId === next.id).length : 0);
    };

    /* Drag a row by its handle: drop on another row to take its place (in its phase). */
    const rowAt = (clientY: number) => {
        const box = scroller.current?.getBoundingClientRect();
        if (!box || !scroller.current) return -1;
        return Math.floor((clientY - box.top + scroller.current.scrollTop - HEADER) / ROW);
    };
    const onHandleDown = (e: ReactPointerEvent, item: GanttItem) => {
        if (readOnly) return;
        e.stopPropagation();
        (e.target as Element).setPointerCapture(e.pointerId);
        setDragRow({ id: item.id, overIndex: rowAt(e.clientY) });
    };
    const onHandleMove = (e: ReactPointerEvent) => dragRow && setDragRow({ ...dragRow, overIndex: rowAt(e.clientY) });
    const onHandleUp = () => {
        if (!dragRow) return;
        const moving = byId.get(dragRow.id);
        const over = rows[dragRow.overIndex];
        setDragRow(null);
        if (!moving || !over || (over.kind !== "item" && over.kind !== "phase" && over.kind !== "add")) return;
        if (moving.type === "phase") {
            if (over.kind !== "phase") return;
            return onMove(
                moving.id,
                null,
                siblingsOf(moving).findIndex((s) => s.id === over.item.id),
            );
        }
        if (over.kind === "phase") return onMove(moving.id, over.item.id, 0);
        if (over.kind === "add") return onMove(moving.id, over.parentId, items.filter((i) => i.parentId === over.parentId && i.id !== moving.id).length);
        if (over.item.id !== moving.id) onMove(moving.id, over.item.parentId, over.index);
    };

    /* Header labels. */
    const months = useMemo(() => {
        const out: { label: string; left: number; width: number }[] = [];
        let d = range.start;
        while (d <= range.end) {
            const date = new Date(d * 86_400_000);
            const next = Math.min(range.end + 1, Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) / 86_400_000));
            out.push({
                label: date.toLocaleDateString(undefined, { month: zoom === "month" ? "short" : "long", year: "numeric", timeZone: "UTC" }),
                left: (d - range.start) * dayWidth,
                width: (next - d) * dayWidth,
            });
            d = next;
        }
        return out;
    }, [range, dayWidth, zoom]);

    const ticks = useMemo(() => {
        const out: { label: string; left: number; off: boolean; day: number }[] = [];
        for (let d = range.start; d <= range.end; d++) {
            const show = zoom === "day" || (zoom === "week" && weekdayOf(d) === 0);
            if (show || isOff(d))
                out.push({ label: show ? String(new Date(d * 86_400_000).getUTCDate()) : "", left: (d - range.start) * dayWidth, off: isOff(d), day: d });
        }
        return out;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [range, dayWidth, zoom, working, holidayDays]);

    const rowIndex = useMemo(() => {
        const m = new Map<string, number>();
        rows.forEach((r, i) => (r.kind === "phase" || r.kind === "item") && m.set(r.item.id, i));
        return m;
    }, [rows]);
    const width = range.days * dayWidth;
    const height = rows.length * ROW;
    const todayX = (toDay(new Date().toISOString().slice(0, 10)) - range.start) * dayWidth;
    const isCritical = (id: string) => showCritical && critical.has(id);

    return (
        <div
            ref={scroller}
            className="relative overflow-auto rounded-xl border border-secondary bg-primary"
            style={{ maxHeight: "calc(100dvh - 280px)" }}
            data-gantt
        >
            <div className="relative" style={{ width: LEFT + width, minHeight: HEADER + height }}>
                {/* Header */}
                <div className="sticky top-0 z-30 flex border-b border-secondary bg-primary" style={{ height: HEADER }}>
                    <div
                        className="sticky left-0 z-40 flex items-end border-r border-secondary bg-primary px-4 pb-2 text-xs font-medium text-tertiary"
                        style={{ width: LEFT, minWidth: LEFT }}
                    >
                        Work
                    </div>
                    <div className="relative" style={{ width }}>
                        {months.map((m) => (
                            <div
                                key={m.left}
                                className="absolute top-0 truncate border-l border-secondary px-2 pt-2 text-xs font-semibold text-secondary"
                                style={{ left: m.left, width: m.width }}
                            >
                                {m.label}
                            </div>
                        ))}
                        {ticks
                            .filter((t) => t.label)
                            .map((t) => (
                                <div
                                    key={t.day}
                                    className={cx("absolute bottom-1.5 text-center text-[11px]", t.off ? "text-quaternary" : "text-tertiary")}
                                    style={{ left: t.left, width: zoom === "day" ? dayWidth : dayWidth * 7 }}
                                >
                                    {t.label}
                                </div>
                            ))}
                    </div>
                </div>

                {/* Body */}
                <div
                    className="relative flex"
                    onPointerMove={(e) => (dragRow ? onHandleMove(e) : onPointerMove(e))}
                    onPointerUp={(e) => (dragRow ? onHandleUp() : onPointerUp(e))}
                >
                    {/* Outline */}
                    <div className="sticky left-0 z-20 border-r border-secondary bg-primary" style={{ width: LEFT, minWidth: LEFT }}>
                        {rows.map((r, i) =>
                            r.kind === "addPhase" ? (
                                <PhaseAdd
                                    key="add-phase"
                                    open={adding === "phase"}
                                    onOpen={() => setAdding("phase")}
                                    onClose={() => setAdding(null)}
                                    onAdd={onAddPhase}
                                    onIndent={(title) => {
                                        const last = phases.filter((p) => p.review === null).at(-1);
                                        if (!last) return false;
                                        onQuickAdd(last.id, "task", title);
                                        setAdding(last.id);
                                        return true;
                                    }}
                                />
                            ) : r.kind === "add" ? (
                                <QuickAdd
                                    key={`add-${r.parentId}`}
                                    open={adding === r.parentId}
                                    onOpen={() => setAdding(r.parentId)}
                                    onClose={() => setAdding(null)}
                                    onAdd={(type, title) => onQuickAdd(r.parentId, type, title)}
                                    onOutdent={(title) => {
                                        onAddPhase(title);
                                        setAdding("phase");
                                    }}
                                />
                            ) : r.kind === "phase" ? (
                                <div
                                    key={r.item.id}
                                    className={cx(
                                        "group flex w-full items-center gap-1 border-b border-secondary bg-secondary/60 px-1.5 transition hover:bg-secondary",
                                        selectedId === r.item.id && "bg-brand-primary/50",
                                        dragRow && dragRow.overIndex === i && "ring-2 ring-brand ring-inset",
                                        r.item.review === "pending" && "border-dashed",
                                    )}
                                    style={{ height: ROW }}
                                >
                                    {!readOnly && <DragHandle onPointerDown={(e) => onHandleDown(e, r.item)} label={`Move ${r.item.title}`} />}
                                    <button
                                        type="button"
                                        aria-label={collapsed.has(r.item.id) ? `Expand ${r.item.title}` : `Collapse ${r.item.title}`}
                                        aria-expanded={!collapsed.has(r.item.id)}
                                        onClick={() =>
                                            setCollapsed((c) => {
                                                const n = new Set(c);
                                                n.has(r.item.id) ? n.delete(r.item.id) : n.add(r.item.id);
                                                return n;
                                            })
                                        }
                                        className="rounded p-1 text-fg-quaternary hover:bg-primary_hover"
                                    >
                                        {collapsed.has(r.item.id) ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => onSelect(r.item.id)}
                                        onKeyDown={(e) => onRowKey(e, r.item)}
                                        className="min-w-0 flex-1 truncate text-left font-display text-sm font-semibold text-primary outline-focus-ring focus-visible:outline-2"
                                        data-row={r.item.id}
                                    >
                                        {r.item.title}
                                    </button>
                                    {r.item.review === "pending" && onDecide ? (
                                        <ReviewButtons
                                            id={r.item.id}
                                            title={`${r.item.title} and its items`}
                                            decision={decisions[r.item.id]}
                                            onDecide={onDecide}
                                        />
                                    ) : (
                                        <span className="pr-2 text-xs text-quaternary">{r.childCount}</span>
                                    )}
                                </div>
                            ) : (
                                <div
                                    key={r.item.id}
                                    className={cx(
                                        "group flex w-full items-center gap-1.5 border-b border-secondary pr-2 pl-4 transition hover:bg-primary_hover",
                                        selectedId === r.item.id && "bg-brand-primary/50",
                                        dragRow && dragRow.overIndex === i && "ring-2 ring-brand ring-inset",
                                        r.item.review === "pending" && decisions[r.item.id] === "remove" && "opacity-50",
                                    )}
                                    style={{ height: ROW }}
                                >
                                    {!readOnly && <DragHandle onPointerDown={(e) => onHandleDown(e, r.item)} label={`Move ${r.item.title}`} />}
                                    {(() => {
                                        const Icon = TYPE_ICON[r.item.type as keyof typeof TYPE_ICON];
                                        return (
                                            <Icon
                                                className={cx("size-4 shrink-0", isCritical(r.item.id) ? "text-fg-error-primary" : "text-fg-quaternary")}
                                                aria-hidden
                                            />
                                        );
                                    })()}
                                    <button
                                        type="button"
                                        onClick={() => onSelect(r.item.id)}
                                        onKeyDown={(e) => onRowKey(e, r.item)}
                                        className={cx(
                                            "min-w-0 flex-1 truncate text-left text-sm outline-focus-ring focus-visible:outline-2",
                                            r.item.status === "done" || r.item.status === "cancelled" ? "text-tertiary line-through" : "text-secondary",
                                            decisions[r.item.id] === "remove" && "line-through",
                                        )}
                                        data-row={r.item.id}
                                    >
                                        {r.item.title}
                                    </button>
                                    {flagged.has(r.item.id) && (
                                        <AlertTriangle
                                            className="size-4 shrink-0 text-fg-warning-primary"
                                            aria-label="Starts before the work it waits on is finished"
                                        />
                                    )}
                                    {r.item.basis === "suggested" && (
                                        <span
                                            className="shrink-0 rounded-full px-1.5 py-px text-[11px] font-medium text-tertiary ring-1 ring-secondary ring-inset"
                                            title="AI suggested this. It isn't in your documents."
                                        >
                                            Suggested
                                        </span>
                                    )}
                                    {r.item.basis === "document" && (
                                        <Stars02 className="size-3.5 shrink-0 text-fg-brand-primary" aria-label="From your documents" />
                                    )}
                                    {r.item.review === "pending" && onDecide ? (
                                        <ReviewButtons id={r.item.id} title={r.item.title} decision={decisions[r.item.id]} onDecide={onDecide} />
                                    ) : (
                                        r.item.ownerLabel && (
                                            <span
                                                className={cx(
                                                    "max-w-24 shrink-0 truncate text-xs",
                                                    r.item.ownerLabel.startsWith("Unassigned") ? "text-warning-primary" : "text-quaternary",
                                                )}
                                            >
                                                {r.item.ownerLabel}
                                            </span>
                                        )
                                    )}
                                </div>
                            ),
                        )}
                    </div>

                    {/* Timeline */}
                    <div ref={timeline} className="relative" style={{ width, height }}>
                        {/* Days off: weekends and holidays */}
                        {zoom !== "month" &&
                            ticks
                                .filter((t) => t.off)
                                .map((t) => (
                                    <div key={`w${t.day}`} className="absolute top-0 bottom-0 bg-secondary/70" style={{ left: t.left, width: dayWidth }} />
                                ))}
                        {rows.map((r, i) => (
                            <div
                                key={i}
                                className={cx("absolute right-0 left-0 border-b border-secondary", r.kind === "phase" && "bg-secondary/40")}
                                style={{ top: i * ROW, height: ROW }}
                            />
                        ))}
                        {projectEnd && (
                            <div
                                className="absolute top-0 bottom-0 border-l-2 border-dashed border-utility-orange-400"
                                style={{ left: x(projectEnd) + dayWidth }}
                                title="Project end date"
                            />
                        )}
                        {todayX >= 0 && todayX <= width && (
                            <div className="absolute top-0 bottom-0 z-10 w-px bg-brand-solid" style={{ left: todayX + dayWidth / 2 }} title="Today" data-today>
                                <span className="absolute -top-0.5 -left-1 size-2 rounded-full bg-brand-solid" />
                            </div>
                        )}

                        {/* Dependency arrows */}
                        <svg className="pointer-events-none absolute inset-0 z-10" width={width} height={height} aria-hidden>
                            <defs>
                                {["normal", "critical", "violation"].map((k) => (
                                    <marker key={k} id={`arrow-${k}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                                        <path
                                            d="M0 0 L8 4 L0 8 z"
                                            className={
                                                k === "critical"
                                                    ? "fill-fg-error-primary"
                                                    : k === "violation"
                                                      ? "fill-fg-warning-primary"
                                                      : "fill-fg-quaternary"
                                            }
                                        />
                                    </marker>
                                ))}
                            </defs>
                            {dependencies.map((d) => {
                                const pi = rowIndex.get(d.predecessorId);
                                const si = rowIndex.get(d.successorId);
                                const p = byId.get(d.predecessorId);
                                const s = byId.get(d.successorId);
                                if (pi === undefined || si === undefined || !p || !s) return null;
                                const pd = datesOf(p);
                                const sd = datesOf(s);
                                if (!pd.endDate || !sd.startDate) return null;
                                const x1 = x(pd.endDate) + dayWidth;
                                const y1 = pi * ROW + ROW / 2;
                                const x2 = x(sd.startDate);
                                const y2 = si * ROW + ROW / 2;
                                const kind =
                                    flagged.has(d.successorId) && sd.startDate <= pd.endDate
                                        ? "violation"
                                        : isCritical(d.predecessorId) && isCritical(d.successorId)
                                          ? "critical"
                                          : "normal";
                                const path =
                                    x2 >= x1 + 12
                                        ? `M${x1} ${y1} H${x1 + 6} V${y2} H${x2 - 2}`
                                        : `M${x1} ${y1} H${x1 + 6} V${(y1 + y2) / 2} H${x2 - 10} V${y2} H${x2 - 2}`;
                                return (
                                    <path
                                        key={`${d.predecessorId}:${d.successorId}`}
                                        d={path}
                                        fill="none"
                                        strokeWidth={kind === "normal" ? 1.25 : 1.75}
                                        strokeDasharray={kind === "violation" ? "4 3" : undefined}
                                        markerEnd={`url(#arrow-${kind})`}
                                        className={
                                            kind === "critical"
                                                ? "stroke-fg-error-primary"
                                                : kind === "violation"
                                                  ? "stroke-fg-warning-primary"
                                                  : "stroke-fg-quaternary"
                                        }
                                    />
                                );
                            })}
                            {linking &&
                                (() => {
                                    const from = byId.get(linking.from);
                                    const fi = rowIndex.get(linking.from);
                                    if (!from?.endDate || fi === undefined) return null;
                                    return (
                                        <path
                                            d={`M${x(from.endDate) + dayWidth} ${fi * ROW + ROW / 2} L${linking.x} ${linking.y}`}
                                            className="stroke-fg-brand-primary"
                                            strokeWidth={1.75}
                                            strokeDasharray="4 3"
                                            fill="none"
                                        />
                                    );
                                })()}
                        </svg>

                        {/* Bars */}
                        {rows.map((r, i) => {
                            if (r.kind === "add" || r.kind === "addPhase") return null;
                            const item = r.item;
                            const pendingStyle = item.review === "pending" ? "border-2 border-dashed" : "";
                            if (r.kind === "phase") {
                                const span = phaseSpans[item.id];
                                if (!span?.startDate || !span.endDate) return null;
                                return (
                                    <div
                                        key={item.id}
                                        className="absolute z-10"
                                        style={{
                                            top: i * ROW + 15,
                                            left: x(span.startDate),
                                            width: (toDay(span.endDate) - toDay(span.startDate) + 1) * dayWidth,
                                            height: 10,
                                        }}
                                        title={`${item.title}: ${fmt(span.startDate)} to ${fmt(span.endDate)}, from its items`}
                                    >
                                        <div className={cx("h-1.5 rounded-full bg-fg-tertiary/70", item.review === "pending" && "bg-fg-brand-primary/40")} />
                                        <span className="absolute top-0 left-0 h-2.5 w-1 rounded-b bg-fg-tertiary/70" />
                                        <span className="absolute top-0 right-0 h-2.5 w-1 rounded-b bg-fg-tertiary/70" />
                                    </div>
                                );
                            }
                            const dates = datesOf(item);
                            const base = baselineBars?.[item.id];
                            const baseBar = base ? (
                                <div
                                    key={`${item.id}-base`}
                                    className="absolute z-10 rounded-full bg-fg-quaternary/60"
                                    style={{
                                        top: i * ROW + ROW - 7,
                                        left: x(base.startDate),
                                        width: Math.max(dayWidth / 2, (toDay(base.endDate) - toDay(base.startDate) + 1) * dayWidth),
                                        height: 3,
                                    }}
                                    title={`${baselineLabel}: ${fmt(base.startDate)} to ${fmt(base.endDate)}`}
                                    data-baseline-bar={item.id}
                                />
                            ) : null;
                            if (!dates.startDate || !dates.endDate) return baseBar;
                            const left = x(dates.startDate);
                            const crit = isCritical(item.id);
                            const label = `${item.title}, ${item.type === "milestone" ? fmt(dates.startDate) : `${fmt(dates.startDate)} to ${fmt(dates.endDate)}`}${crit ? ", on the critical path" : ""}${flagged.has(item.id) ? ", starts before the work it waits on" : ""}${item.review === "pending" ? ", AI suggestion to review" : ""}`;

                            if (item.type === "milestone") {
                                return [
                                    baseBar,
                                    <button
                                        key={item.id}
                                        type="button"
                                        aria-label={label}
                                        title={label}
                                        data-bar={item.id}
                                        onPointerDown={(e) => onPointerDown(e, item, "move")}
                                        onKeyDown={(e) => onBarKey(e, item)}
                                        className={cx(
                                            "absolute z-20 size-4 rotate-45 cursor-grab rounded-[3px] shadow-sm outline-focus-ring focus-visible:outline-2 active:cursor-grabbing",
                                            crit ? "bg-error-solid" : flagged.has(item.id) ? "bg-warning-solid" : "bg-fg-secondary",
                                            item.review === "pending" && "border-2 border-dashed border-brand bg-brand-primary",
                                            selectedId === item.id && "ring-2 ring-brand ring-offset-2",
                                        )}
                                        style={{ top: i * ROW + ROW / 2 - 9, left: left + dayWidth / 2 - 8 }}
                                    />,
                                ];
                            }

                            const w = Math.max(dayWidth, (toDay(dates.endDate) - toDay(dates.startDate) + 1) * dayWidth);
                            return [
                                baseBar,
                                <button
                                    key={item.id}
                                    type="button"
                                    aria-label={label}
                                    title={label}
                                    data-bar={item.id}
                                    onPointerDown={(e) => onPointerDown(e, item, "move")}
                                    onKeyDown={(e) => onBarKey(e, item)}
                                    className={cx(
                                        "group absolute z-20 flex cursor-grab items-center overflow-visible rounded-md px-2 text-left text-xs font-medium shadow-xs outline-focus-ring transition-[box-shadow] select-none focus-visible:outline-2 active:cursor-grabbing",
                                        item.type === "deliverable"
                                            ? "bg-utility-blue-100 text-utility-blue-700 ring-1 ring-utility-blue-300"
                                            : "bg-brand-solid text-white",
                                        crit && item.type !== "deliverable" && "bg-error-solid",
                                        crit && item.type === "deliverable" && "ring-2 ring-error",
                                        flagged.has(item.id) && "ring-warning ring-2",
                                        item.review === "pending" && cx(pendingStyle, "border-brand bg-brand-primary text-brand-secondary shadow-none"),
                                        item.status === "done" && "opacity-60",
                                        selectedId === item.id && "ring-2 ring-brand ring-offset-1",
                                    )}
                                    style={{ top: i * ROW + 8, left, width: w, height: ROW - 18 }}
                                >
                                    <span
                                        aria-hidden
                                        onPointerDown={(e) => onPointerDown(e, item, "start")}
                                        className="absolute inset-y-0 left-0 w-2 cursor-ew-resize opacity-0 group-hover:bg-black/10 group-hover:opacity-100"
                                    />
                                    {w > 60 && <span className="truncate">{item.title}</span>}
                                    <span
                                        aria-hidden
                                        onPointerDown={(e) => onPointerDown(e, item, "end")}
                                        className="absolute inset-y-0 right-0 w-2 cursor-ew-resize opacity-0 group-hover:bg-black/10 group-hover:opacity-100"
                                    />
                                    {!readOnly && (
                                        <span
                                            aria-hidden
                                            title="Drag to the work that waits for this"
                                            onPointerDown={(e) => {
                                                e.stopPropagation();
                                                const box = timeline.current!.getBoundingClientRect();
                                                setLinking({ from: item.id, x: e.clientX - box.left, y: e.clientY - box.top });
                                            }}
                                            className="absolute top-1/2 -right-3 size-2.5 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-fg-brand-primary bg-primary opacity-0 group-hover:opacity-100"
                                            data-link-handle={item.id}
                                        />
                                    )}
                                </button>,
                            ];
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
});

const DragHandle = ({ onPointerDown, label }: { onPointerDown: (e: ReactPointerEvent) => void; label: string }) => (
    <span
        aria-label={label}
        title="Drag to reorder or move to another phase. With the row focused, Alt and Up or Down also moves it."
        onPointerDown={onPointerDown}
        className="cursor-grab touch-none rounded p-0.5 text-fg-quaternary opacity-0 group-hover:opacity-100 hover:bg-primary_hover active:cursor-grabbing"
    >
        <DotsGrid className="size-3.5" />
    </span>
);

const ReviewButtons = ({
    id,
    title,
    decision,
    onDecide,
}: {
    id: string;
    title: string;
    decision: "keep" | "remove" | undefined;
    onDecide: (ids: string[], d: "keep" | "remove" | null) => void;
}) => (
    <span className="flex shrink-0 gap-0.5" role="group" aria-label={`Review ${title}`}>
        {(["keep", "remove"] as const).map((d) => (
            <button
                key={d}
                type="button"
                aria-pressed={decision === d}
                onClick={() => onDecide([id], decision === d ? null : d)}
                className={cx(
                    "rounded-md px-1.5 py-0.5 text-[11px] font-semibold capitalize ring-1 transition ring-inset",
                    decision === d
                        ? d === "keep"
                            ? "ring-success-200 bg-success-primary text-success-primary"
                            : "ring-error-200 bg-error-primary text-error-primary"
                        : "text-tertiary ring-secondary hover:bg-primary_hover",
                )}
            >
                {d}
            </button>
        ))}
    </span>
);

/* Add a phase. Tab turns what you typed into a task in the phase above (M07.01). */
const PhaseAdd = ({
    open,
    onOpen,
    onClose,
    onAdd,
    onIndent,
}: {
    open: boolean;
    onOpen: () => void;
    onClose: () => void;
    onAdd: (title: string) => void;
    onIndent: (title: string) => boolean;
}) => {
    const [title, setTitle] = useState("");
    if (!open)
        return (
            <button
                type="button"
                onClick={onOpen}
                className="flex w-full items-center gap-2 overflow-hidden border-b border-secondary px-3 text-left text-sm font-medium whitespace-nowrap text-tertiary transition hover:bg-primary_hover hover:text-secondary"
                style={{ height: ROW }}
            >
                <LayersThree01 className="size-4 shrink-0" /> <span className="truncate">Add phase</span>
            </button>
        );
    return (
        <form
            className="flex items-center gap-1.5 border-b border-secondary bg-primary px-2"
            style={{ height: ROW }}
            onSubmit={(e) => {
                e.preventDefault();
                if (!title.trim()) return;
                onAdd(title.trim());
                setTitle("");
            }}
        >
            <LayersThree01 className="ml-1 size-4 shrink-0 text-fg-quaternary" />
            <input
                autoFocus
                aria-label="Phase name. Press Tab to make it a task in the phase above."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Escape") onClose();
                    if (e.key === "Tab" && !e.shiftKey && title.trim()) {
                        e.preventDefault();
                        if (onIndent(title.trim())) setTitle("");
                    }
                }}
                onBlur={() => !title && onClose()}
                placeholder="Phase name, then Enter"
                className="h-7 min-w-0 flex-1 rounded-md px-2 text-sm text-primary ring-1 ring-primary outline-none focus:ring-brand"
            />
        </form>
    );
};

/* Add work inside a phase: type, Enter, type the next. Shift+Tab turns it into a new phase. */
const QuickAdd = ({
    open,
    onOpen,
    onClose,
    onAdd,
    onOutdent,
}: {
    open: boolean;
    onOpen: () => void;
    onClose: () => void;
    onAdd: (type: "task" | "milestone" | "deliverable", title: string) => void;
    onOutdent: (title: string) => void;
}) => {
    const [title, setTitle] = useState("");
    const [type, setType] = useState<"task" | "milestone" | "deliverable">("task");
    if (!open)
        return (
            <button
                type="button"
                onClick={onOpen}
                className="flex w-full items-center gap-2 overflow-hidden border-b border-secondary pr-3 pl-9 text-left text-sm whitespace-nowrap text-quaternary transition hover:bg-primary_hover hover:text-tertiary"
                style={{ height: ROW }}
            >
                <Plus className="size-4 shrink-0" /> <span className="truncate">Add task, milestone or deliverable</span>
            </button>
        );
    return (
        <form
            className="flex items-center gap-1.5 border-b border-secondary bg-primary pr-2 pl-8"
            style={{ height: ROW }}
            onSubmit={(e) => {
                e.preventDefault();
                if (!title.trim()) return;
                onAdd(type, title.trim());
                setTitle("");
            }}
        >
            <select
                aria-label="Type"
                value={type}
                onChange={(e) => setType(e.target.value as typeof type)}
                className="h-7 rounded-md bg-secondary px-1 text-xs text-secondary outline-none"
            >
                <option value="task">Task</option>
                <option value="milestone">Milestone</option>
                <option value="deliverable">Deliverable</option>
            </select>
            <input
                autoFocus
                aria-label="Name. Press Enter to add, Shift and Tab to make it a phase."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Escape") onClose();
                    if (e.key === "Tab" && e.shiftKey && title.trim()) {
                        e.preventDefault();
                        onOutdent(title.trim());
                        setTitle("");
                    }
                }}
                onBlur={() => !title && onClose()}
                placeholder="Name, then Enter"
                className="h-7 min-w-0 flex-1 rounded-md px-2 text-sm text-primary ring-1 ring-primary outline-none focus:ring-brand"
            />
        </form>
    );
};
