"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { escalateAction, escalationDraftAction } from "@/app/(app)/governance-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { InlineSpinner } from "@/components/hourswise/states";
import type { EscalationDraft } from "@/server/services/governance-service";

const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };

/**
 * Escalate (M13.03): recipients preselected per governance and a message from a template, which the PM can edit.
 * For a client action it goes to client users; for a blocker inside the team, to Internal Leadership.
 */
export const EscalateDialog = ({
    target,
    onClose,
    onDone,
    preview = null,
}: {
    target: { actionId?: string; riskId?: string };
    onClose: () => void;
    onDone: (message: string) => void;
    /** Design gallery: a filled in draft, nothing is sent. */
    preview?: EscalationDraft | null;
}) => {
    const router = useRouter();
    const [draft, setDraft] = useState<EscalationDraft | null>(preview);
    const [to, setTo] = useState<Set<string>>(new Set(preview?.preselected ?? []));
    const [message, setMessage] = useState(preview?.message ?? "");
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const started = useRef(false);

    useEffect(() => {
        if (preview || started.current) return;
        started.current = true;
        start(async () => {
            const r = await escalationDraftAction(target).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            setDraft(r.draft);
            setTo(new Set(r.draft.preselected));
            setMessage(r.draft.message);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const send = () =>
        start(async () => {
            setError(null);
            if (preview) return setError("This is a preview. Nothing is sent.");
            const r = await escalateAction({ actionId: target.actionId ?? null, riskId: target.riskId ?? null, recipients: [...to], message }).catch(
                () => unreachable,
            );
            if (!r.ok) return setError(r.message);
            onDone(r.message ?? "Escalated.");
            router.refresh();
        });

    return (
        <Sheet
            open
            onClose={onClose}
            width="max-w-xl"
            title={draft ? `${draft.round > 1 ? "Escalate again" : "Escalate"}: ${draft.title}` : "Escalate"}
            description={
                draft
                    ? draft.kind === "client"
                        ? `${draft.ownerName}, ${draft.daysOverdue} working day${draft.daysOverdue === 1 ? "" : "s"} overdue${draft.blocks ? `, holding up ${draft.blocks}` : ""}. They get an email and see it in their portal.`
                        : `Blocked ${draft.daysOverdue} working day${draft.daysOverdue === 1 ? "" : "s"}. Internal Leadership get an email and a notification.`
                    : undefined
            }
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={pending && !!draft} isDisabled={!draft || !to.size || !message.trim()} onClick={send}>
                        Send escalation
                    </Button>
                </>
            }
        >
            {error && <FormAlert>{error}</FormAlert>}
            {!draft && !error && (
                <p className="flex items-center gap-2 text-sm text-tertiary">
                    <InlineSpinner /> Preparing the message…
                </p>
            )}
            {draft && (
                <>
                    <fieldset className="flex flex-col gap-2 text-sm">
                        <legend className="mb-1 font-medium text-secondary">Send to</legend>
                        {draft.choices.length === 0 && (
                            <p className="text-tertiary">
                                {draft.kind === "client"
                                    ? "No other client user can see this project. Invite a Client Executive first."
                                    : "No one has the Internal Leadership role."}
                            </p>
                        )}
                        {draft.choices.map((c) => (
                            <label key={c.userId} className="flex items-center gap-2 text-primary">
                                <input
                                    type="checkbox"
                                    checked={to.has(c.userId)}
                                    onChange={(e) =>
                                        setTo((x) => {
                                            const n = new Set(x);
                                            if (e.target.checked) n.add(c.userId);
                                            else n.delete(c.userId);
                                            return n;
                                        })
                                    }
                                />
                                {c.name}
                            </label>
                        ))}
                    </fieldset>
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Message</span>
                        <textarea
                            aria-label="Message"
                            rows={9}
                            maxLength={4000}
                            value={message}
                            onChange={(e) => setMessage(e.target.value)}
                            className="w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                        />
                        <span className="text-xs text-quaternary">Written from a template, not by AI. Edit anything before you send.</span>
                    </label>
                </>
            )}
        </Sheet>
    );
};
