"use client";

import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { CheckSquare, ChevronDown, ChevronRight, Flag05, LayersThree01, Package, Plus, Stars02 } from "@untitledui/icons";
import { addDays, toDay, weekdayOf } from "@/lib/plan-dates";
import { cx } from "@/utils/cx";

/**
 * Gantt chart for the project plan. Drag a bar to move it, drag its edges to change
 * dates, or focus a bar and use the arrow keys (Shift changes the end date).
 * Dependencies are drawn as arrows; the critical path is highlighted.
 */

export type GanttItem = {
    id: string;
    parentId: string | null;
    type: "phase" | "milestone" | "deliverable" | "task";
    title: string;
    ownerName: string | null;
    startDate: string | null;
    endDate: string | null;
    sortOrder: number;
    createdByAi: boolean;
    sourceRequirement?: string | null;
};

/** Which add row is open: a phase id (add an item to it), "phase" (add a phase) or none. */
export type AddingRow = string | null;

export type Zoom = "week" | "month" | "quarter";
const DAY_WIDTH: Record<Zoom, number> = { week: 36, month: 14, quarter: 5 };
const ROW = 40;
const HEADER = 56;
const LEFT_WIDE = 320;
const LEFT_NARROW = 168;

type Props = {
    items: GanttItem[];
    dependencies: { predecessorId: string; successorId: string }[];
    phaseSpans: Record<string, { startDate: string | null; endDate: string | null }>;
    critical: ReadonlySet<string>;
    violations: ReadonlySet<string>; // "pred:succ"
    workingDays: number[];
    /** Company holidays (YYYY-MM-DD), shaded like days off. */
    holidays?: string[];
    projectStart: string | null;
    projectEnd: string | null;
    zoom: Zoom;
    selectedId: string | null;
    onSelect: (id: string) => void;
    onChangeDates: (id: string, startDate: string, endDate: string) => void;
    onQuickAdd: (parentId: string, type: "task" | "milestone" | "deliverable", title: string) => void;
    onAddPhase: (title: string) => void;
    adding: AddingRow;
    onAddingChange: (row: AddingRow) => void;
};

type Row = { kind: "phase"; item: GanttItem; childCount: number } | { kind: "item"; item: GanttItem } | { kind: "add"; parentId: string } | { kind: "addPhase" };

const TYPE_ICON = { task: CheckSquare, milestone: Flag05, deliverable: Package } as const;

export const Gantt = ({ items, dependencies, phaseSpans, critical, violations, workingDays, holidays = [], projectStart, projectEnd, zoom, selectedId, onSelect, onChangeDates, onQuickAdd, onAddPhase, adding, onAddingChange: setAdding }: Props) => {
    const dayWidth = DAY_WIDTH[zoom];
    const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
    const [preview, setPreview] = useState<{ id: string; startDate: string; endDate: string } | null>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const working = useMemo(() => new Set(workingDays), [workingDays]);
    const holidayDays = useMemo(() => new Set(holidays.map((h) => Math.round(Date.parse(`${h}T00:00:00Z`) / 86_400_000))), [holidays]);
    const isOff = (d: number) => !working.has(weekdayOf(d)) || holidayDays.has(d);
    const [LEFT, setLeft] = useState(LEFT_WIDE);
    useEffect(() => {
        const mq = window.matchMedia("(max-width: 640px)");
        const update = () => setLeft(mq.matches ? LEFT_NARROW : LEFT_WIDE);
        update();
        mq.addEventListener("change", update);
        return () => mq.removeEventListener("change", update);
    }, []);

    /* Rows: phases in order with their items, then anything outside a phase. */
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
                    kids.forEach((k) => out.push({ kind: "item", item: k }));
                    out.push({ kind: "add", parentId: phase.id });
                }
            });
        items.filter((i) => i.type !== "phase" && !i.parentId).forEach((i) => out.push({ kind: "item", item: i }));
        out.push({ kind: "addPhase" });
        return out;
    }, [items, collapsed]);

    /* Visible date range, padded and aligned to a Monday. */
    const range = useMemo(() => {
        const days: number[] = [];
        items.forEach((i) => {
            if (i.startDate) days.push(toDay(i.startDate));
            if (i.endDate) days.push(toDay(i.endDate));
        });
        if (projectStart) days.push(toDay(projectStart));
        if (projectEnd) days.push(toDay(projectEnd));
        const today = toDay(new Date().toISOString().slice(0, 10));
        const min = days.length ? Math.min(...days) : today;
        const max = days.length ? Math.max(...days) : today + 42;
        const start = min - 7 - weekdayOf(min - 7);
        const end = Math.max(max + 21, start + 56);
        return { start, end, days: end - start + 1 };
    }, [items, projectStart, projectEnd]);

    const x = (iso: string) => (toDay(iso) - range.start) * dayWidth;
    const datesOf = (i: GanttItem) => (preview?.id === i.id ? preview : i);

    /* Scroll to today (or the plan start) when the chart first appears. */
    useEffect(() => {
        if (!scroller.current) return;
        const first = items.find((i) => i.startDate)?.startDate;
        const target = first ? toDay(first) : toDay(new Date().toISOString().slice(0, 10));
        scroller.current.scrollLeft = Math.max(0, (target - range.start - 7) * dayWidth);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [zoom]);

    /* Drag to move or resize. */
    const drag = useRef<{ id: string; mode: "move" | "start" | "end"; originX: number; startDate: string; endDate: string; moved: boolean } | null>(null);

    const onPointerDown = (e: ReactPointerEvent, item: GanttItem, mode: "move" | "start" | "end") => {
        if (!item.startDate || !item.endDate) return;
        e.stopPropagation();
        (e.target as Element).setPointerCapture(e.pointerId);
        drag.current = { id: item.id, mode, originX: e.clientX, startDate: item.startDate, endDate: item.endDate, moved: false };
    };

    const onPointerMove = (e: ReactPointerEvent) => {
        const d = drag.current;
        if (!d) return;
        const delta = Math.round((e.clientX - d.originX) / dayWidth);
        if (delta !== 0) d.moved = true;
        let { startDate, endDate } = d;
        if (d.mode === "move") (startDate = addDays(d.startDate, delta)), (endDate = addDays(d.endDate, delta));
        if (d.mode === "end") endDate = addDays(d.endDate, delta) < d.startDate ? d.startDate : addDays(d.endDate, delta);
        if (d.mode === "start") startDate = addDays(d.startDate, delta) > d.endDate ? d.endDate : addDays(d.startDate, delta);
        setPreview({ id: d.id, startDate, endDate });
    };

    const onPointerUp = () => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        if (!d.moved) {
            setPreview(null);
            onSelect(d.id);
            return;
        }
        if (preview && (preview.startDate !== d.startDate || preview.endDate !== d.endDate)) onChangeDates(d.id, preview.startDate, preview.endDate);
        // Keep the preview until fresh data arrives, so the bar doesn't jump back.
        setTimeout(() => setPreview(null), 1500);
    };

    const onBarKey = (e: React.KeyboardEvent, item: GanttItem) => {
        if (!item.startDate || !item.endDate) return;
        if (e.key === "Enter" || e.key === " ") return (e.preventDefault(), onSelect(item.id));
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        if (e.shiftKey) {
            const end = addDays(item.endDate, step);
            if (end >= item.startDate) onChangeDates(item.id, item.startDate, end);
        } else onChangeDates(item.id, addDays(item.startDate, step), addDays(item.endDate, step));
    };

    /* Header labels. */
    const months = useMemo(() => {
        const out: { label: string; left: number; width: number }[] = [];
        let d = range.start;
        while (d <= range.end) {
            const date = new Date(d * 86_400_000);
            const next = Math.min(range.end + 1, Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) / 86_400_000));
            out.push({ label: date.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" }), left: (d - range.start) * dayWidth, width: (next - d) * dayWidth });
            d = next;
        }
        return out;
    }, [range, dayWidth]);

    const ticks = useMemo(() => {
        const out: { label: string; left: number; weekend: boolean; day: number }[] = [];
        for (let d = range.start; d <= range.end; d++) {
            const show = zoom === "week" || (zoom === "month" && weekdayOf(d) === 0);
            if (show || isOff(d)) {
                out.push({ label: show ? String(new Date(d * 86_400_000).getUTCDate()) : "", left: (d - range.start) * dayWidth, weekend: isOff(d), day: d });
            }
        }
        return out;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [range, dayWidth, zoom, working, holidayDays]);

    const rowIndex = new Map<string, number>();
    rows.forEach((r, i) => (r.kind === "phase" || r.kind === "item") && rowIndex.set(r.item.id, i));
    const width = range.days * dayWidth;
    const height = rows.length * ROW;
    const todayX = (toDay(new Date().toISOString().slice(0, 10)) - range.start) * dayWidth;

    return (
        <div ref={scroller} className="relative overflow-auto rounded-xl border border-secondary bg-primary" style={{ maxHeight: "calc(100dvh - 300px)" }}>
            <div className="relative" style={{ width: LEFT + width, minHeight: HEADER + height }}>
                {/* Header */}
                <div className="sticky top-0 z-30 flex border-b border-secondary bg-primary" style={{ height: HEADER }}>
                    <div className="sticky left-0 z-40 flex items-end border-r border-secondary bg-primary px-4 pb-2 text-xs font-medium text-tertiary" style={{ width: LEFT, minWidth: LEFT }}>
                        Work
                    </div>
                    <div className="relative" style={{ width }}>
                        {months.map((m) => (
                            <div key={m.left} className="absolute top-0 truncate border-l border-secondary px-2 pt-2 text-xs font-semibold text-secondary" style={{ left: m.left, width: m.width }}>
                                {m.label}
                            </div>
                        ))}
                        {ticks
                            .filter((t) => t.label)
                            .map((t) => (
                                <div key={t.day} className={cx("absolute bottom-1.5 text-center text-[11px]", t.weekend ? "text-quaternary" : "text-tertiary")} style={{ left: t.left, width: dayWidth }}>
                                    {t.label}
                                </div>
                            ))}
                    </div>
                </div>

                {/* Body */}
                <div className="relative flex" onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
                    {/* Outline */}
                    <div className="sticky left-0 z-20 border-r border-secondary bg-primary" style={{ width: LEFT, minWidth: LEFT }}>
                        {rows.map((r, i) =>
                            r.kind === "addPhase" ? (
                                <PhaseAdd key="add-phase" open={adding === "phase"} onOpen={() => setAdding("phase")} onClose={() => setAdding(null)} onAdd={onAddPhase} />
                            ) : r.kind === "add" ? (
                                <QuickAdd key={`add-${r.parentId}`} open={adding === r.parentId} onOpen={() => setAdding(r.parentId)} onClose={() => setAdding(null)} onAdd={(type, title) => onQuickAdd(r.parentId, type, title)} />
                            ) : r.kind === "phase" ? (
                                <button
                                    key={r.item.id}
                                    onClick={() => onSelect(r.item.id)}
                                    className={cx("flex w-full items-center gap-2 border-b border-secondary bg-secondary/60 px-2 text-left transition hover:bg-secondary", selectedId === r.item.id && "bg-brand-primary/50")}
                                    style={{ height: ROW }}
                                >
                                    <span
                                        role="button"
                                        tabIndex={0}
                                        aria-label={collapsed.has(r.item.id) ? "Expand phase" : "Collapse phase"}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setCollapsed((c) => {
                                                const n = new Set(c);
                                                n.has(r.item.id) ? n.delete(r.item.id) : n.add(r.item.id);
                                                return n;
                                            });
                                        }}
                                        className="rounded p-1 text-fg-quaternary hover:bg-primary_hover"
                                    >
                                        {collapsed.has(r.item.id) ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate font-display text-sm font-semibold text-primary">{r.item.title}</span>
                                    <span className="pr-2 text-xs text-quaternary">{r.childCount}</span>
                                </button>
                            ) : (
                                <button
                                    key={r.item.id}
                                    onClick={() => onSelect(r.item.id)}
                                    className={cx("flex w-full items-center gap-2.5 border-b border-secondary pr-3 pl-9 text-left transition hover:bg-primary_hover", selectedId === r.item.id && "bg-brand-primary/50")}
                                    style={{ height: ROW }}
                                >
                                    {(() => {
                                        const Icon = TYPE_ICON[r.item.type as keyof typeof TYPE_ICON];
                                        return <Icon className={cx("size-4 shrink-0", critical.has(r.item.id) ? "text-fg-error-primary" : "text-fg-quaternary")} />;
                                    })()}
                                    <span className="min-w-0 flex-1 truncate text-sm text-secondary">{r.item.title}</span>
                                    {r.item.createdByAi &&
                                        (r.item.sourceRequirement ? (
                                            <Stars02 className="size-3.5 shrink-0 text-fg-brand-primary" aria-label="Drafted by AI from your documents" />
                                        ) : (
                                            <span className="shrink-0 rounded-full px-1.5 py-px text-[11px] font-medium text-tertiary ring-1 ring-secondary ring-inset" title="AI suggested this. It isn't in your documents.">
                                                Suggested
                                            </span>
                                        ))}
                                    {r.item.ownerName && <span className="max-w-20 shrink-0 truncate text-xs text-quaternary">{r.item.ownerName}</span>}
                                </button>
                            ),
                        )}
                    </div>

                    {/* Timeline */}
                    <div className="relative" style={{ width, height }}>
                        {/* Days off */}
                        {zoom !== "quarter" &&
                            ticks
                                .filter((t) => t.weekend)
                                .map((t) => <div key={`w${t.day}`} className="absolute top-0 bottom-0 bg-secondary/70" style={{ left: t.left, width: dayWidth }} />)}
                        {/* Row lines */}
                        {rows.map((r, i) => (
                            <div key={i} className={cx("absolute right-0 left-0 border-b border-secondary", r.kind === "phase" && "bg-secondary/40")} style={{ top: i * ROW, height: ROW }} />
                        ))}
                        {/* Project end */}
                        {projectEnd && <div className="absolute top-0 bottom-0 border-l-2 border-dashed border-utility-orange-400" style={{ left: x(projectEnd) + dayWidth }} title="Project end date" />}
                        {/* Today */}
                        {todayX >= 0 && todayX <= width && (
                            <div className="absolute top-0 bottom-0 z-10 w-px bg-brand-solid" style={{ left: todayX + dayWidth / 2 }}>
                                <span className="absolute -top-0.5 -left-1 size-2 rounded-full bg-brand-solid" />
                            </div>
                        )}

                        {/* Dependency arrows */}
                        <svg className="pointer-events-none absolute inset-0 z-10" width={width} height={height} aria-hidden>
                            <defs>
                                {["normal", "critical", "violation"].map((k) => (
                                    <marker key={k} id={`arrow-${k}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                                        <path d="M0 0 L8 4 L0 8 z" className={k === "critical" ? "fill-fg-error-primary" : k === "violation" ? "fill-fg-warning-primary" : "fill-fg-quaternary"} />
                                    </marker>
                                ))}
                            </defs>
                            {dependencies.map((d) => {
                                const pi = rowIndex.get(d.predecessorId);
                                const si = rowIndex.get(d.successorId);
                                const p = items.find((i) => i.id === d.predecessorId);
                                const s = items.find((i) => i.id === d.successorId);
                                if (pi === undefined || si === undefined || !p || !s) return null;
                                const pd = datesOf(p);
                                const sd = datesOf(s);
                                if (!pd.endDate || !sd.startDate) return null;
                                const x1 = x(pd.endDate) + dayWidth;
                                const y1 = pi * ROW + ROW / 2;
                                const x2 = x(sd.startDate);
                                const y2 = si * ROW + ROW / 2;
                                const kind = violations.has(`${d.predecessorId}:${d.successorId}`) ? "violation" : critical.has(d.predecessorId) && critical.has(d.successorId) ? "critical" : "normal";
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
                                        className={kind === "critical" ? "stroke-fg-error-primary" : kind === "violation" ? "stroke-fg-warning-primary" : "stroke-fg-quaternary"}
                                    />
                                );
                            })}
                        </svg>

                        {/* Bars */}
                        {rows.map((r, i) => {
                            if (r.kind === "add" || r.kind === "addPhase") return null;
                            const item = r.item;
                            if (r.kind === "phase") {
                                const span = phaseSpans[item.id];
                                if (!span?.startDate || !span.endDate) return null;
                                const left = x(span.startDate);
                                const w = (toDay(span.endDate) - toDay(span.startDate) + 1) * dayWidth;
                                return (
                                    <div key={item.id} className="absolute z-10" style={{ top: i * ROW + 15, left, width: w, height: 10 }}>
                                        <div className="h-1.5 rounded-full bg-fg-tertiary/70" />
                                        <span className="absolute top-0 left-0 h-2.5 w-1 rounded-b bg-fg-tertiary/70" />
                                        <span className="absolute top-0 right-0 h-2.5 w-1 rounded-b bg-fg-tertiary/70" />
                                    </div>
                                );
                            }
                            const dates = datesOf(item);
                            if (!dates.startDate || !dates.endDate) return null;
                            const left = x(dates.startDate);
                            const isCritical = critical.has(item.id);
                            const label = `${item.title}, ${new Date(dates.startDate + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" })} to ${new Date(dates.endDate + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" })}${isCritical ? ", on the critical path" : ""}`;

                            if (item.type === "milestone") {
                                return (
                                    <button
                                        key={item.id}
                                        aria-label={label}
                                        title={label}
                                        onPointerDown={(e) => onPointerDown(e, item, "move")}
                                        onKeyDown={(e) => onBarKey(e, item)}
                                        className={cx(
                                            "absolute z-20 size-4 rotate-45 cursor-grab rounded-[3px] shadow-sm outline-focus-ring focus-visible:outline-2 active:cursor-grabbing",
                                            isCritical ? "bg-error-solid" : "bg-fg-secondary",
                                            selectedId === item.id && "ring-2 ring-brand ring-offset-2",
                                        )}
                                        style={{ top: i * ROW + ROW / 2 - 8, left: left + dayWidth / 2 - 8 }}
                                    />
                                );
                            }

                            const w = Math.max(dayWidth, (toDay(dates.endDate) - toDay(dates.startDate) + 1) * dayWidth);
                            return (
                                <button
                                    key={item.id}
                                    aria-label={label}
                                    title={label}
                                    onPointerDown={(e) => onPointerDown(e, item, "move")}
                                    onKeyDown={(e) => onBarKey(e, item)}
                                    className={cx(
                                        "group absolute z-20 flex cursor-grab items-center overflow-hidden rounded-md px-2 text-left text-xs font-medium shadow-xs outline-focus-ring transition-[box-shadow] select-none focus-visible:outline-2 active:cursor-grabbing",
                                        item.type === "deliverable" ? "bg-utility-blue-100 text-utility-blue-700 ring-1 ring-utility-blue-300" : "bg-brand-solid text-white",
                                        isCritical && item.type !== "deliverable" && "bg-error-solid",
                                        isCritical && item.type === "deliverable" && "ring-2 ring-error",
                                        selectedId === item.id && "ring-2 ring-brand ring-offset-1",
                                    )}
                                    style={{ top: i * ROW + 8, left, width: w, height: ROW - 16 }}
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
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
};

/* Quick add row under each phase. */
const PhaseAdd = ({ open, onOpen, onClose, onAdd }: { open: boolean; onOpen: () => void; onClose: () => void; onAdd: (title: string) => void }) => {
    const [title, setTitle] = useState("");
    if (!open)
        return (
            <button onClick={onOpen} className="flex w-full items-center gap-2 overflow-hidden border-b border-secondary px-3 text-left text-sm font-medium whitespace-nowrap text-tertiary transition hover:bg-primary_hover hover:text-secondary" style={{ height: ROW }}>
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
                aria-label="Phase name"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && onClose()}
                onBlur={() => !title && onClose()}
                placeholder="Phase name, then Enter"
                className="h-7 min-w-0 flex-1 rounded-md px-2 text-sm text-primary ring-1 ring-primary outline-none focus:ring-brand"
            />
        </form>
    );
};

const QuickAdd = ({ open, onOpen, onClose, onAdd }: { open: boolean; onOpen: () => void; onClose: () => void; onAdd: (type: "task" | "milestone" | "deliverable", title: string) => void }) => {
    const [title, setTitle] = useState("");
    const [type, setType] = useState<"task" | "milestone" | "deliverable">("task");
    if (!open)
        return (
            <button onClick={onOpen} className="flex w-full items-center gap-2 overflow-hidden border-b border-secondary pr-3 pl-9 text-left text-sm whitespace-nowrap text-quaternary transition hover:bg-primary_hover hover:text-tertiary" style={{ height: ROW }}>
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
            <select aria-label="Type" value={type} onChange={(e) => setType(e.target.value as typeof type)} className="h-7 rounded-md bg-secondary px-1 text-xs text-secondary outline-none">
                <option value="task">Task</option>
                <option value="milestone">Milestone</option>
                <option value="deliverable">Deliverable</option>
            </select>
            <input
                autoFocus
                aria-label="Name"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && onClose()}
                onBlur={() => !title && onClose()}
                placeholder="Name, then Enter"
                className="h-7 min-w-0 flex-1 rounded-md px-2 text-sm text-primary ring-1 ring-primary outline-none focus:ring-brand"
            />
        </form>
    );
};

