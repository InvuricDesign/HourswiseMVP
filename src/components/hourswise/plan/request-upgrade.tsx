"use client";

import { useState, useTransition } from "react";
import { Rocket01 } from "@untitledui/icons";
import { requestUpgradeAction } from "@/app/(app)/billing-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";

const area = "w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";

type Outcome = { ok: boolean; message: string } | null;

/** The Request an upgrade sheet, opened by a button or the Help menu. */
export const UpgradeSheet = ({
    open,
    onClose,
    limitKey = null,
    preview = false,
}: {
    open: boolean;
    onClose: () => void;
    limitKey?: string | null;
    preview?: boolean;
}) => {
    const [note, setNote] = useState("");
    const [busy, start] = useTransition();
    const [outcome, setOutcome] = useState<Outcome>(null);
    if (!open) return null;
    const close = () => (setOutcome(null), onClose());
    const send = () =>
        start(async () => {
            if (preview) return setOutcome({ ok: true, message: "Preview only: nothing is sent." });
            const r = await requestUpgradeAction(limitKey, note.trim() || null).catch(() => ({
                ok: false,
                message: "We couldn't reach Hourswise. Try again.",
            }));
            setOutcome(r);
            if (r.ok) setNote("");
        });
    return (
        <Sheet
            open
            onClose={close}
            title="Request an upgrade"
            description="The Hourswise team gets your request with your workspace's current usage, and replies by email."
            actions={
                outcome?.ok ? (
                    <Button onClick={close}>Done</Button>
                ) : (
                    <>
                        <Button color="secondary" onClick={close}>
                            Cancel
                        </Button>
                        <Button isLoading={busy} onClick={send}>
                            Send request
                        </Button>
                    </>
                )
            }
        >
            {outcome && <FormAlert tone={outcome.ok ? "success" : "error"}>{outcome.message}</FormAlert>}
            {!outcome?.ok && (
                <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                    Anything we should know? (optional)
                    <textarea
                        className={area}
                        rows={4}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="For example, we are taking on three more clients next month."
                    />
                </label>
            )}
        </Sheet>
    );
};

/**
 * Request an upgrade (Spec D M19.03): before payments exist, the request goes to the Hourswise team with the
 * workspace's usage, and the person is told someone will be in touch. Admins and PMs only.
 */
export const RequestUpgrade = ({
    limitKey = null,
    label = "Request an upgrade",
    size = "sm",
    color = "secondary",
    preview = false,
}: {
    limitKey?: string | null;
    label?: string;
    size?: "sm" | "md";
    color?: "primary" | "secondary";
    preview?: boolean;
}) => {
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button size={size} color={color} iconLeading={Rocket01} onClick={() => setOpen(true)}>
                {label}
            </Button>
            <UpgradeSheet open={open} onClose={() => setOpen(false)} limitKey={limitKey} preview={preview} />
        </>
    );
};
