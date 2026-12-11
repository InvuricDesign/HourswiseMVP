"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reassignAction } from "@/app/(app)/workload-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { LOAD_LABELS } from "@/server/domain/workload";
import type { Assignee } from "@/server/services/capacity-service";
import { cx } from "@/utils/cx";

export const LOAD_TONE = {
    available: "bg-success-primary text-success-primary ring-success-200",
    partly: "bg-warning-primary text-warning-primary ring-warning-200",
    busy: "bg-error-primary text-error-primary ring-error-200",
    leave: "bg-secondary text-tertiary ring-secondary",
} as const;

/**
 * One-Click Reassignment (M09.03): project members with their load this week and whether they're on leave.
 * Pick one, add a note if you like, done. Works for one item or several selected together.
 */
export const ReassignDialog = ({
    open,
    projectId,
    items,
    assignees,
    preview = false,
    onClose,
    onDone,
}: {
    open: boolean;
    projectId: string;
    items: { id: string; title: string; ownerId: string | null }[];
    assignees: Assignee[];
    preview?: boolean;
    onClose: () => void;
    onDone: (message: string) => void;
}) => {
    const router = useRouter();
    const [to, setTo] = useState<string | null>(null);
    const [note, setNote] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const owners = new Set(items.map((i) => i.ownerId));
    const save = () =>
        start(async () => {
            if (!to) return setError("Pick who takes it.");
            if (preview) return setError("This is a preview. Nothing is saved.");
            const r = await reassignAction(
                projectId,
                items.map((i) => i.id),
                to,
                note.trim() || null,
            ).catch(() => ({ ok: false as const, message: "We couldn't reach Hourswise. Try again." }));
            if (!r.ok) return setError(r.message);
            setTo(null);
            setNote("");
            onDone(r.message ?? "Reassigned.");
            router.refresh();
        });
    return (
        <Sheet
            open={open}
            onClose={onClose}
            title={items.length === 1 ? `Reassign "${items[0]?.title ?? ""}"` : `Reassign ${items.length} items`}
            description="Load is this week, across all of each person's projects."
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={pending} onClick={save}>
                        Reassign
                    </Button>
                </>
            }
        >
            {error && <FormAlert>{error}</FormAlert>}
            <ul className="flex flex-col gap-1.5" role="radiogroup" aria-label="New owner">
                {assignees.map((a) => {
                    const current = owners.size === 1 && owners.has(a.userId);
                    return (
                        <li key={a.userId}>
                            <button
                                type="button"
                                role="radio"
                                aria-checked={to === a.userId}
                                disabled={current}
                                onClick={() => setTo(a.userId)}
                                className={cx(
                                    "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left ring-1 transition disabled:opacity-50",
                                    to === a.userId ? "bg-brand-primary ring-brand-300" : "ring-secondary hover:bg-primary_hover",
                                )}
                            >
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium text-primary">
                                        {a.name}
                                        {current && <span className="font-normal text-tertiary"> (owns it now)</span>}
                                    </span>
                                    <span className="block text-xs text-tertiary">{a.roleTitle ?? "No role title"}</span>
                                </span>
                                {a.onLeave && a.level !== "leave" && <span className="text-xs text-tertiary">Some leave this week</span>}
                                <span className={cx("rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", LOAD_TONE[a.level])}>
                                    {a.level === "leave" ? LOAD_LABELS.leave : a.percent === null ? "No hours" : `${a.percent}%`}
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ul>
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Note (optional)</span>
                <input
                    className="h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                    maxLength={500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="For example: Rohan is on leave next week"
                />
            </label>
        </Sheet>
    );
};
