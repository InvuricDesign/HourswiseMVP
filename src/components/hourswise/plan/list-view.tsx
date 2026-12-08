"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, FilterLines, Stars02 } from "@untitledui/icons";
import type { PlanItem } from "@/server/domain/plan";
import { cx } from "@/utils/cx";
import type { PanelOwner } from "./item-panel";

/**
 * The plan as a table (M07.04): rows grouped by phase, every column editable in place,
 * sort by any column and filter by owner, status and dates. Edits save at once and show
 * on the Gantt the same moment, because both read the same plan.
 */

type Patch = Partial<Pick<PlanItem, "title" | "ownerId" | "startDate" | "endDate" | "status" | "priority" | "effortHours">>;
type SortKey = "order" | "title" | "type" | "owner" | "start" | "end" | "status" | "priority" | "effort";

type Props = {
    items: PlanItem[];
    owners: PanelOwner[];
    flagged: ReadonlySet<string>;
    selectedId: string | null;
    readOnly: boolean;
    decisions: Record<string, "keep" | "remove">;
    onSelect: (id: string) => void;
    onSave: (id: string, patch: Patch) => void;
    /** Select several items and reassign them together (Spec C M09.03). */
    onReassign?: (ids: string[]) => void;
};

const TYPE = { phase: "Phase", task: "Task", milestone: "Milestone", deliverable: "Deliverable" } as const;
const STATUS: Record<PlanItem["status"], string> = {
    not_started: "Not started",
    in_progress: "In progress",
    done: "Done",
    blocked: "Blocked",
    cancelled: "Cancelled",
};
const PRIORITY_RANK = { high: 0, normal: 1, low: 2 };
const cell =
    "h-8 w-full min-w-0 rounded-md bg-transparent px-2 text-sm text-primary outline-none ring-1 ring-transparent ring-inset hover:ring-secondary focus:bg-primary focus:ring-2 focus:ring-brand disabled:hover:ring-transparent";

export const ListView = ({ items, owners, flagged, selectedId, readOnly, decisions, onSelect, onSave, onReassign }: Props) => {
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const canPick = !!onReassign && !readOnly;
    const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "order", dir: 1 });
    const [ownerFilter, setOwnerFilter] = useState<string>("all");
    const [statusFilter, setStatusFilter] = useState<string>("all");
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");
    const ownerName = useMemo(() => new Map(owners.map((o) => [o.userId, o.name])), [owners]);
    const filtering = ownerFilter !== "all" || statusFilter !== "all" || from || to;

    const groups = useMemo(() => {
        const phases = items.filter((i) => i.type === "phase").sort((a, b) => a.sortOrder - b.sortOrder);
        const keep = (i: PlanItem) =>
            (ownerFilter === "all" || (ownerFilter === "none" ? !i.ownerId : i.ownerId === ownerFilter)) &&
            (statusFilter === "all" || i.status === statusFilter) &&
            (!from || (i.endDate ?? "") >= from) &&
            (!to || (i.startDate ?? "9999") <= to);
        const value = (i: PlanItem): string | number => {
            switch (sort.key) {
                case "title":
                    return i.title.toLowerCase();
                case "type":
                    return i.type;
                case "owner":
                    return (i.ownerId ? ownerName.get(i.ownerId) : "~") ?? "~";
                case "start":
                    return i.startDate ?? "9999";
                case "end":
                    return i.endDate ?? "9999";
                case "status":
                    return i.status;
                case "priority":
                    return PRIORITY_RANK[i.priority];
                case "effort":
                    return i.effortHours ?? -1;
                default:
                    return i.sortOrder;
            }
        };
        return phases
            .map((phase) => ({
                phase,
                rows: items
                    .filter((i) => i.parentId === phase.id && keep(i))
                    .sort((a, b) => {
                        const va = value(a);
                        const vb = value(b);
                        return (va < vb ? -1 : va > vb ? 1 : a.sortOrder - b.sortOrder) * sort.dir;
                    }),
            }))
            .filter((g) => !filtering || g.rows.length > 0);
    }, [items, sort, ownerFilter, statusFilter, from, to, ownerName, filtering]);

    const header = (key: SortKey, label: string, className = "") => (
        <th
            scope="col"
            className={cx("px-2 py-2 text-left text-xs font-medium text-tertiary", className)}
            aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
        >
            <button
                type="button"
                onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))}
                className="inline-flex items-center gap-1 rounded hover:text-secondary"
            >
                {label}
                {sort.key === key && (sort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
            </button>
        </th>
    );
    const select = "h-8 rounded-lg bg-primary px-2 text-sm text-secondary ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";

    return (
        <div className="flex flex-col gap-3" data-list-view>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
                <FilterLines className="size-4 text-fg-quaternary" />
                <select aria-label="Owner" className={select} value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)}>
                    <option value="all">Everyone</option>
                    <option value="none">No owner</option>
                    {owners.map((o) => (
                        <option key={o.userId} value={o.userId}>
                            {o.name}
                        </option>
                    ))}
                </select>
                <select aria-label="Status" className={select} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                    <option value="all">Any status</option>
                    {Object.entries(STATUS).map(([v, l]) => (
                        <option key={v} value={v}>
                            {l}
                        </option>
                    ))}
                </select>
                <label className="flex items-center gap-1.5 text-sm text-tertiary">
                    From <input type="date" aria-label="From date" className={select} value={from} onChange={(e) => setFrom(e.target.value)} />
                </label>
                <label className="flex items-center gap-1.5 text-sm text-tertiary">
                    to <input type="date" aria-label="To date" className={select} value={to} onChange={(e) => setTo(e.target.value)} />
                </label>
                {filtering && (
                    <button
                        type="button"
                        onClick={() => (setOwnerFilter("all"), setStatusFilter("all"), setFrom(""), setTo(""))}
                        className="text-sm font-semibold text-brand-secondary hover:underline"
                    >
                        Clear filters
                    </button>
                )}
            </div>

            {canPick && picked.size > 0 && (
                <div className="flex items-center gap-3 rounded-lg bg-brand-primary px-4 py-2 text-sm" role="status">
                    <span className="font-semibold text-brand-secondary">{picked.size} selected</span>
                    <button
                        type="button"
                        onClick={() => onReassign!([...picked])}
                        className="rounded-md bg-primary px-3 py-1 font-semibold text-secondary ring-1 ring-primary transition hover:bg-primary_hover"
                    >
                        Reassign
                    </button>
                    <button type="button" onClick={() => setPicked(new Set())} className="font-semibold text-tertiary hover:text-secondary">
                        Clear
                    </button>
                </div>
            )}
            <div className="overflow-x-auto rounded-xl border border-secondary">
                <table className="w-full min-w-[1120px] table-fixed border-collapse">
                    <colgroup>
                        <col className="w-[27%]" />
                        <col className="w-[8%]" />
                        <col className="w-[14%]" />
                        <col className="w-[12%]" />
                        <col className="w-[12%]" />
                        <col className="w-[11%]" />
                        <col className="w-[9%]" />
                        <col className="w-[7%]" />
                    </colgroup>
                    <thead className="border-b border-secondary bg-secondary/40">
                        <tr>
                            {header("title", "Title", "pl-4")}
                            {header("type", "Type")}
                            {header("owner", "Owner")}
                            {header("start", "Start")}
                            {header("end", "End")}
                            {header("status", "Status")}
                            {header("priority", "Priority")}
                            {header("effort", "Effort (h)")}
                        </tr>
                    </thead>
                    {groups.map(({ phase, rows }) => (
                        <tbody key={phase.id} className="border-b border-secondary last:border-b-0">
                            <tr className="bg-secondary/40">
                                <th colSpan={8} scope="rowgroup" className="px-4 py-2 text-left font-display text-sm font-semibold text-primary">
                                    <button type="button" onClick={() => onSelect(phase.id)} className="hover:underline">
                                        {phase.title}
                                    </button>
                                    <span className="ml-2 text-xs font-normal text-quaternary">{rows.length}</span>
                                    {phase.review === "pending" && (
                                        <span className="ml-2 rounded-full bg-brand-primary px-2 py-0.5 text-xs font-medium text-brand-secondary">
                                            AI suggestion
                                        </span>
                                    )}
                                </th>
                            </tr>
                            {rows.length === 0 && (
                                <tr>
                                    <td colSpan={8} className="px-4 py-3 text-sm text-quaternary">
                                        No items yet. Add them on the Gantt or by typing in the phase.
                                    </td>
                                </tr>
                            )}
                            {rows.map((i) => {
                                const locked = readOnly || i.review === "pending";
                                return (
                                    <tr
                                        key={i.id}
                                        className={cx(
                                            "border-t border-secondary transition hover:bg-primary_hover",
                                            selectedId === i.id && "bg-brand-primary/40",
                                            i.review === "pending" && "bg-brand-primary/10",
                                            decisions[i.id] === "remove" && "opacity-50",
                                        )}
                                        data-list-row={i.id}
                                    >
                                        <td className="py-1 pr-2 pl-3">
                                            <div className="flex items-center gap-1.5">
                                                {canPick && (
                                                    <input
                                                        type="checkbox"
                                                        aria-label={`Select ${i.title}`}
                                                        disabled={i.review === "pending"}
                                                        checked={picked.has(i.id)}
                                                        onChange={(e) =>
                                                            setPicked((s) => {
                                                                const n = new Set(s);
                                                                if (e.target.checked) n.add(i.id);
                                                                else n.delete(i.id);
                                                                return n;
                                                            })
                                                        }
                                                        className="size-4 shrink-0 accent-[var(--color-brand-600)]"
                                                    />
                                                )}
                                                <input
                                                    aria-label={`Title of ${i.title}`}
                                                    className={cx(cell, "font-medium")}
                                                    defaultValue={i.title}
                                                    key={i.title}
                                                    disabled={locked}
                                                    onBlur={(e) =>
                                                        e.target.value.trim() &&
                                                        e.target.value.trim() !== i.title &&
                                                        onSave(i.id, { title: e.target.value.trim() })
                                                    }
                                                />
                                                {flagged.has(i.id) && (
                                                    <AlertTriangle
                                                        className="size-4 shrink-0 text-fg-warning-primary"
                                                        aria-label="Starts before the work it waits on"
                                                    />
                                                )}
                                                {i.basis === "suggested" && (
                                                    <span className="shrink-0 rounded-full px-1.5 text-[11px] text-tertiary ring-1 ring-secondary ring-inset">
                                                        Suggested
                                                    </span>
                                                )}
                                                {i.basis === "document" && (
                                                    <Stars02 className="size-3.5 shrink-0 text-fg-brand-primary" aria-label="From your documents" />
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => onSelect(i.id)}
                                                    className="shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold text-tertiary hover:bg-primary_hover hover:text-secondary"
                                                >
                                                    Open
                                                </button>
                                            </div>
                                        </td>
                                        <td className="px-2 text-sm text-tertiary">{TYPE[i.type]}</td>
                                        <td className="px-1">
                                            <select
                                                aria-label={`Owner of ${i.title}`}
                                                className={cell}
                                                value={i.ownerId ?? ""}
                                                disabled={locked}
                                                onChange={(e) => onSave(i.id, { ownerId: e.target.value || null })}
                                            >
                                                <option value="">{i.ownerRole ? `Unassigned (${i.ownerRole})` : "No owner"}</option>
                                                {owners.map((o) => (
                                                    <option key={o.userId} value={o.userId}>
                                                        {o.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </td>
                                        <td className="px-1">
                                            <input
                                                type="date"
                                                aria-label={`${i.type === "milestone" ? "Date" : "Start"} of ${i.title}`}
                                                className={cell}
                                                defaultValue={i.startDate ?? ""}
                                                key={`s${i.startDate}`}
                                                disabled={locked}
                                                onChange={(e) =>
                                                    e.target.value &&
                                                    onSave(
                                                        i.id,
                                                        i.type === "milestone"
                                                            ? { startDate: e.target.value, endDate: e.target.value }
                                                            : { startDate: e.target.value },
                                                    )
                                                }
                                            />
                                        </td>
                                        <td className="px-1">
                                            {i.type === "milestone" ? (
                                                <span className="px-2 text-sm text-quaternary">Same day</span>
                                            ) : (
                                                <input
                                                    type="date"
                                                    aria-label={`End of ${i.title}`}
                                                    className={cell}
                                                    defaultValue={i.endDate ?? ""}
                                                    key={`e${i.endDate}`}
                                                    disabled={locked}
                                                    onChange={(e) => e.target.value && onSave(i.id, { endDate: e.target.value })}
                                                />
                                            )}
                                        </td>
                                        <td className="px-1">
                                            <select
                                                aria-label={`Status of ${i.title}`}
                                                className={cell}
                                                value={i.status}
                                                disabled={locked}
                                                onChange={(e) => onSave(i.id, { status: e.target.value as PlanItem["status"] })}
                                            >
                                                {Object.entries(STATUS).map(([v, l]) => (
                                                    <option key={v} value={v}>
                                                        {l}
                                                    </option>
                                                ))}
                                            </select>
                                        </td>
                                        <td className="px-1">
                                            {i.type === "task" ? (
                                                <select
                                                    aria-label={`Priority of ${i.title}`}
                                                    className={cell}
                                                    value={i.priority}
                                                    disabled={locked}
                                                    onChange={(e) => onSave(i.id, { priority: e.target.value as PlanItem["priority"] })}
                                                >
                                                    <option value="high">High</option>
                                                    <option value="normal">Normal</option>
                                                    <option value="low">Low</option>
                                                </select>
                                            ) : (
                                                <span className="px-2 text-sm text-quaternary">·</span>
                                            )}
                                        </td>
                                        <td className="px-1 pr-3">
                                            {i.type === "task" ? (
                                                <input
                                                    type="number"
                                                    min={0}
                                                    step={0.5}
                                                    aria-label={`Effort of ${i.title} in hours`}
                                                    className={cx(cell, "w-20")}
                                                    defaultValue={i.effortHours ?? ""}
                                                    key={`f${i.effortHours}`}
                                                    disabled={locked}
                                                    onBlur={(e) => {
                                                        const n = e.target.value === "" ? null : Number(e.target.value);
                                                        if ((n === null || n >= 0) && n !== i.effortHours) onSave(i.id, { effortHours: n });
                                                    }}
                                                />
                                            ) : (
                                                <span className="px-2 text-sm text-quaternary">·</span>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    ))}
                    {groups.length === 0 && (
                        <tbody>
                            <tr>
                                <td colSpan={8} className="px-4 py-8 text-center text-sm text-tertiary">
                                    Nothing matches these filters.
                                </td>
                            </tr>
                        </tbody>
                    )}
                </table>
            </div>
        </div>
    );
};
