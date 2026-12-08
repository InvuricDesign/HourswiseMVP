"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, CheckSquare, Pin02, Target04 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { moveCardAction } from "@/app/(app)/coordination-actions";
import { FormAlert } from "@/components/hourswise/forms";
import { BOARD_COLUMNS, BOARD_LABELS, type BoardCard, type BoardColumn } from "@/server/domain/coordination";
import type { BoardView } from "@/server/services/coordination-service";
import { cx } from "@/utils/cx";

const fmt = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null);
const HINT: Record<BoardColumn, string> = {
    now: "Overdue, blocking others, or on the critical path",
    next: "Due within 5 working days",
    later: "Everything else",
};

/**
 * Team, Priorities tab (M09.04): open tasks and action items in Now, Next and Later. Hourswise places them first;
 * the PM drags to reorder and a card the PM placed stays there. Team Members see their items in this order in My work.
 */
export const BoardScreen = ({
    projectId,
    view,
    archived = false,
    preview = false,
}: {
    projectId: string;
    view: BoardView;
    archived?: boolean;
    preview?: boolean;
}) => {
    const router = useRouter();
    const [columns, setColumns] = useState(view.columns);
    const [dragging, setDragging] = useState<BoardCard | null>(null);
    const [over, setOver] = useState<{ column: BoardColumn; index: number } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [, start] = useTransition();
    const canReorder = view.canReorder && !archived;

    const move = (card: BoardCard, column: BoardColumn, index: number) => {
        // Show it at once; the server saves the PM's order.
        const without = Object.fromEntries(
            BOARD_COLUMNS.map((c) => [c, columns[c].filter((x) => !(x.kind === card.kind && x.id === card.id))]),
        ) as typeof columns;
        const list = [...without[column]];
        list.splice(Math.min(index, list.length), 0, { ...card, column, placed: true });
        const next = { ...without, [column]: list };
        const before = columns;
        setColumns(next);
        setError(null);
        if (preview) return;
        start(async () => {
            const r = await moveCardAction(projectId, card.kind, card.id, column, Math.min(index, list.length - 1)).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Try again.",
            }));
            if (!r.ok) {
                setColumns(before);
                setError(r.message);
            } else router.refresh();
        });
    };

    return (
        <div className="flex flex-col gap-4">
            <p className="text-sm text-tertiary">
                {canReorder
                    ? "Drag cards to set the order, or use the arrows. A card you place stays where you put it; Team Members see their own work in this order."
                    : "The project's PM sets this order. Your own items follow it in My work."}
            </p>
            {error && <FormAlert>{error}</FormAlert>}
            <div className="grid gap-4 lg:grid-cols-3">
                {BOARD_COLUMNS.map((col, n) => (
                    <section
                        key={col}
                        aria-label={BOARD_LABELS[col]}
                        className={cx(
                            "flex min-h-40 hw-rise flex-col gap-2 rounded-xl bg-secondary p-3 ring-1 ring-secondary transition ring-inset",
                            over?.column === col && "ring-2 ring-brand",
                        )}
                        style={{ animationDelay: `${n * 60}ms` }}
                        onDragOver={(e) => {
                            if (!canReorder || !dragging) return;
                            e.preventDefault();
                            if (over?.column !== col) setOver({ column: col, index: columns[col].length });
                        }}
                        onDrop={(e) => {
                            e.preventDefault();
                            if (dragging && over) move(dragging, over.column, over.index);
                            setDragging(null);
                            setOver(null);
                        }}
                    >
                        <header className="px-1">
                            <h2 className="font-display text-md font-semibold text-primary">
                                {BOARD_LABELS[col]} <span className="text-sm font-normal text-tertiary">{columns[col].length}</span>
                            </h2>
                            <p className="text-xs text-tertiary">{HINT[col]}</p>
                        </header>
                        {columns[col].length === 0 && (
                            <p className="rounded-lg border border-dashed border-primary px-3 py-6 text-center text-xs text-quaternary">Nothing here</p>
                        )}
                        {columns[col].map((c, i) => (
                            <article
                                key={`${c.kind}${c.id}`}
                                draggable={canReorder}
                                onDragStart={() => setDragging(c)}
                                onDragEnd={() => (setDragging(null), setOver(null))}
                                onDragOver={(e) => {
                                    if (!canReorder || !dragging) return;
                                    e.preventDefault();
                                    e.stopPropagation();
                                    const box = e.currentTarget.getBoundingClientRect();
                                    const index = e.clientY < box.top + box.height / 2 ? i : i + 1;
                                    if (over?.column !== col || over.index !== index) setOver({ column: col, index });
                                }}
                                className={cx(
                                    "rounded-lg bg-primary p-3 shadow-xs ring-1 ring-secondary transition",
                                    canReorder && "cursor-grab active:cursor-grabbing",
                                    over?.column === col && over.index === i && dragging && "border-t-2 border-brand",
                                    dragging?.id === c.id && "opacity-50",
                                )}
                                aria-label={`${c.title}${c.overdue ? ", overdue" : ""}`}
                                data-board-card={`${c.kind}:${c.id}`}
                            >
                                <div className="flex items-start gap-2">
                                    {c.kind === "task" ? (
                                        <CheckSquare className="mt-0.5 size-4 shrink-0 text-fg-quaternary" />
                                    ) : (
                                        <Target04 className="mt-0.5 size-4 shrink-0 text-fg-quaternary" />
                                    )}
                                    <a
                                        href={
                                            preview
                                                ? "#"
                                                : c.kind === "task"
                                                  ? `/projects/${projectId}/plan?item=${c.id}`
                                                  : `/projects/${projectId}/team/actions`
                                        }
                                        className="min-w-0 flex-1 text-sm font-medium text-primary hover:underline"
                                    >
                                        {c.title}
                                    </a>
                                    {c.placed && <Pin02 className="size-3.5 shrink-0 text-fg-quaternary" aria-label="Placed by the PM" />}
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-tertiary">
                                    <span>{c.ownerName ?? "No owner"}</span>
                                    {c.dueDate && (
                                        <span className={cx(c.overdue && "font-semibold text-error-primary")}>
                                            {c.overdue ? `Overdue, was due ${fmt(c.dueDate)}` : `Due ${fmt(c.dueDate)}`}
                                        </span>
                                    )}
                                    {c.blocked && <span className="rounded-full bg-error-primary px-1.5 font-medium text-error-primary">Blocked</span>}
                                    {c.critical && <span className="rounded-full bg-brand-primary px-1.5 font-medium text-brand-secondary">Critical path</span>}
                                    {c.kind === "action" && <span className="rounded-full px-1.5 ring-1 ring-secondary ring-inset">Action</span>}
                                </div>
                                {canReorder && (
                                    <div className="mt-2 flex items-center gap-1">
                                        <button
                                            type="button"
                                            aria-label={`Move ${c.title} up`}
                                            disabled={i === 0}
                                            onClick={() => move(c, col, i - 1)}
                                            className="rounded p-1 text-quaternary transition hover:bg-primary_hover hover:text-secondary disabled:opacity-30"
                                        >
                                            <ArrowUp className="size-3.5" />
                                        </button>
                                        <button
                                            type="button"
                                            aria-label={`Move ${c.title} down`}
                                            disabled={i === columns[col].length - 1}
                                            onClick={() => move(c, col, i + 1)}
                                            className="rounded p-1 text-quaternary transition hover:bg-primary_hover hover:text-secondary disabled:opacity-30"
                                        >
                                            <ArrowDown className="size-3.5" />
                                        </button>
                                        <select
                                            aria-label={`Column for ${c.title}`}
                                            value={col}
                                            onChange={(e) => move(c, e.target.value as BoardColumn, 0)}
                                            className="ml-auto h-7 rounded-md bg-primary px-1.5 text-xs text-secondary ring-1 ring-secondary outline-none"
                                        >
                                            {BOARD_COLUMNS.map((x) => (
                                                <option key={x} value={x}>
                                                    {BOARD_LABELS[x]}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                )}
                            </article>
                        ))}
                    </section>
                ))}
            </div>
        </div>
    );
};
