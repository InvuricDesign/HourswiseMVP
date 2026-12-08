"use client";

import { useState, useTransition } from "react";
import { CheckCircle } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { staleTaskAction } from "@/app/(app)/check-in-actions";
import { dismissGapAction, replyQuestionAction } from "@/app/(app)/coordination-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { ReassignDialog } from "@/components/hourswise/workload/reassign-dialog";
import { GAP_LABELS, type Gap } from "@/server/domain/coordination";
import type { Assignee } from "@/server/services/capacity-service";

const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };

/**
 * Team, Gaps tab (M09.05): commitments falling between people, found by six rules (no AI). Each has one fix and Dismiss.
 */
export const GapsScreen = ({
    projectId,
    gaps,
    canManage,
    assignees,
    titles,
    archived = false,
    preview = false,
}: {
    projectId: string;
    gaps: Gap[];
    canManage: boolean;
    assignees: Assignee[];
    titles: Record<string, { title: string; ownerId: string | null }>;
    archived?: boolean;
    preview?: boolean;
}) => {
    const router = useRouter();
    const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [reassign, setReassign] = useState<string | null>(null);
    const [replying, setReplying] = useState<string | null>(null);
    const [reply, setReply] = useState("");
    const [pending, start] = useTransition();
    const act = canManage && !archived;
    const run = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) =>
        start(async () => {
            if (preview) return setNotice({ tone: "error", text: "This is a preview. Nothing is saved." });
            const r = await fn().catch(() => unreachable);
            setNotice({ tone: r.ok ? "success" : "error", text: r.message ?? (r.ok ? "Done." : "Try again.") });
            if (r.ok) {
                after?.();
                router.refresh();
            }
        });

    if (gaps.length === 0)
        return (
            <PreviewEmptyState
                icon={CheckCircle}
                title="No coordination gaps"
                description="Work without an owner, owners who left, stalled handoffs, unanswered questions, decisions with no action and overloaded owners show up here."
                preview={<GhostTable rows={4} />}
            />
        );

    const fix = (g: Gap) => {
        const f = g.fix;
        switch (f.kind) {
            case "assign":
                return (
                    <Button
                        size="sm"
                        href={preview ? "#" : f.itemKind === "task" ? `/projects/${projectId}/plan?item=${f.itemId}` : `/projects/${projectId}/team/actions`}
                    >
                        Assign
                    </Button>
                );
            case "reassign":
                return f.itemKind === "task" && assignees.length ? (
                    <Button size="sm" onClick={() => setReassign(f.itemId)}>
                        Reassign
                    </Button>
                ) : (
                    <Button
                        size="sm"
                        href={preview ? "#" : f.itemKind === "task" ? `/projects/${projectId}/plan?item=${f.itemId}` : `/projects/${projectId}/team/actions`}
                    >
                        Reassign
                    </Button>
                );
            case "nudge":
                return (
                    <Button size="sm" isDisabled={pending} onClick={() => run(() => staleTaskAction(f.itemId, "nudge", null))}>
                        Nudge
                    </Button>
                );
            case "reply":
                return (
                    <Button size="sm" onClick={() => (setReplying(g.key), setReply(""))}>
                        Reply
                    </Button>
                );
            case "add_action":
                return (
                    <Button
                        size="sm"
                        href={
                            preview
                                ? "#"
                                : `/projects/${projectId}/team/actions?new=1&entry=${f.entryId}&title=${encodeURIComponent(g.text.replace(/^No action yet for "|"$/g, ""))}`
                        }
                    >
                        Add action
                    </Button>
                );
        }
    };

    return (
        <div className="flex flex-col gap-4">
            {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}
            <ul className="flex flex-col gap-2">
                {gaps.map((g, n) => (
                    <li
                        key={g.key}
                        className="hw-rise rounded-xl border border-secondary p-4"
                        style={{ animationDelay: `${Math.min(n, 6) * 40}ms` }}
                        data-gap={g.kind}
                    >
                        <div className="flex flex-wrap items-start gap-3">
                            <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold text-tertiary">{GAP_LABELS[g.kind]}</p>
                                <p className="text-sm font-medium text-primary">{g.text}</p>
                                {g.detail && <p className="text-sm text-tertiary">{g.detail}</p>}
                            </div>
                            {act && (
                                <div className="flex items-center gap-2">
                                    {fix(g)}
                                    <Button size="sm" color="secondary" isDisabled={pending} onClick={() => run(() => dismissGapAction(projectId, g.key))}>
                                        Dismiss
                                    </Button>
                                </div>
                            )}
                        </div>
                        {replying === g.key && g.fix.kind === "reply" && (
                            <div className="mt-3 flex flex-col gap-2">
                                <textarea
                                    aria-label="Reply"
                                    className="min-h-16 w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                                    maxLength={2000}
                                    value={reply}
                                    onChange={(e) => setReply(e.target.value)}
                                />
                                <div className="flex gap-2">
                                    <Button
                                        size="sm"
                                        isLoading={pending}
                                        onClick={() =>
                                            g.fix.kind === "reply" &&
                                            run(
                                                () => replyQuestionAction(g.fix.kind === "reply" ? g.fix.checkInId : "", projectId, reply),
                                                () => setReplying(null),
                                            )
                                        }
                                    >
                                        Send reply
                                    </Button>
                                    <Button size="sm" color="secondary" onClick={() => setReplying(null)}>
                                        Cancel
                                    </Button>
                                </div>
                            </div>
                        )}
                    </li>
                ))}
            </ul>
            {reassign && titles[reassign] && (
                <ReassignDialog
                    open
                    projectId={projectId}
                    items={[{ id: reassign, title: titles[reassign].title, ownerId: titles[reassign].ownerId }]}
                    assignees={assignees}
                    preview={preview}
                    onClose={() => setReassign(null)}
                    onDone={(text) => (setReassign(null), setNotice({ tone: "success", text }))}
                />
            )}
        </div>
    );
};
