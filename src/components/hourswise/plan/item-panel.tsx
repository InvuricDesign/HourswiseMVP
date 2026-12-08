"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { AlertTriangle, CheckSquare, Link01, Plus, Stars02, Trash01, UserPlus01, XClose } from "@untitledui/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { staleTaskAction } from "@/app/(app)/check-in-actions";
import { Button } from "@/components/base/buttons/button";
import { ProgressControl } from "@/components/hourswise/plan/progress-control";
import { EvidencePill } from "@/components/hourswise/quality/quality-kit";
import { workingDaysBetween } from "@/lib/plan-dates";
import type { ChecklistEntry, PlanItem } from "@/server/domain/plan";
import { cx } from "@/utils/cx";

export type PanelItem = PlanItem;
export type PanelOwner = { userId: string; name: string; email: string; role: "pm" | "member" };
export type PanelRequirement = { id: string; code: string; statement: string };

type Patch = Partial<
    Pick<
        PlanItem,
        "title" | "description" | "ownerId" | "startDate" | "endDate" | "status" | "priority" | "effortHours" | "clientVisible" | "checklist" | "requirementIds"
    >
>;

type Props = {
    projectId: string;
    item: PanelItem;
    allItems: PanelItem[];
    dependencies: { predecessorId: string; successorId: string; lagDays: number }[];
    owners: PanelOwner[];
    requirements: PanelRequirement[];
    workingDays: number[];
    holidays: string[];
    projectStart: string | null;
    projectEnd: string | null;
    isCritical: boolean;
    flagged: boolean;
    slack: number | undefined;
    readOnly: boolean;
    /** Owner, PM or Admin (Ankit, 8 Dec 2026): plan editors don't change someone else's progress. */
    canUpdateProgress?: boolean;
    /** Stale-Task Flag (Spec C M08.06): "No update for 4 working days", or null. */
    stale?: string | null;
    /** Spec D M16.02: Waiting for evidence, or its review state. */
    evidence?: import("@/server/domain/quality").EvidenceState | null;
    /** PMs and Admins nudge the owner or mark the task still on track. */
    canNudge?: boolean;
    /** One-Click Reassignment (Spec C M09.03): opens the list with each member's load. */
    onReassign?: () => void;
    fieldErrors: Record<string, string>;
    onClose: () => void;
    onSave: (patch: Patch) => void;
    onDelete: () => void;
    onAddDependency: (predecessorId: string, lagDays: number) => void;
    onSetLag: (predecessorId: string, lagDays: number) => void;
    onRemoveDependency: (predecessorId: string) => void;
    onShift: () => void;
};

const TYPE_LABEL = { phase: "Phase", task: "Task", milestone: "Milestone", deliverable: "Deliverable" } as const;
const field =
    "h-9 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand disabled:bg-disabled_subtle disabled:text-disabled";
const Label = ({ htmlFor, children }: { htmlFor?: string; children: React.ReactNode }) => (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-secondary">
        {children}
    </label>
);

/** Side panel with every field of one plan item (M07.01, M07.06). Changes save as you go; there is no Save button. */
export const ItemPanel = (p: Props) => {
    const { item, allItems, readOnly } = p;
    const [title, setTitle] = useState(item.title);
    const [startDate, setStart] = useState(item.startDate ?? "");
    const [endDate, setEnd] = useState(item.endDate ?? "");
    const [description, setDescription] = useState(item.description ?? "");
    const [effort, setEffort] = useState(item.effortHours?.toString() ?? "");
    const [checklist, setChecklist] = useState<ChecklistEntry[]>(item.checklist);
    const [newCheck, setNewCheck] = useState("");
    const [ownerQuery, setOwnerQuery] = useState("");
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [linkTo, setLinkTo] = useState("");
    const [lag, setLag] = useState("0");

    // Fresh values when another item is selected or the server returns new data.
    useEffect(() => {
        setTitle(item.title);
        setStart(item.startDate ?? "");
        setEnd(item.endDate ?? "");
        setDescription(item.description ?? "");
        setEffort(item.effortHours?.toString() ?? "");
        setChecklist(item.checklist);
        setConfirmDelete(false);
        setOwnerQuery("");
    }, [item]);

    const isPhase = item.type === "phase";
    const isMilestone = item.type === "milestone";
    const byId = useMemo(() => new Map(allItems.map((i) => [i.id, i])), [allItems]);
    const preds = p.dependencies
        .filter((d) => d.successorId === item.id)
        .map((d) => ({ ...d, item: byId.get(d.predecessorId) }))
        .filter((d) => d.item);
    const succs = p.dependencies
        .filter((d) => d.predecessorId === item.id)
        .map((d) => byId.get(d.successorId))
        .filter(Boolean) as PanelItem[];
    const linked = new Set([item.id, ...preds.map((d) => d.predecessorId)]);
    const linkable = allItems.filter((i) => i.type !== "phase" && i.review === null && !linked.has(i.id));
    const children = isPhase ? allItems.filter((i) => i.parentId === item.id).length : 0;
    const owner = p.owners.find((o) => o.userId === item.ownerId) ?? null;
    const matches = ownerQuery.trim() ? p.owners.filter((o) => `${o.name} ${o.email}`.toLowerCase().includes(ownerQuery.trim().toLowerCase())) : [];
    const duration = startDate && endDate && endDate >= startDate ? workingDaysBetween(startDate, endDate, p.workingDays, p.holidays) : null;
    const outside = (p.projectStart && startDate && startDate < p.projectStart) || (p.projectEnd && endDate && endDate > p.projectEnd);

    const saveDates = (start: string, end: string) => {
        const e = isMilestone ? start : end;
        if (start === (item.startDate ?? "") && e === (item.endDate ?? "")) return;
        if (!start || !e) return;
        p.onSave({ startDate: start, endDate: e });
    };
    const saveChecklist = (next: ChecklistEntry[]) => {
        setChecklist(next);
        p.onSave({ checklist: next });
    };

    return (
        <aside className="flex h-full w-full flex-col border-l border-secondary bg-primary lg:w-[400px]" aria-label="Item details">
            <div className="flex items-center justify-between gap-2 border-b border-secondary px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary ring-1 ring-secondary">
                        {TYPE_LABEL[item.type]}
                    </span>
                    {p.isCritical && <span className="rounded-full bg-error-primary px-2.5 py-0.5 text-xs font-medium text-error-primary">Critical path</span>}
                    {item.review === "pending" && (
                        <span className="rounded-full bg-brand-primary px-2.5 py-0.5 text-xs font-medium text-brand-secondary">AI suggestion to review</span>
                    )}
                    {item.basis === "document" && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-brand-secondary">
                            <Stars02 className="size-3.5" /> From your documents
                        </span>
                    )}
                    {item.basis === "suggested" && (
                        <span className="rounded-full px-2 py-0.5 text-xs font-medium text-tertiary ring-1 ring-secondary ring-inset">Suggested</span>
                    )}
                </div>
                <button
                    type="button"
                    onClick={p.onClose}
                    aria-label="Close details"
                    className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-tertiary"
                >
                    <XClose className="size-5" />
                </button>
            </div>

            <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
                {p.flagged && (
                    <div className="ring-warning-200 flex items-start gap-3 rounded-lg bg-warning-primary p-3 text-sm text-warning-primary ring-1 ring-inset">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                        <div className="flex-1">
                            This starts before the work it waits on is finished.
                            {!readOnly && (
                                <button type="button" onClick={p.onShift} className="ml-1 font-semibold underline underline-offset-2">
                                    Shift dependents
                                </button>
                            )}
                        </div>
                    </div>
                )}

                <div>
                    <Label htmlFor="item-title">Title</Label>
                    <input
                        id="item-title"
                        className={field}
                        value={title}
                        disabled={readOnly}
                        onChange={(e) => setTitle(e.target.value)}
                        onBlur={() => title.trim() && title.trim() !== item.title && p.onSave({ title: title.trim() })}
                    />
                    {!title.trim() && <p className="mt-1 text-sm text-error-primary">Give it a name.</p>}
                </div>

                {!isPhase && (
                    <div>
                        <Label htmlFor="item-phase">Phase</Label>
                        <p id="item-phase" className="text-sm text-tertiary">
                            {byId.get(item.parentId ?? "")?.title ?? "None"} <span className="text-quaternary">· drag the row to move it</span>
                        </p>
                    </div>
                )}

                {isPhase ? (
                    <p className="rounded-lg bg-secondary px-3 py-2.5 text-sm text-tertiary">
                        {children
                            ? `Its dates stretch to fit its ${children} item${children > 1 ? "s" : ""}.`
                            : "Add tasks, milestones or deliverables to give this phase dates."}
                    </p>
                ) : (
                    <div className={cx("grid gap-3", isMilestone ? "grid-cols-1" : "grid-cols-2")}>
                        <div>
                            <Label htmlFor="item-start">{isMilestone ? "Date" : "Start"}</Label>
                            <input
                                id="item-start"
                                type="date"
                                className={field}
                                value={startDate}
                                disabled={readOnly}
                                onChange={(e) => (setStart(e.target.value), saveDates(e.target.value, endDate))}
                            />
                        </div>
                        {!isMilestone && (
                            <div>
                                <Label htmlFor="item-end">End</Label>
                                <input
                                    id="item-end"
                                    type="date"
                                    className={cx(field, p.fieldErrors.endDate && "ring-error")}
                                    value={endDate}
                                    disabled={readOnly}
                                    onChange={(e) => (setEnd(e.target.value), saveDates(startDate, e.target.value))}
                                    aria-describedby="item-end-hint"
                                />
                            </div>
                        )}
                        <p id="item-end-hint" className={cx("col-span-full text-sm", p.fieldErrors.endDate ? "text-error-primary" : "text-tertiary")}>
                            {p.fieldErrors.endDate ?? (duration !== null && !isMilestone ? `${duration} working day${duration === 1 ? "" : "s"}` : "")}
                            {outside && !p.fieldErrors.endDate && <span className="ml-1 text-warning-primary">Outside the project dates.</span>}
                        </p>
                    </div>
                )}

                {!isPhase && (
                    <div>
                        <Label htmlFor="item-owner">Owner</Label>
                        {owner ? (
                            <div className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 ring-1 ring-secondary ring-inset">
                                <span className="truncate text-sm text-primary">{owner.name}</span>
                                {!readOnly && (
                                    <span className="flex shrink-0 items-center gap-3">
                                        {p.onReassign && (
                                            <button
                                                type="button"
                                                onClick={p.onReassign}
                                                className="text-sm font-semibold text-brand-secondary hover:text-brand-secondary_hover"
                                            >
                                                Reassign
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            aria-label={`Remove ${owner.name} as owner`}
                                            onClick={() => p.onSave({ ownerId: null })}
                                            className="text-sm font-semibold text-tertiary hover:text-secondary"
                                        >
                                            Remove
                                        </button>
                                    </span>
                                )}
                            </div>
                        ) : (
                            <>
                                {item.ownerRole && <p className="mb-1.5 text-sm text-warning-primary">Unassigned. AI suggested a {item.ownerRole}.</p>}
                                <input
                                    id="item-owner"
                                    className={field}
                                    value={ownerQuery}
                                    disabled={readOnly}
                                    onChange={(e) => setOwnerQuery(e.target.value)}
                                    placeholder="Type a name from the project team"
                                    autoComplete="off"
                                />
                                {ownerQuery.trim() && (
                                    <ul className="mt-1 overflow-hidden rounded-lg ring-1 ring-secondary">
                                        {matches.map((o) => (
                                            <li key={o.userId}>
                                                <button
                                                    type="button"
                                                    onClick={() => (p.onSave({ ownerId: o.userId }), setOwnerQuery(""))}
                                                    className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-primary_hover"
                                                >
                                                    <span className="text-primary">{o.name}</span>
                                                    <span className="text-xs text-quaternary">{o.role === "pm" ? "PM" : "Team member"}</span>
                                                </button>
                                            </li>
                                        ))}
                                        {matches.length === 0 && (
                                            <li className="px-3 py-2 text-sm text-tertiary">
                                                {ownerQuery.trim()} isn't on this project.{" "}
                                                <Link
                                                    href={`/projects/${p.projectId}/team?invite=${encodeURIComponent(ownerQuery.trim())}`}
                                                    className="inline-flex items-center gap-1 font-semibold text-brand-secondary hover:underline"
                                                >
                                                    <UserPlus01 className="size-3.5" /> Invite to project
                                                </Link>
                                            </li>
                                        )}
                                    </ul>
                                )}
                                {!ownerQuery && p.owners.length > 0 && !readOnly && (
                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                        {p.owners.slice(0, 6).map((o) => (
                                            <button
                                                key={o.userId}
                                                type="button"
                                                onClick={() => p.onSave({ ownerId: o.userId })}
                                                className="rounded-full px-2.5 py-1 text-xs font-medium text-secondary ring-1 ring-secondary ring-inset hover:bg-primary_hover"
                                            >
                                                {o.name}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                )}

                {!isPhase && (
                    <div className={cx("grid gap-3", item.type === "task" ? "grid-cols-2" : "grid-cols-1")}>
                        <div className={cx(item.type === "task" && "col-span-2")}>
                            <Label>Progress</Label>
                            <ProgressControl
                                item={{ id: item.id, title: item.title, status: item.status, percentComplete: item.percentComplete }}
                                source="task"
                                canUpdate={!!p.canUpdateProgress}
                                members={p.owners.map((o) => ({ userId: o.userId, name: o.name }))}
                            />
                            {!p.canUpdateProgress && !readOnly && <p className="mt-1 text-xs text-quaternary">Only the owner or the PM updates progress.</p>}
                            {p.evidence && p.evidence !== "not_needed" && (
                                <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-tertiary">
                                    <EvidencePill state={p.evidence} />
                                    <a href={`/projects/${p.projectId}/quality?tab=tests`} className="font-semibold text-brand-secondary hover:underline">
                                        {p.evidence === "waiting" ? "Add evidence" : "See evidence"}
                                    </a>
                                </p>
                            )}
                            {p.stale && <StaleFlag itemId={item.id} label={p.stale} canAct={!!p.canNudge} hasOwner={!!item.ownerId} />}
                        </div>
                        {item.type === "task" && (
                            <div>
                                <Label htmlFor="item-priority">Priority</Label>
                                <select
                                    id="item-priority"
                                    className={field}
                                    value={item.priority}
                                    disabled={readOnly}
                                    onChange={(e) => p.onSave({ priority: e.target.value as PlanItem["priority"] })}
                                >
                                    <option value="high">High</option>
                                    <option value="normal">Normal</option>
                                    <option value="low">Low</option>
                                </select>
                            </div>
                        )}
                    </div>
                )}

                {item.type === "task" && (
                    <div>
                        <Label htmlFor="item-effort">Effort in hours (optional)</Label>
                        <input
                            id="item-effort"
                            type="number"
                            min={0}
                            step={0.5}
                            className={field}
                            value={effort}
                            disabled={readOnly}
                            onChange={(e) => setEffort(e.target.value)}
                            onBlur={() => {
                                const n = effort.trim() === "" ? null : Number(effort);
                                if (n !== null && (Number.isNaN(n) || n < 0)) return;
                                if (n !== item.effortHours) p.onSave({ effortHours: n });
                            }}
                        />
                        <p className="mt-1 text-xs text-quaternary">Used later to plan who has time (Resources).</p>
                    </div>
                )}

                {(item.type === "task" || item.type === "deliverable") && (
                    <div>
                        <Label>Requirements</Label>
                        {p.requirements.length === 0 ? (
                            <p className="text-sm text-tertiary">
                                No requirements yet.{" "}
                                <Link
                                    href={`/projects/${p.projectId}/documents?tab=requirements`}
                                    className="font-semibold text-brand-secondary hover:underline"
                                >
                                    Add them in Documents
                                </Link>
                            </p>
                        ) : (
                            <div className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-lg p-2 ring-1 ring-secondary ring-inset">
                                {p.requirements.map((r) => {
                                    const on = item.requirementIds.includes(r.id);
                                    return (
                                        <label key={r.id} className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 text-sm hover:bg-primary_hover">
                                            <input
                                                type="checkbox"
                                                className="mt-0.5 accent-[var(--color-brand-600)]"
                                                checked={on}
                                                disabled={readOnly}
                                                onChange={() =>
                                                    p.onSave({
                                                        requirementIds: on ? item.requirementIds.filter((x) => x !== r.id) : [...item.requirementIds, r.id],
                                                    })
                                                }
                                            />
                                            <span>
                                                <span className="font-medium text-primary">{r.code}</span> <span className="text-tertiary">{r.statement}</span>
                                            </span>
                                        </label>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                <label className="flex items-start gap-3">
                    <input
                        type="checkbox"
                        className="mt-1 accent-[var(--color-brand-600)]"
                        checked={item.clientVisible}
                        disabled={readOnly}
                        onChange={(e) => p.onSave({ clientVisible: e.target.checked })}
                    />
                    <span>
                        <span className="block text-sm font-medium text-secondary">Client visible</span>
                        <span className="block text-sm text-tertiary">Client users see it in the portal. Tasks are internal unless you turn this on.</span>
                    </span>
                </label>

                <div>
                    <Label htmlFor="item-description">Description</Label>
                    <textarea
                        id="item-description"
                        rows={3}
                        className="disabled:bg-disabled_subtle w-full rounded-lg px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                        value={description}
                        disabled={readOnly}
                        onChange={(e) => setDescription(e.target.value)}
                        onBlur={() => (description.trim() || null) !== item.description && p.onSave({ description: description.trim() || null })}
                        placeholder="Notes, links, acceptance details. Markdown works."
                    />
                </div>

                {item.type === "task" && (
                    <div>
                        <Label>Checklist</Label>
                        <ul className="flex flex-col gap-1">
                            {checklist.map((c, n) => (
                                <li key={`${c.text}-${n}`} className="group flex items-center gap-2 text-sm">
                                    <input
                                        type="checkbox"
                                        className="accent-[var(--color-brand-600)]"
                                        checked={c.done}
                                        disabled={readOnly}
                                        aria-label={c.text}
                                        onChange={() => saveChecklist(checklist.map((x, i) => (i === n ? { ...x, done: !x.done } : x)))}
                                    />
                                    <span className={cx("flex-1", c.done ? "text-tertiary line-through" : "text-secondary")}>{c.text}</span>
                                    {!readOnly && (
                                        <button
                                            type="button"
                                            aria-label={`Remove ${c.text}`}
                                            onClick={() => saveChecklist(checklist.filter((_, i) => i !== n))}
                                            className="rounded p-0.5 text-fg-quaternary opacity-0 group-hover:opacity-100 hover:text-fg-tertiary"
                                        >
                                            <XClose className="size-3.5" />
                                        </button>
                                    )}
                                </li>
                            ))}
                        </ul>
                        {!readOnly && (
                            <form
                                className="mt-1.5 flex items-center gap-2"
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    if (!newCheck.trim() || checklist.length >= 50) return;
                                    saveChecklist([...checklist, { text: newCheck.trim().slice(0, 200), done: false }]);
                                    setNewCheck("");
                                }}
                            >
                                <CheckSquare className="size-4 text-fg-quaternary" />
                                <input
                                    aria-label="Add a checklist step"
                                    value={newCheck}
                                    onChange={(e) => setNewCheck(e.target.value)}
                                    placeholder="Add a step, then Enter"
                                    className="h-8 flex-1 rounded-md px-2 text-sm ring-1 ring-secondary outline-none ring-inset focus:ring-brand"
                                />
                            </form>
                        )}
                        <p className="mt-1 text-xs text-quaternary">Tasks have a checklist instead of subtasks.</p>
                    </div>
                )}

                {!isPhase && (
                    <div className="flex flex-col gap-2 border-t border-secondary pt-4">
                        <p className="font-display text-sm font-semibold text-primary">Waits for</p>
                        {preds.length === 0 && <p className="text-sm text-tertiary">Nothing. It can start any time.</p>}
                        {preds.map((d) => (
                            <div key={d.predecessorId} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm ring-1 ring-secondary ring-inset">
                                <Link01 className="size-4 shrink-0 text-fg-quaternary" />
                                <span className="min-w-0 flex-1 truncate text-secondary">{d.item!.title}</span>
                                <label className="flex items-center gap-1 text-xs text-tertiary">
                                    then
                                    <input
                                        type="number"
                                        min={0}
                                        max={250}
                                        aria-label={`Working days after ${d.item!.title}`}
                                        defaultValue={d.lagDays}
                                        disabled={readOnly}
                                        onBlur={(e) => Number(e.target.value) !== d.lagDays && p.onSetLag(d.predecessorId, Number(e.target.value) || 0)}
                                        className="h-7 w-12 rounded-md px-1.5 text-center ring-1 ring-secondary outline-none ring-inset focus:ring-brand"
                                    />
                                    days
                                </label>
                                {!readOnly && (
                                    <button
                                        type="button"
                                        aria-label={`Remove the link to ${d.item!.title}`}
                                        onClick={() => p.onRemoveDependency(d.predecessorId)}
                                        className="rounded p-0.5 text-fg-quaternary hover:text-fg-tertiary"
                                    >
                                        <XClose className="size-4" />
                                    </button>
                                )}
                            </div>
                        ))}
                        {!readOnly && linkable.length > 0 && (
                            <div className="flex gap-2">
                                <select
                                    aria-label="Add something it waits for"
                                    value={linkTo}
                                    onChange={(e) => setLinkTo(e.target.value)}
                                    className={cx(field, "flex-1")}
                                >
                                    <option value="">Add something it waits for</option>
                                    {linkable.map((i) => (
                                        <option key={i.id} value={i.id}>
                                            {i.title}
                                        </option>
                                    ))}
                                </select>
                                <input
                                    type="number"
                                    min={0}
                                    max={250}
                                    aria-label="Lag in working days"
                                    value={lag}
                                    onChange={(e) => setLag(e.target.value)}
                                    className="h-9 w-14 rounded-lg px-2 text-center text-sm ring-1 ring-primary outline-none ring-inset focus:ring-brand"
                                    title="Working days to wait after it finishes"
                                />
                                <Button
                                    size="sm"
                                    color="secondary"
                                    iconLeading={Plus}
                                    isDisabled={!linkTo}
                                    onClick={() => (p.onAddDependency(linkTo, Number(lag) || 0), setLinkTo(""), setLag("0"))}
                                >
                                    Link
                                </Button>
                            </div>
                        )}
                        {succs.length > 0 && <p className="text-sm text-tertiary">Waiting on this: {succs.map((s) => s.title).join(", ")}</p>}
                        {p.slack !== undefined && p.slack > 0 && (
                            <p className="text-sm text-tertiary">
                                Can slip {p.slack} working day{p.slack > 1 ? "s" : ""} without moving the end date.
                            </p>
                        )}
                    </div>
                )}

                {item.sourceRequirement && (
                    <p className="text-sm text-tertiary">
                        <span className="font-medium text-secondary">Source:</span> {item.sourceRequirement}
                    </p>
                )}
            </div>

            {!readOnly && (
                <div className="border-t border-secondary px-5 py-4">
                    {confirmDelete ? (
                        <div className="flex items-center justify-between gap-3">
                            <p className="text-sm text-secondary">Delete {item.title}?</p>
                            <div className="flex gap-2">
                                <Button size="sm" color="secondary" onClick={() => setConfirmDelete(false)}>
                                    Keep
                                </Button>
                                <Button size="sm" color="primary-destructive" onClick={p.onDelete}>
                                    Delete
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <Button size="sm" color="tertiary" iconLeading={Trash01} onClick={() => (isPhase && children ? p.onDelete() : setConfirmDelete(true))}>
                            Delete {TYPE_LABEL[item.type].toLowerCase()}
                        </Button>
                    )}
                </div>
            )}
        </aside>
    );
};

/** The Stale-Task Flag on a task (M08.06), with Nudge owner and Still on track for PMs. */
const StaleFlag = ({ itemId, label, canAct, hasOwner }: { itemId: string; label: string; canAct: boolean; hasOwner: boolean }) => {
    const router = useRouter();
    const [note, setNote] = useState("");
    const [noting, setNoting] = useState(false);
    const [msg, setMsg] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const run = (action: "nudge" | "on_track") =>
        start(async () => {
            const r = await staleTaskAction(itemId, action, action === "on_track" ? note : null).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Try again.",
            }));
            setMsg(r.ok ? (r.message ?? "Done.") : r.message);
            if (r.ok) {
                setNoting(false);
                router.refresh();
            }
        });
    return (
        <div className="mt-2 flex flex-col gap-2 rounded-lg bg-warning-primary p-3 text-sm">
            <p className="font-medium text-warning-primary">{label}</p>
            {canAct && !noting && (
                <div className="flex flex-wrap gap-2">
                    {hasOwner && (
                        <Button size="sm" color="secondary" isDisabled={pending} onClick={() => run("nudge")}>
                            Nudge owner
                        </Button>
                    )}
                    <Button size="sm" color="secondary" isDisabled={pending} onClick={() => setNoting(true)}>
                        Still on track
                    </Button>
                </div>
            )}
            {noting && (
                <div className="flex flex-col gap-2">
                    <input
                        className={field}
                        value={note}
                        maxLength={500}
                        placeholder="Note (optional): why it's fine"
                        onChange={(e) => setNote(e.target.value)}
                        aria-label="Note"
                    />
                    <div className="flex gap-2">
                        <Button size="sm" isLoading={pending} onClick={() => run("on_track")}>
                            Restart the clock
                        </Button>
                        <Button size="sm" color="secondary" onClick={() => setNoting(false)}>
                            Cancel
                        </Button>
                    </div>
                </div>
            )}
            {msg && <p className="text-xs text-secondary">{msg}</p>}
        </div>
    );
};
