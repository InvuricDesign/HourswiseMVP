"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { AlertTriangle, Download01, Grid01, List, Plus, ShieldTick, Trash01, XClose } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { addClientActionAction } from "@/app/(app)/coordination-actions";
import { deleteRiskAction, raiseRiskAction, riskToIssueAction, setRiskStatusAction, updateRiskAction } from "@/app/(app)/execution-actions";
import { Button } from "@/components/base/buttons/button";
import { AiButton } from "@/components/hourswise/changes/change-dialogs";
import { FormAlert } from "@/components/hourswise/forms";
import { EscalateDialog } from "@/components/hourswise/governance/escalate-dialog";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { RiskScanDialog } from "@/components/hourswise/risks/risk-scan-dialog";
import {
    LEVELS,
    type Level,
    RISK_STATUS_LABELS,
    RISK_TYPE_LABELS,
    type Rating,
    type RiskStatus,
    type RiskType,
    SEVERITIES,
    SEVERITY_LABELS,
    type Severity,
    WAITING_ON,
    WAITING_ON_LABELS,
    type WaitingOn,
    canBecomeClientAction,
    isOpenStatus,
    riskRating,
} from "@/server/domain/risk";
import type { RegisterView, RiskView } from "@/server/services/execution-services";
import type { ScanView } from "@/server/services/risk-scan-service";
import { cx } from "@/utils/cx";

const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
const field =
    "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand disabled:bg-disabled_subtle disabled:text-disabled";
const LEVEL_LABEL: Record<Level, string> = { low: "Low", medium: "Medium", high: "High" };
const RATING_TONE: Record<Rating, string> = {
    critical: "bg-error-primary text-error-primary ring-error-200",
    high: "bg-warning-primary text-warning-primary ring-warning-200",
    medium: "bg-secondary text-secondary ring-secondary",
    low: "bg-primary text-tertiary ring-secondary",
};
const fmtDay = (iso: string | null) =>
    iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null;

const RatingPill = ({ rating }: { rating: Rating }) => (
    <span className={cx("inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset", RATING_TONE[rating])}>{rating}</span>
);
const RedDot = () => <span className="inline-block size-2 shrink-0 rounded-full bg-error-solid" title="Red blocker" aria-label="Red blocker" />;

type Filters = {
    type: "all" | RiskType;
    status: "open" | "all" | "closed";
    rating: "all" | Rating;
    owner: "all" | string;
    redOnly: boolean;
    cell: { l: Level; i: Level } | null;
};

/** Risks, issues and blockers (M10.06): the register with filters, the risk grid, and each item's panel. */
export const RegisterScreen = ({
    projectId,
    projectName,
    data,
    initialItem = null,
    archived = false,
    preview = false,
    scan = null,
}: {
    projectId: string;
    projectName: string;
    data: RegisterView;
    initialItem?: string | null;
    archived?: boolean;
    preview?: boolean;
    /** Scan for risks (M10.05), for the PM: whether AI is on and the last scan. */
    scan?: { aiAvailable: boolean; latest: ScanView | null } | null;
}) => {
    const [scanning, setScanning] = useState(false);
    const router = useRouter();
    const [filters, setFilters] = useState<Filters>({ type: "all", status: "open", rating: "all", owner: "all", redOnly: false, cell: null });
    const [view, setView] = useState<"list" | "grid">("list");
    const [selectedId, setSelectedId] = useState<string | null>(initialItem);
    const [creating, setCreating] = useState(false);
    const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const names = useMemo(() => new Map(data.members.map((m) => [m.userId, m.name])), [data.members]);

    const shown = useMemo(() => {
        const list = data.items.filter(
            (i) =>
                (filters.type === "all" || i.type === filters.type) &&
                (filters.status === "all" ||
                    (filters.status === "open" ? isOpenStatus(i.status) || i.status === "suggested" : !isOpenStatus(i.status) && i.status !== "suggested")) &&
                (filters.rating === "all" || i.rating === filters.rating) &&
                (filters.owner === "all" || i.ownerId === filters.owner) &&
                (!filters.redOnly || i.red) &&
                (!filters.cell || (i.type === "risk" && i.likelihood === filters.cell.l && i.impact === filters.cell.i)),
        );
        // Red blockers alone: oldest first (M10.06).
        return filters.redOnly ? [...list].sort((a, b) => a.openedAt.localeCompare(b.openedAt)) : list;
    }, [data.items, filters]);
    const selected = data.items.find((i) => i.id === selectedId) ?? null;
    const redCount = data.items.filter((i) => i.red).length;
    const canWork = data.canWork && !archived;

    return (
        <>
            <ProjectHeader
                projectId={projectId}
                projectName={projectName}
                active="risks"
                assistant={!preview}
                archived={archived}
                actions={
                    canWork ? (
                        <Button size="sm" iconLeading={Plus} onClick={() => setCreating(true)}>
                            New item
                        </Button>
                    ) : undefined
                }
            />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
                <div className="flex hw-rise flex-wrap items-end justify-between gap-3">
                    <div>
                        <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Risks and issues</h1>
                        <p className="text-md text-tertiary">Everything that threatens delivery, with an owner and an outcome.</p>
                    </div>
                    <span className="flex flex-wrap items-center gap-4">
                        {scan && data.canManage && !archived && (
                            <AiButton busy={false} onClick={() => setScanning(true)}>
                                Scan for risks
                            </AiButton>
                        )}
                        {data.items.length > 0 && (
                            <a
                                href={preview ? "#" : `/projects/${projectId}/risks/export`}
                                className="inline-flex items-center gap-1.5 text-sm font-semibold text-tertiary transition hover:text-secondary"
                                download
                            >
                                <Download01 className="size-4" /> Export CSV
                            </a>
                        )}
                    </span>
                </div>
                {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}
                {scan && scanning && (
                    <RiskScanDialog
                        open
                        onClose={() => setScanning(false)}
                        projectId={projectId}
                        aiAvailable={scan.aiAvailable}
                        latest={scan.latest}
                        preview={preview}
                        onAddByHand={() => (setScanning(false), setCreating(true))}
                    />
                )}

                {data.items.length === 0 ? (
                    <PreviewEmptyState
                        icon={ShieldTick}
                        title="Nothing threatening delivery yet"
                        description="Risks, issues and blockers live here with an owner and an outcome. Blockers also arrive when someone marks a task Blocked."
                        actions={
                            canWork ? (
                                <Button iconLeading={Plus} onClick={() => setCreating(true)}>
                                    Raise the first item
                                </Button>
                            ) : undefined
                        }
                        preview={<GhostTable rows={6} />}
                    />
                ) : (
                    <>
                        <div className="flex hw-rise flex-wrap items-center gap-2" style={{ animationDelay: "60ms" }}>
                            <Select
                                value={filters.type}
                                onChange={(v) => setFilters((f) => ({ ...f, type: v as Filters["type"] }))}
                                label="Type"
                                options={[
                                    ["all", "All types"],
                                    ["risk", "Risks"],
                                    ["issue", "Issues"],
                                    ["blocker", "Blockers"],
                                ]}
                            />
                            <Select
                                value={filters.status}
                                onChange={(v) => setFilters((f) => ({ ...f, status: v as Filters["status"] }))}
                                label="Status"
                                options={[
                                    ["open", "Open"],
                                    ["closed", "Closed"],
                                    ["all", "Any status"],
                                ]}
                            />
                            <Select
                                value={filters.rating}
                                onChange={(v) => setFilters((f) => ({ ...f, rating: v as Filters["rating"] }))}
                                label="Rating"
                                options={[
                                    ["all", "Any rating"],
                                    ["critical", "Critical"],
                                    ["high", "High"],
                                    ["medium", "Medium"],
                                    ["low", "Low"],
                                ]}
                            />
                            <Select
                                value={filters.owner}
                                onChange={(v) => setFilters((f) => ({ ...f, owner: v }))}
                                label="Owner"
                                options={[["all", "Any owner"], ...data.members.map((m) => [m.userId, m.name] as [string, string])]}
                            />
                            <button
                                type="button"
                                aria-pressed={filters.redOnly}
                                onClick={() => setFilters((f) => ({ ...f, redOnly: !f.redOnly }))}
                                className={cx(
                                    "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold ring-1 transition",
                                    filters.redOnly
                                        ? "ring-error-200 bg-error-primary text-error-primary"
                                        : "text-secondary ring-primary hover:bg-primary_hover",
                                )}
                            >
                                <RedDot /> Red blockers ({redCount})
                            </button>
                            <span className="flex-1" />
                            <div className="flex rounded-lg ring-1 ring-primary" role="group" aria-label="View">
                                {(["list", "grid"] as const).map((v) => (
                                    <button
                                        key={v}
                                        type="button"
                                        aria-pressed={view === v}
                                        onClick={() => setView(v)}
                                        className={cx(
                                            "inline-flex h-9 items-center gap-1.5 px-3 text-sm font-semibold transition first:rounded-l-lg last:rounded-r-lg",
                                            view === v ? "bg-secondary text-primary" : "text-tertiary hover:text-secondary",
                                        )}
                                    >
                                        {v === "list" ? <List className="size-4" /> : <Grid01 className="size-4" />} {v === "list" ? "List" : "Risk grid"}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {view === "grid" && (
                            <RiskGrid
                                items={data.items}
                                cell={filters.cell}
                                onCell={(cell) => setFilters((f) => ({ ...f, cell, type: cell ? "risk" : f.type }))}
                            />
                        )}

                        <div className="hw-rise overflow-x-auto rounded-xl border border-secondary" style={{ animationDelay: "120ms" }}>
                            <table className="w-full min-w-[900px] text-left text-sm">
                                <thead className="border-b border-secondary bg-secondary text-xs text-tertiary">
                                    <tr>
                                        <th className="py-3 pr-3 pl-5 font-medium">Item</th>
                                        <th className="px-3 py-3 font-medium">Rating</th>
                                        <th className="px-3 py-3 font-medium">Status</th>
                                        <th className="px-3 py-3 font-medium">Owner</th>
                                        <th className="px-3 py-3 font-medium">Waiting on</th>
                                        <th className="px-3 py-3 font-medium">Age</th>
                                        <th className="py-3 pr-5 pl-3 font-medium">Linked</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-secondary">
                                    {shown.map((i) => (
                                        <tr
                                            key={i.id}
                                            className={cx(
                                                "relative cursor-pointer transition hover:bg-primary_hover",
                                                selectedId === i.id && "bg-brand-primary/40",
                                            )}
                                            onClick={() => setSelectedId(i.id)}
                                        >
                                            <td className="py-3 pr-3 pl-5">
                                                <button type="button" className="flex items-center gap-2 text-left" onClick={() => setSelectedId(i.id)}>
                                                    {i.red && <RedDot />}
                                                    <span className="min-w-0">
                                                        <span className="block truncate font-medium text-primary">{i.title}</span>
                                                        <span className="text-xs text-tertiary">{RISK_TYPE_LABELS[i.type]}</span>
                                                    </span>
                                                </button>
                                            </td>
                                            <td className="px-3 py-3">
                                                <RatingPill rating={i.rating} />
                                            </td>
                                            <td className="px-3 py-3 text-secondary">{RISK_STATUS_LABELS[i.status]}</td>
                                            <td className="px-3 py-3 text-secondary">
                                                {i.ownerId ? (names.get(i.ownerId) ?? "Someone") : <span className="text-quaternary">No owner</span>}
                                            </td>
                                            <td className="px-3 py-3 text-secondary">
                                                {i.waitingOn ? WAITING_ON_LABELS[i.waitingOn] : <span className="text-quaternary">None</span>}
                                            </td>
                                            <td className="px-3 py-3 text-secondary tabular-nums">{isOpenStatus(i.status) ? `${i.daysOpen}d` : "Closed"}</td>
                                            <td className="py-3 pr-5 pl-3 text-tertiary">
                                                {i.linked.length ? i.linked.map((l) => l.title).join(", ") : "None"}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            {shown.length === 0 && <p className="px-5 py-10 text-center text-sm text-tertiary">No items match these filters.</p>}
                        </div>
                    </>
                )}
            </div>

            {selected && (
                <RiskPanel
                    key={selected.id}
                    projectId={projectId}
                    item={selected}
                    data={data}
                    canWork={canWork}
                    preview={preview}
                    onClose={() => setSelectedId(null)}
                    onDone={(text, next) => {
                        setNotice(text ? { tone: "success", text } : null);
                        if (next !== undefined) setSelectedId(next);
                        router.refresh();
                    }}
                />
            )}
            <NewItemSheet
                open={creating}
                projectId={projectId}
                data={data}
                preview={preview}
                onClose={() => setCreating(false)}
                onCreated={(id) => {
                    setCreating(false);
                    setNotice({ tone: "success", text: "Saved. The owner and the PM were told." });
                    setSelectedId(id);
                    router.refresh();
                }}
            />
        </>
    );
};

const Select = ({ value, onChange, label, options }: { value: string; onChange: (v: string) => void; label: string; options: [string, string][] }) => (
    <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 rounded-lg bg-primary px-3 text-sm text-secondary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
    >
        {options.map(([v, l]) => (
            <option key={v} value={v}>
                {l}
            </option>
        ))}
    </select>
);

/** The 3 by 3 likelihood and impact grid with each open risk placed on it (M10.06). */
const RiskGrid = ({ items, cell, onCell }: { items: RiskView[]; cell: Filters["cell"]; onCell: (c: Filters["cell"]) => void }) => {
    const open = items.filter((i) => i.type === "risk" && isOpenStatus(i.status) && i.likelihood && i.impact);
    const rows: Level[] = ["high", "medium", "low"];
    const cols: Level[] = ["low", "medium", "high"];
    return (
        <section className="hw-rise rounded-xl border border-secondary p-5" aria-label="Risk grid">
            <div className="flex items-stretch gap-3">
                <div className="flex w-6 items-center justify-center">
                    <span className="-rotate-90 text-xs font-medium whitespace-nowrap text-tertiary">Likelihood</span>
                </div>
                <div className="flex-1">
                    <div className="grid grid-cols-[64px_repeat(3,1fr)] gap-2">
                        {rows.map((l) => (
                            <div key={l} className="contents">
                                <span className="flex items-center text-xs text-tertiary">{LEVEL_LABEL[l]}</span>
                                {cols.map((i) => {
                                    const here = open.filter((r) => r.likelihood === l && r.impact === i);
                                    const rating = riskRating(l, i);
                                    const active = cell?.l === l && cell?.i === i;
                                    return (
                                        <button
                                            key={i}
                                            type="button"
                                            onClick={() => onCell(active ? null : { l, i })}
                                            aria-pressed={active}
                                            aria-label={`${LEVEL_LABEL[l]} likelihood, ${LEVEL_LABEL[i]} impact: ${here.length} risks`}
                                            className={cx(
                                                "flex h-16 flex-col items-center justify-center rounded-lg ring-1 transition ring-inset hover:opacity-90",
                                                RATING_TONE[rating],
                                                active && "ring-2 ring-brand",
                                            )}
                                        >
                                            <span className="font-display text-lg font-semibold">{here.length || ""}</span>
                                            <span className="text-[11px] capitalize opacity-80">{rating}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        ))}
                        <span />
                        {cols.map((i) => (
                            <span key={i} className="text-center text-xs text-tertiary">
                                {LEVEL_LABEL[i]}
                            </span>
                        ))}
                    </div>
                    <p className="mt-1 text-center text-xs font-medium text-tertiary">Impact</p>
                </div>
            </div>
            {cell && (
                <p className="mt-3 text-sm text-tertiary">
                    Showing {LEVEL_LABEL[cell.l].toLowerCase()} likelihood, {LEVEL_LABEL[cell.i].toLowerCase()} impact risks below.{" "}
                    <button type="button" onClick={() => onCell(null)} className="font-semibold text-brand-secondary hover:underline">
                        Show all
                    </button>
                </p>
            )}
        </section>
    );
};

type Draft = {
    type: RiskType;
    title: string;
    description: string;
    ownerId: string;
    likelihood: Level | "";
    impact: Level | "";
    severity: Severity | "";
    waitingOn: WaitingOn | "";
    waitingOnUserId: string;
    waitingOnText: string;
    targetDate: string;
    linkedItemIds: string[];
};
const emptyDraft = (type: RiskType = "risk"): Draft => ({
    type,
    title: "",
    description: "",
    ownerId: "",
    likelihood: "",
    impact: "",
    severity: type === "risk" ? "" : "medium",
    waitingOn: "",
    waitingOnUserId: "",
    waitingOnText: "",
    targetDate: "",
    linkedItemIds: [],
});
const toInput = (d: Draft) => ({
    type: d.type,
    title: d.title,
    description: d.description || null,
    ownerId: d.ownerId || null,
    likelihood: d.likelihood || null,
    impact: d.impact || null,
    severity: d.severity || null,
    waitingOn: d.waitingOn || null,
    waitingOnUserId: d.waitingOnUserId || null,
    waitingOnText: d.waitingOnText || null,
    targetDate: d.targetDate || null,
    linkedItemIds: d.linkedItemIds,
});

/** The fields shared by New item and the item panel. */
const RiskFields = ({
    d,
    set,
    data,
    disabled,
    showType,
}: {
    d: Draft;
    set: (p: Partial<Draft>) => void;
    data: RegisterView;
    disabled?: boolean;
    showType: boolean;
}) => {
    const [taskQuery, setTaskQuery] = useState("");
    const tasks = data.tasks.filter((t) => !taskQuery || t.title.toLowerCase().includes(taskQuery.toLowerCase())).slice(0, 8);
    return (
        <div className="flex flex-col gap-4">
            {showType && (
                <div className="flex gap-2" role="group" aria-label="Type">
                    {(["risk", "issue", "blocker"] as const).map((t) => (
                        <button
                            key={t}
                            type="button"
                            aria-pressed={d.type === t}
                            onClick={() => set({ type: t, severity: t === "risk" ? "" : d.severity || "medium" })}
                            className={cx(
                                "flex-1 rounded-lg px-3 py-2 text-sm ring-1 transition",
                                d.type === t
                                    ? "bg-brand-primary font-semibold text-brand-secondary ring-brand-200"
                                    : "text-secondary ring-secondary hover:bg-primary_hover",
                            )}
                        >
                            <span className="block">{RISK_TYPE_LABELS[t]}</span>
                            <span className="block text-xs font-normal text-tertiary">
                                {t === "risk" ? "Might happen" : t === "issue" ? "Happening now" : "Stopping a task"}
                            </span>
                        </button>
                    ))}
                </div>
            )}
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Title</span>
                <input
                    className={field}
                    value={d.title}
                    maxLength={200}
                    disabled={disabled}
                    onChange={(e) => set({ title: e.target.value })}
                    placeholder={d.type === "risk" ? "For example: the payment vendor may not finish their API in time" : "For example: staging server is down"}
                />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Details (optional)</span>
                <textarea
                    className={cx(field, "h-auto py-2")}
                    rows={3}
                    value={d.description}
                    maxLength={4000}
                    disabled={disabled}
                    onChange={(e) => set({ description: e.target.value })}
                />
            </label>
            {d.type === "risk" ? (
                <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Likelihood</span>
                        <select className={field} value={d.likelihood} disabled={disabled} onChange={(e) => set({ likelihood: e.target.value as Level })}>
                            <option value="">Choose</option>
                            {LEVELS.map((l) => (
                                <option key={l} value={l}>
                                    {LEVEL_LABEL[l]}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Impact</span>
                        <select className={field} value={d.impact} disabled={disabled} onChange={(e) => set({ impact: e.target.value as Level })}>
                            <option value="">Choose</option>
                            {LEVELS.map((l) => (
                                <option key={l} value={l}>
                                    {LEVEL_LABEL[l]}
                                </option>
                            ))}
                        </select>
                    </label>
                    {d.likelihood && d.impact && (
                        <p className="col-span-2 flex items-center gap-2 text-sm text-tertiary">
                            Rating <RatingPill rating={riskRating(d.likelihood, d.impact)} />
                        </p>
                    )}
                </div>
            ) : (
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Severity</span>
                    <select className={field} value={d.severity} disabled={disabled} onChange={(e) => set({ severity: e.target.value as Severity })}>
                        {SEVERITIES.map((s) => (
                            <option key={s} value={s}>
                                {SEVERITY_LABELS[s]}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Owner</span>
                    <select className={field} value={d.ownerId} disabled={disabled} onChange={(e) => set({ ownerId: e.target.value })}>
                        <option value="">No owner yet</option>
                        {data.members.map((m) => (
                            <option key={m.userId} value={m.userId}>
                                {m.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Target date (optional)</span>
                    <input type="date" className={field} value={d.targetDate} disabled={disabled} onChange={(e) => set({ targetDate: e.target.value })} />
                </label>
            </div>
            {d.type !== "risk" && (
                <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Waiting on</span>
                        <select className={field} value={d.waitingOn} disabled={disabled} onChange={(e) => set({ waitingOn: e.target.value as WaitingOn })}>
                            <option value="">Nothing in particular</option>
                            {WAITING_ON.map((w) => (
                                <option key={w} value={w}>
                                    {WAITING_ON_LABELS[w]}
                                </option>
                            ))}
                        </select>
                    </label>
                    {d.waitingOn === "teammate" ? (
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Who</span>
                            <select className={field} value={d.waitingOnUserId} disabled={disabled} onChange={(e) => set({ waitingOnUserId: e.target.value })}>
                                <option value="">Choose</option>
                                {data.members.map((m) => (
                                    <option key={m.userId} value={m.userId}>
                                        {m.name}
                                    </option>
                                ))}
                            </select>
                        </label>
                    ) : d.waitingOn ? (
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Who or what</span>
                            <input
                                className={field}
                                value={d.waitingOnText}
                                maxLength={200}
                                disabled={disabled}
                                onChange={(e) => set({ waitingOnText: e.target.value })}
                            />
                        </label>
                    ) : null}
                </div>
            )}
            <div className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Linked tasks and milestones</span>
                {d.linkedItemIds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                        {d.linkedItemIds.map((id) => (
                            <span
                                key={id}
                                className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5 text-xs text-secondary ring-1 ring-secondary"
                            >
                                {data.tasks.find((t) => t.id === id)?.title ?? "A removed task"}
                                {!disabled && (
                                    <button type="button" aria-label="Unlink" onClick={() => set({ linkedItemIds: d.linkedItemIds.filter((x) => x !== id) })}>
                                        <XClose className="size-3" />
                                    </button>
                                )}
                            </span>
                        ))}
                    </div>
                )}
                {!disabled && (
                    <>
                        <input
                            className={field}
                            value={taskQuery}
                            onChange={(e) => setTaskQuery(e.target.value)}
                            placeholder={data.tasks.length ? "Find a task to link" : "The plan has no tasks yet"}
                            aria-label="Find a task to link"
                        />
                        {taskQuery && (
                            <div className="flex flex-col rounded-lg ring-1 ring-secondary">
                                {tasks.length === 0 && <p className="px-3 py-2 text-sm text-tertiary">No task matches.</p>}
                                {tasks.map((t) => (
                                    <button
                                        key={t.id}
                                        type="button"
                                        className="px-3 py-2 text-left text-sm text-secondary hover:bg-primary_hover"
                                        onClick={() => {
                                            set({ linkedItemIds: [...new Set([...d.linkedItemIds, t.id])] });
                                            setTaskQuery("");
                                        }}
                                    >
                                        {t.title}
                                    </button>
                                ))}
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

const NewItemSheet = ({
    open,
    projectId,
    data,
    preview,
    onClose,
    onCreated,
}: {
    open: boolean;
    projectId: string;
    data: RegisterView;
    preview: boolean;
    onClose: () => void;
    onCreated: (id: string) => void;
}) => {
    const [d, setD] = useState<Draft>(emptyDraft());
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    useEffect(() => {
        if (open) {
            setD(emptyDraft());
            setError(null);
        }
    }, [open]);
    const save = () =>
        start(async () => {
            if (preview) return setError("This is a preview. Nothing is saved.");
            const r = await raiseRiskAction(projectId, toInput(d)).catch(() => unreachable);
            if (r.ok && r.id) onCreated(r.id);
            else setError(r.ok ? null : r.message);
        });
    return (
        <Sheet
            open={open}
            onClose={onClose}
            title="New item"
            description="The owner and the PM are told when you save."
            width="max-w-xl"
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={pending} onClick={save}>
                        Save
                    </Button>
                </>
            }
        >
            {error && <FormAlert>{error}</FormAlert>}
            <RiskFields d={d} set={(p) => setD((x) => ({ ...x, ...p }))} data={data} showType />
        </Sheet>
    );
};

/** One item: its fields, its outcome, and for a blocker what it is holding up (M10.01 to M10.04). */
const RiskPanel = ({
    projectId,
    item,
    data,
    canWork,
    preview,
    onClose,
    onDone,
}: {
    projectId: string;
    item: RiskView;
    data: RegisterView;
    canWork: boolean;
    preview: boolean;
    onClose: () => void;
    onDone: (text: string | null, next?: string | null) => void;
}) => {
    const [d, setD] = useState<Draft>({
        type: item.type,
        title: item.title,
        description: item.description ?? "",
        ownerId: item.ownerId ?? "",
        likelihood: item.likelihood ?? "",
        impact: item.impact ?? "",
        severity: item.severity ?? "",
        waitingOn: item.waitingOn ?? "",
        waitingOnUserId: item.waitingOnUserId ?? "",
        waitingOnText: item.waitingOnText ?? "",
        targetDate: item.targetDate ?? "",
        linkedItemIds: item.linkedItemIds,
    });
    const [dirty, setDirty] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [outcomeFor, setOutcomeFor] = useState<RiskStatus | null>(null);
    const [outcome, setOutcome] = useState("");
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [escalating, setEscalating] = useState(false);
    const [clientAction, setClientAction] = useState<{ title: string; ownerId: string; kind: "task" | "upload" | "information"; dueDate: string } | null>(null);
    const [pending, start] = useTransition();
    const names = new Map(data.members.map((m) => [m.userId, m.name]));
    const editable = canWork && item.status !== "closed";

    const run = (fn: () => Promise<{ ok: boolean; message?: string; id?: string }>, text: string, next?: string | null) =>
        start(async () => {
            setError(null);
            if (preview) return setError("This is a preview. Nothing is saved.");
            const r = await fn().catch(() => unreachable);
            if (!r.ok) return setError(r.message ?? "Try again.");
            setDirty(false);
            setOutcomeFor(null);
            onDone(text, next === undefined ? undefined : (next ?? r.id ?? null));
        });
    const { type: _t, ...patch } = toInput(d);
    const status = (s: RiskStatus) =>
        run(() => setRiskStatusAction(projectId, item.id, s, s === "resolved" || s === "accepted" ? outcome : null), `Marked ${RISK_STATUS_LABELS[s]}.`);

    return (
        <aside
            className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[460px] flex-col border-l border-secondary bg-primary shadow-xl"
            aria-label={item.title}
        >
            <header className="flex items-start gap-3 border-b border-secondary px-5 py-4">
                <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-xs font-medium text-tertiary">
                        {item.red && <RedDot />}
                        {RISK_TYPE_LABELS[item.type]} · {RISK_STATUS_LABELS[item.status]} · <RatingPill rating={item.rating} />
                    </p>
                    <h2 className="mt-1 font-display text-lg font-semibold text-primary">{item.title}</h2>
                    <p className="text-xs text-tertiary">
                        Opened {fmtDay(item.openedAt)}
                        {isOpenStatus(item.status)
                            ? `, ${item.daysOpen} working day${item.daysOpen === 1 ? "" : "s"} ago`
                            : item.closedAt
                              ? `, closed ${fmtDay(item.closedAt)}`
                              : ""}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="rounded-lg p-2 text-fg-quaternary hover:bg-primary_hover hover:text-fg-secondary"
                >
                    <XClose className="size-5" />
                </button>
            </header>
            <div className="flex-1 overflow-y-auto px-5 py-4">
                {error && (
                    <div className="mb-3">
                        <FormAlert>{error}</FormAlert>
                    </div>
                )}

                {item.type === "blocker" && item.delay && (
                    <section className="mb-5 rounded-xl bg-secondary p-4 ring-1 ring-secondary ring-inset" aria-label="What it is holding up">
                        <p className="text-sm font-semibold text-primary">
                            {item.delay.daysBlocked} working day{item.delay.daysBlocked === 1 ? "" : "s"} of delay so far
                        </p>
                        <p className="text-sm text-tertiary">
                            {item.delay.onCriticalPath
                                ? `On the critical path: the forecast end moves ${item.delay.endDateEffect} working day${item.delay.endDateEffect === 1 ? "" : "s"}.`
                                : "Not on the critical path: the end date doesn't move yet."}
                        </p>
                        {item.delay.affected.length > 0 && (
                            <ul className="mt-2 flex flex-col gap-1 text-sm">
                                {item.delay.affected.map((a) => (
                                    <li key={a.id}>
                                        <a href={`/projects/${projectId}/plan?item=${a.id}`} className="text-secondary hover:underline">
                                            {a.title}
                                        </a>
                                        <span className="text-tertiary">
                                            {a.direct ? "  (blocked)" : "  (waits on it)"}
                                            {a.ownerId ? `, ${names.get(a.ownerId) ?? "owner"}` : ""}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {canBecomeClientAction(item) && editable && (
                            <div className="mt-3">
                                {!data.clients?.length ? (
                                    <p className="text-xs text-quaternary">Invite a client user to this project to give them a client action.</p>
                                ) : clientAction ? (
                                    <div className="flex flex-col gap-2 rounded-lg bg-secondary p-3">
                                        <input
                                            aria-label="What the client needs to do"
                                            className="h-9 rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                                            value={clientAction.title}
                                            maxLength={300}
                                            onChange={(e) => setClientAction({ ...clientAction, title: e.target.value })}
                                        />
                                        <div className="flex flex-wrap gap-2">
                                            <select
                                                aria-label="Client user"
                                                className="h-9 flex-1 rounded-lg bg-primary px-2 text-sm text-secondary ring-1 ring-primary ring-inset"
                                                value={clientAction.ownerId}
                                                onChange={(e) => setClientAction({ ...clientAction, ownerId: e.target.value })}
                                            >
                                                {data.clients.map((c) => (
                                                    <option key={c.userId} value={c.userId}>
                                                        {c.name}
                                                    </option>
                                                ))}
                                            </select>
                                            <select
                                                aria-label="What they do"
                                                className="h-9 rounded-lg bg-primary px-2 text-sm text-secondary ring-1 ring-primary ring-inset"
                                                value={clientAction.kind}
                                                onChange={(e) =>
                                                    setClientAction({ ...clientAction, kind: e.target.value as "task" | "upload" | "information" })
                                                }
                                            >
                                                <option value="task">Do something</option>
                                                <option value="upload">Upload a file</option>
                                            </select>
                                            <input
                                                type="date"
                                                aria-label="Due date"
                                                className="h-9 rounded-lg bg-primary px-2 text-sm text-secondary ring-1 ring-primary ring-inset"
                                                value={clientAction.dueDate}
                                                onChange={(e) => setClientAction({ ...clientAction, dueDate: e.target.value })}
                                            />
                                        </div>
                                        <div className="flex justify-end gap-2">
                                            <Button size="sm" color="secondary" onClick={() => setClientAction(null)}>
                                                Cancel
                                            </Button>
                                            <Button
                                                size="sm"
                                                isLoading={pending}
                                                onClick={() =>
                                                    run(
                                                        () =>
                                                            addClientActionAction(
                                                                projectId,
                                                                {
                                                                    title: clientAction.title,
                                                                    ownerId: clientAction.ownerId,
                                                                    kind: clientAction.kind,
                                                                    details: item.description || null,
                                                                    dueDate: clientAction.dueDate || null,
                                                                },
                                                                item.id,
                                                            ),
                                                        "Sent to the client's portal. The blocker resolves when you confirm what they share.",
                                                        item.id,
                                                    )
                                                }
                                            >
                                                Send to the client
                                            </Button>
                                        </div>
                                    </div>
                                ) : (
                                    <Button
                                        size="sm"
                                        color="secondary"
                                        onClick={() =>
                                            setClientAction({
                                                title: item.title,
                                                ownerId: data.clients![0].userId,
                                                kind: "task",
                                                dueDate: item.targetDate ?? "",
                                            })
                                        }
                                    >
                                        Create client action
                                    </Button>
                                )}
                            </div>
                        )}
                    </section>
                )}

                {data.canManage && item.type === "blocker" && isOpenStatus(item.status) && item.waitingOn !== "client" && (
                    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-secondary px-3 py-2">
                        <p className="min-w-0 flex-1 text-sm text-tertiary">Stuck inside the team? Ask Internal Leadership for help.</p>
                        <Button size="sm" color="secondary" onClick={() => setEscalating(true)}>
                            Escalate to leadership
                        </Button>
                    </div>
                )}
                {escalating && (
                    <EscalateDialog
                        target={{ riskId: item.id }}
                        onClose={() => setEscalating(false)}
                        onDone={(text) => (setEscalating(false), onDone(text, item.id))}
                        preview={
                            preview
                                ? {
                                      kind: "internal",
                                      title: item.title,
                                      ownerName: "Priya Nair",
                                      daysOverdue: item.daysOpen,
                                      round: 1,
                                      choices: [{ userId: "l1", name: "Meera Iyer" }],
                                      preselected: ["l1"],
                                      blocks: null,
                                      message: `Hi Meera,\n\n"${item.title}" on Flick Connect has been blocked for ${item.daysOpen} working days. Could you help unblock it?\n\nThank you,\nAsha Rao`,
                                  }
                                : null
                        }
                    />
                )}

                {item.outcome && !isOpenStatus(item.status) && (
                    <p className="mb-4 rounded-lg bg-success-primary px-3 py-2 text-sm text-success-primary">
                        <span className="font-semibold">Outcome:</span> {item.outcome}
                    </p>
                )}

                <RiskFields
                    d={d}
                    set={(p) => {
                        setD((x) => ({ ...x, ...p }));
                        setDirty(true);
                    }}
                    data={data}
                    disabled={!editable}
                    showType={false}
                />
                {editable && dirty && (
                    <div className="mt-4 flex gap-2">
                        <Button size="sm" isLoading={pending} onClick={() => run(() => updateRiskAction(projectId, item.id, patch), "Saved.")}>
                            Save changes
                        </Button>
                        <Button size="sm" color="secondary" onClick={() => onDone(null)}>
                            Discard
                        </Button>
                    </div>
                )}

                {outcomeFor && (
                    <div className="mt-5 flex flex-col gap-2 rounded-xl p-4 ring-1 ring-secondary">
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">{outcomeFor === "resolved" ? "How was it resolved?" : "Why is it accepted?"}</span>
                            <textarea
                                className={cx(field, "h-auto py-2")}
                                rows={2}
                                autoFocus
                                maxLength={1000}
                                value={outcome}
                                onChange={(e) => setOutcome(e.target.value)}
                                placeholder={outcomeFor === "resolved" ? "For example: vendor delivered on 12 Jan" : "For example: we launch without dark mode"}
                            />
                        </label>
                        <div className="flex gap-2">
                            <Button size="sm" isLoading={pending} onClick={() => status(outcomeFor)}>
                                {outcomeFor === "resolved" ? "Resolve" : "Accept"}
                            </Button>
                            <Button size="sm" color="secondary" onClick={() => setOutcomeFor(null)}>
                                Cancel
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            {canWork && (
                <footer className="flex flex-wrap items-center gap-2 border-t border-secondary px-5 py-3">
                    {isOpenStatus(item.status) ? (
                        <>
                            {item.status === "open" && (
                                <Button size="sm" color="secondary" isDisabled={pending} onClick={() => status("mitigating")}>
                                    Mitigating
                                </Button>
                            )}
                            <Button size="sm" color="secondary" isDisabled={pending} onClick={() => setOutcomeFor("resolved")}>
                                Resolve
                            </Button>
                            {data.canManage && (
                                <Button size="sm" color="secondary" isDisabled={pending} onClick={() => setOutcomeFor("accepted")}>
                                    Accept
                                </Button>
                            )}
                            {item.type === "risk" && (
                                <Button
                                    size="sm"
                                    color="tertiary"
                                    isDisabled={pending}
                                    iconLeading={AlertTriangle}
                                    onClick={() =>
                                        run(
                                            () => riskToIssueAction(projectId, item.id, "high"),
                                            "It is now an issue. The risk is kept, closed, with its history.",
                                            null,
                                        )
                                    }
                                >
                                    It happened
                                </Button>
                            )}
                        </>
                    ) : item.status === "suggested" ? (
                        <Button size="sm" isDisabled={pending} onClick={() => status("open")}>
                            Keep
                        </Button>
                    ) : (
                        <Button size="sm" color="secondary" isDisabled={pending} onClick={() => status("open")}>
                            Reopen
                        </Button>
                    )}
                    <span className="flex-1" />
                    {data.canManage && item.status !== "closed" && (
                        <Button size="sm" color="tertiary" isDisabled={pending} onClick={() => status("closed")}>
                            Close
                        </Button>
                    )}
                    {data.canManage &&
                        (confirmDelete ? (
                            <Button
                                size="sm"
                                color="primary-destructive"
                                isLoading={pending}
                                onClick={() => run(() => deleteRiskAction(projectId, item.id), "Deleted.", null)}
                            >
                                Delete for good
                            </Button>
                        ) : (
                            <button
                                type="button"
                                aria-label="Delete"
                                onClick={() => setConfirmDelete(true)}
                                className="rounded-lg p-2 text-fg-quaternary hover:bg-primary_hover hover:text-fg-error-primary"
                            >
                                <Trash01 className="size-4" />
                            </button>
                        ))}
                </footer>
            )}
        </aside>
    );
};
