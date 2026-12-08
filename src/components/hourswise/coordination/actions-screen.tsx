"use client";

import { useMemo, useState, useTransition } from "react";
import { FileCheck02, Plus, Target04, Trash01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { actionToTaskAction, addActionAction, removeActionAction, updateActionAction } from "@/app/(app)/coordination-actions";
import { Button } from "@/components/base/buttons/button";
import { MeetingNotesDialog } from "@/components/hourswise/coordination/meeting-notes-dialog";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { ACTION_STATUS_LABELS, type ActionStatus } from "@/server/domain/coordination";
import type { ActionView } from "@/server/services/coordination-service";
import { cx } from "@/utils/cx";

const field = "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const select = "h-9 rounded-lg bg-primary px-3 text-sm text-secondary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const fmt = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null);
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
const SOURCE: Record<string, string> = {
    manual: "Added by hand",
    meeting: "From a meeting",
    task: "From a task",
    risk: "From a risk",
    check_in: "From a check-in",
    next_step: "From next steps",
};

type Draft = { title: string; ownerId: string; ownerName: string; dueDate: string; logEntryId: string | null; source: "manual" | "next_step" };

/**
 * Team, Actions tab (M09.02): action items with owner, due date and status. Add them by hand or from meeting notes;
 * owners mark them done here or in My work; Add to plan turns one into a task.
 */
export const ActionsScreen = ({
    projectId,
    view,
    phases,
    prefill = null,
    archived = false,
    preview = false,
}: {
    projectId: string;
    view: ActionView;
    /** Phases of the plan, for Add to plan. */
    phases: { id: string; title: string }[];
    /** Opened from next steps or a gap: a new action, filled in. */
    prefill?: { title: string; logEntryId: string | null; source: "manual" | "next_step" } | null;
    archived?: boolean;
    preview?: boolean;
}) => {
    const router = useRouter();
    const [filter, setFilter] = useState<"open" | "done" | "all">("open");
    const [owner, setOwner] = useState("all");
    const [draft, setDraft] = useState<Draft | null>(
        prefill ? { title: prefill.title, ownerId: "", ownerName: "", dueDate: "", logEntryId: prefill.logEntryId, source: prefill.source } : null,
    );
    const [editing, setEditing] = useState<string | null>(null);
    const [toPlan, setToPlan] = useState<string | null>(null);
    const [notes, setNotes] = useState(false);
    const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const names = useMemo(() => new Map(view.people.map((p) => [p.userId, p.name])), [view.people]);
    const canWork = view.canWork && !archived;
    const shown = view.items.filter(
        (a) => (filter === "all" || (filter === "open" ? a.status === "open" : a.status !== "open")) && (owner === "all" || a.ownerId === owner),
    );

    const run = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) =>
        start(async () => {
            if (preview) return setNotice({ tone: "error", text: "This is a preview. Nothing is saved." });
            const r = await fn().catch(() => unreachable);
            setNotice({ tone: r.ok ? "success" : "error", text: r.message ?? (r.ok ? "Saved." : "Try again.") });
            if (r.ok) {
                after?.();
                router.refresh();
            }
        });
    const save = () => {
        if (!draft) return;
        if (!draft.title.trim()) return setNotice({ tone: "error", text: "Give the action a title." });
        const input = {
            title: draft.title,
            ownerId: draft.ownerId || null,
            ownerName: draft.ownerId ? null : draft.ownerName.trim() || null,
            dueDate: draft.dueDate || null,
        };
        run(
            () => (editing ? updateActionAction(editing, input) : addActionAction(projectId, { ...input, logEntryId: draft.logEntryId, source: draft.source })),
            () => (setDraft(null), setEditing(null)),
        );
    };

    return (
        <div className="flex flex-col gap-5">
            <div className="flex hw-rise flex-wrap items-center gap-2">
                <select aria-label="Status" className={select} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
                    <option value="open">Open</option>
                    <option value="done">Done or cancelled</option>
                    <option value="all">All</option>
                </select>
                <select aria-label="Owner" className={select} value={owner} onChange={(e) => setOwner(e.target.value)}>
                    <option value="all">Anyone</option>
                    {view.people.map((p) => (
                        <option key={p.userId} value={p.userId}>
                            {p.name}
                        </option>
                    ))}
                </select>
                <span className="flex-1" />
                {canWork && (
                    <>
                        <Button size="sm" color="secondary" iconLeading={FileCheck02} onClick={() => setNotes(true)}>
                            Add meeting notes
                        </Button>
                        <Button
                            size="sm"
                            iconLeading={Plus}
                            onClick={() => (
                                setEditing(null),
                                setDraft({ title: "", ownerId: "", ownerName: "", dueDate: "", logEntryId: null, source: "manual" })
                            )}
                        >
                            New action
                        </Button>
                    </>
                )}
            </div>
            {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}

            {view.items.length === 0 ? (
                <PreviewEmptyState
                    icon={Target04}
                    title="No action items yet"
                    description="Every commitment from a meeting or a conversation lives here with an owner and a due date. Paste meeting notes and Hourswise suggests them."
                    actions={
                        canWork ? (
                            <Button iconLeading={FileCheck02} onClick={() => setNotes(true)}>
                                Add meeting notes
                            </Button>
                        ) : undefined
                    }
                    preview={<GhostTable rows={5} avatar />}
                />
            ) : (
                <div className="hw-rise overflow-x-auto rounded-xl border border-secondary">
                    <table className="w-full min-w-[760px] text-sm">
                        <thead className="border-b border-secondary bg-secondary/40 text-xs text-tertiary">
                            <tr>
                                <th scope="col" className="w-10 px-4 py-2" />
                                <th scope="col" className="px-2 py-2 text-left font-medium">
                                    Action
                                </th>
                                <th scope="col" className="px-2 py-2 text-left font-medium">
                                    Owner
                                </th>
                                <th scope="col" className="px-2 py-2 text-left font-medium">
                                    Due
                                </th>
                                <th scope="col" className="px-2 py-2 text-left font-medium">
                                    Source
                                </th>
                                <th scope="col" className="px-4 py-2" />
                            </tr>
                        </thead>
                        <tbody>
                            {shown.length === 0 && (
                                <tr>
                                    <td colSpan={6} className="px-4 py-6 text-center text-tertiary">
                                        Nothing matches.
                                    </td>
                                </tr>
                            )}
                            {shown.map((a) => {
                                const mine = a.ownerId === view.me;
                                const canChange = canWork && (view.canManage || a.createdBy === view.me);
                                const canTick = !archived && (canChange || mine);
                                return (
                                    <tr key={a.id} className="border-t border-secondary first:border-t-0" data-action-row>
                                        <td className="px-4 py-2">
                                            <input
                                                type="checkbox"
                                                aria-label={`Done: ${a.title}`}
                                                checked={a.status === "done"}
                                                disabled={!canTick || a.status === "cancelled" || pending}
                                                onChange={(e) => run(() => updateActionAction(a.id, { status: e.target.checked ? "done" : "open" }))}
                                                className="size-4 accent-[var(--color-brand-600)]"
                                            />
                                        </td>
                                        <td className="px-2 py-2">
                                            <span className={cx("block text-primary", a.status !== "open" && "text-tertiary line-through")}>{a.title}</span>
                                            {a.planItemId && (
                                                <a
                                                    href={preview ? "#" : `/projects/${projectId}/plan?item=${a.planItemId}`}
                                                    className="text-xs font-semibold text-brand-secondary hover:underline"
                                                >
                                                    In the plan
                                                </a>
                                            )}
                                            {a.sourceQuote && <span className="block truncate text-xs text-quaternary">"{a.sourceQuote}"</span>}
                                        </td>
                                        <td className="px-2 py-2 text-secondary">
                                            {a.ownerLabel ?? <span className="text-tertiary">No owner</span>}
                                            {a.ownerId && view.people.find((p) => p.userId === a.ownerId)?.role === "client" && (
                                                <span className="ml-1 text-xs text-tertiary">(client)</span>
                                            )}
                                            {!a.ownerId && a.ownerName && <span className="block text-xs text-warning-primary">Not on the project</span>}
                                        </td>
                                        <td className={cx("px-2 py-2 tabular-nums", a.overdue ? "font-medium text-error-primary" : "text-secondary")}>
                                            {a.dueDate ? `${a.overdue ? "Overdue, " : ""}${fmt(a.dueDate)}` : <span className="text-tertiary">No date</span>}
                                        </td>
                                        <td className="px-2 py-2 text-xs text-tertiary">
                                            {a.status === "cancelled" ? ACTION_STATUS_LABELS.cancelled : SOURCE[a.source]}
                                        </td>
                                        <td className="px-4 py-2 text-right whitespace-nowrap">
                                            {canChange && a.status === "open" && (
                                                <>
                                                    <button
                                                        type="button"
                                                        className="text-sm font-semibold text-tertiary hover:text-secondary"
                                                        onClick={() => (
                                                            setEditing(a.id),
                                                            setDraft({
                                                                title: a.title,
                                                                ownerId: a.ownerId ?? "",
                                                                ownerName: a.ownerName ?? "",
                                                                dueDate: a.dueDate ?? "",
                                                                logEntryId: a.logEntryId,
                                                                source: "manual",
                                                            })
                                                        )}
                                                    >
                                                        Edit
                                                    </button>
                                                    {view.canManage && !a.planItemId && phases.length > 0 && (
                                                        <button
                                                            type="button"
                                                            className="ml-3 text-sm font-semibold text-tertiary hover:text-secondary"
                                                            onClick={() => setToPlan(a.id)}
                                                        >
                                                            Add to plan
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        className="ml-3 text-sm font-semibold text-tertiary hover:text-secondary"
                                                        onClick={() => run(() => updateActionAction(a.id, { status: "cancelled" as ActionStatus }))}
                                                    >
                                                        Cancel
                                                    </button>
                                                </>
                                            )}
                                            {canChange && (
                                                <button
                                                    type="button"
                                                    aria-label={`Delete ${a.title}`}
                                                    className="ml-3 align-middle text-quaternary hover:text-secondary"
                                                    onClick={() => run(() => removeActionAction(a.id))}
                                                >
                                                    <Trash01 className="inline size-4" />
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            <Sheet
                open={!!draft}
                onClose={() => (setDraft(null), setEditing(null))}
                title={editing ? "Edit action" : "New action"}
                description="An action is a to do with one owner. It shows in their My work."
                actions={
                    <>
                        <Button color="secondary" onClick={() => (setDraft(null), setEditing(null))}>
                            Cancel
                        </Button>
                        <Button isLoading={pending} onClick={save}>
                            {editing ? "Save" : "Add action"}
                        </Button>
                    </>
                }
            >
                {draft && (
                    <>
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">What needs doing</span>
                            <input
                                className={field}
                                autoFocus
                                maxLength={300}
                                value={draft.title}
                                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                            />
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Owner</span>
                            <select className={field} value={draft.ownerId} onChange={(e) => setDraft({ ...draft, ownerId: e.target.value })}>
                                <option value="">{draft.ownerName ? `"${draft.ownerName}" (not on the project)` : "No owner yet"}</option>
                                {view.people.map((p) => (
                                    <option key={p.userId} value={p.userId}>
                                        {p.name}
                                        {p.role === "client" ? " (client)" : ""}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Due date</span>
                            <input type="date" className={field} value={draft.dueDate} onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })} />
                        </label>
                        {draft.ownerId && names.has(draft.ownerId) && view.people.find((p) => p.userId === draft.ownerId)?.role === "client" && (
                            <p className="text-xs text-tertiary">This becomes a client action in their portal once the portal arrives.</p>
                        )}
                    </>
                )}
            </Sheet>

            <Sheet
                open={!!toPlan}
                onClose={() => setToPlan(null)}
                title="Add to plan"
                description="The action becomes a task in the phase you pick, with the same owner and due date, and is marked done here."
                actions={
                    <Button color="secondary" onClick={() => setToPlan(null)}>
                        Cancel
                    </Button>
                }
            >
                <ul className="flex flex-col gap-1.5">
                    {phases.map((p) => (
                        <li key={p.id}>
                            <button
                                type="button"
                                disabled={pending}
                                onClick={() =>
                                    toPlan &&
                                    run(
                                        () => actionToTaskAction(toPlan, p.id),
                                        () => setToPlan(null),
                                    )
                                }
                                className="w-full rounded-lg px-3 py-2 text-left text-sm text-primary ring-1 ring-secondary transition hover:bg-primary_hover"
                            >
                                {p.title}
                            </button>
                        </li>
                    ))}
                </ul>
            </Sheet>

            {notes && (
                <MeetingNotesDialog
                    open
                    projectId={projectId}
                    people={view.people}
                    preview={preview}
                    onClose={() => setNotes(false)}
                    onSaved={(text) => (setNotes(false), setNotice({ tone: "success", text }))}
                />
            )}
        </div>
    );
};
