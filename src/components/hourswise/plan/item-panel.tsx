"use client";

import { useEffect, useState } from "react";
import { Link01, Stars02, Trash01, XClose } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { TextArea } from "@/components/base/textarea/textarea";
import type { GanttItem } from "@/components/hourswise/plan/gantt";
import { cx } from "@/utils/cx";

export type PanelItem = GanttItem & { description: string | null; sourceRequirement: string | null };

type Props = {
    item: PanelItem;
    allItems: PanelItem[];
    predecessors: PanelItem[];
    successors: PanelItem[];
    isCritical: boolean;
    slack: number | undefined;
    busy: boolean;
    error: string | null;
    onClose: () => void;
    onSave: (patch: Record<string, string | null>) => void;
    onDelete: () => void;
    onAddDependency: (predecessorId: string) => void;
    onRemoveDependency: (predecessorId: string) => void;
};

const TYPE_LABEL = { phase: "Phase", task: "Task", milestone: "Milestone", deliverable: "Deliverable" } as const;

/** Side panel for editing one plan item and what it depends on. */
export const ItemPanel = ({ item, allItems, predecessors, successors, isCritical, slack, busy, error, onClose, onSave, onDelete, onAddDependency, onRemoveDependency }: Props) => {
    const [title, setTitle] = useState(item.title);
    const [ownerName, setOwner] = useState(item.ownerName ?? "");
    const [startDate, setStart] = useState(item.startDate ?? "");
    const [endDate, setEnd] = useState(item.endDate ?? "");
    const [description, setDescription] = useState(item.description ?? "");
    const [sourceRequirement, setSource] = useState(item.sourceRequirement ?? "");
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [linkTo, setLinkTo] = useState("");

    // Fresh values when another item is selected or the server returns new data.
    useEffect(() => {
        setTitle(item.title);
        setOwner(item.ownerName ?? "");
        setStart(item.startDate ?? "");
        setEnd(item.endDate ?? "");
        setDescription(item.description ?? "");
        setSource(item.sourceRequirement ?? "");
        setConfirmDelete(false);
    }, [item]);

    const isPhase = item.type === "phase";
    const isMilestone = item.type === "milestone";
    const linkedIds = new Set([item.id, ...predecessors.map((p) => p.id)]);
    const linkable = allItems.filter((i) => i.type !== "phase" && !linkedIds.has(i.id));
    const childCount = isPhase ? allItems.filter((i) => i.parentId === item.id).length : 0;

    const save = () => {
        const patch: Record<string, string | null> = {};
        if (title.trim() !== item.title) patch.title = title.trim();
        if ((ownerName.trim() || null) !== item.ownerName) patch.ownerName = ownerName.trim() || null;
        if ((description.trim() || null) !== item.description) patch.description = description.trim() || null;
        if ((sourceRequirement.trim() || null) !== item.sourceRequirement) patch.sourceRequirement = sourceRequirement.trim() || null;
        if (!isPhase) {
            const end = isMilestone ? startDate : endDate;
            if (startDate !== (item.startDate ?? "")) patch.startDate = startDate || null;
            if (end !== (item.endDate ?? "")) patch.endDate = end || null;
        }
        if (Object.keys(patch).length) onSave(patch);
    };

    return (
        <aside className="flex h-full w-full flex-col border-l border-secondary bg-primary lg:w-[380px]" aria-label="Item details">
            <div className="flex items-center justify-between border-b border-secondary px-5 py-4">
                <div className="flex items-center gap-2">
                    <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary ring-1 ring-secondary">{TYPE_LABEL[item.type]}</span>
                    {isCritical && <span className="rounded-full bg-error-primary px-2.5 py-0.5 text-xs font-medium text-error-primary">Critical path</span>}
                    {item.createdByAi && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-brand-secondary">
                            <Stars02 className="size-3.5" /> AI drafted
                        </span>
                    )}
                </div>
                <button onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover">
                    <XClose className="size-5" />
                </button>
            </div>

            <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
                {error && <p className="rounded-lg bg-error-primary p-3 text-sm text-error-primary">{error}</p>}

                <Input label="Name" value={title} onChange={setTitle} />

                {!isPhase && (
                    <>
                        <div className={cx("grid gap-3", isMilestone ? "grid-cols-1" : "grid-cols-2")}>
                            <Input label={isMilestone ? "Date" : "Start"} type="date" value={startDate} onChange={setStart} />
                            {!isMilestone && <Input label="End" type="date" value={endDate} onChange={setEnd} />}
                        </div>
                        {slack !== undefined && (
                            <p className="-mt-2 text-sm text-tertiary">
                                {isCritical ? "No slack: any delay here moves the end of the plan." : `Can slip ${slack} working day${slack === 1 ? "" : "s"} without delaying the plan.`}
                            </p>
                        )}
                        <Input label="Owner" value={ownerName} onChange={setOwner} placeholder="Name or role" hint="Team invites come later. Use a name or role for now." />
                    </>
                )}

                <TextArea label="Notes" value={description} onChange={setDescription} rows={3} />
                {!isPhase && <Input label="Source requirement" value={sourceRequirement} onChange={setSource} placeholder="e.g. SOW 3.2 Checkout redesign" hint="Which agreed requirement this delivers." />}

                <Button size="md" onClick={save} isLoading={busy} showTextWhileLoading>
                    Save changes
                </Button>

                {!isPhase && (
                    <section className="flex flex-col gap-3 border-t border-secondary pt-5">
                        <h3 className="flex items-center gap-2 text-sm font-semibold text-primary">
                            <Link01 className="size-4 text-fg-quaternary" /> Depends on
                        </h3>
                        {predecessors.length === 0 ? (
                            <p className="text-sm text-tertiary">Nothing. This can start any time.</p>
                        ) : (
                            <ul className="flex flex-col gap-1.5">
                                {predecessors.map((p) => (
                                    <li key={p.id} className="flex items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary">
                                        <span className="min-w-0 flex-1 truncate">{p.title}</span>
                                        <button onClick={() => onRemoveDependency(p.id)} aria-label={`Remove link to ${p.title}`} className="rounded p-0.5 text-fg-quaternary hover:text-fg-tertiary">
                                            <XClose className="size-4" />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {linkable.length > 0 && (
                            <div className="flex gap-2">
                                <select
                                    aria-label="Add a dependency"
                                    value={linkTo}
                                    onChange={(e) => setLinkTo(e.target.value)}
                                    className="h-10 min-w-0 flex-1 rounded-lg bg-primary px-3 text-sm text-secondary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                                >
                                    <option value="">Must finish first…</option>
                                    {linkable.map((i) => (
                                        <option key={i.id} value={i.id}>
                                            {i.title}
                                        </option>
                                    ))}
                                </select>
                                <Button
                                    size="md"
                                    color="secondary"
                                    isDisabled={!linkTo}
                                    onClick={() => {
                                        onAddDependency(linkTo);
                                        setLinkTo("");
                                    }}
                                >
                                    Link
                                </Button>
                            </div>
                        )}
                        {successors.length > 0 && (
                            <p className="text-sm text-tertiary">
                                Needed before: <span className="text-secondary">{successors.map((s) => s.title).join(", ")}</span>
                            </p>
                        )}
                    </section>
                )}
            </div>

            <div className="border-t border-secondary px-5 py-4">
                {confirmDelete ? (
                    <div className="flex flex-col gap-3">
                        <p className="text-sm text-secondary">
                            Delete <span className="font-semibold">{item.title}</span>
                            {isPhase && childCount > 0 ? ` and the ${childCount} item${childCount > 1 ? "s" : ""} inside it` : ""}? This can't be undone.
                        </p>
                        <div className="flex gap-2">
                            <Button size="sm" color="secondary" onClick={() => setConfirmDelete(false)}>
                                Keep it
                            </Button>
                            <Button size="sm" color="primary-destructive" onClick={onDelete} isLoading={busy}>
                                Delete
                            </Button>
                        </div>
                    </div>
                ) : (
                    <Button size="sm" color="tertiary" iconLeading={Trash01} onClick={() => setConfirmDelete(true)}>
                        Delete {TYPE_LABEL[item.type].toLowerCase()}
                    </Button>
                )}
            </div>
        </aside>
    );
};
