"use client";

import { useState, useTransition } from "react";
import { setDigestsAction } from "@/app/digests/unsubscribe/[token]/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { HourswiseLogo } from "@/components/hourswise/logo";

/** Unsubscribe from digests (M13.02): one button, a clear result, and a way back. */
export const DigestUnsubscribe = ({ token, valid, preview = false }: { token: string; valid: boolean; preview?: boolean }) => {
    const [state, setState] = useState<"ask" | "off" | "on">("ask");
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const set = (subscribed: boolean) =>
        start(async () => {
            if (preview) return setMsg({ tone: "error", text: "This is a preview. Nothing is saved." });
            const r = await setDigestsAction(token, subscribed).catch(() => ({ ok: false, message: "We couldn't reach Hourswise. Try again." }));
            setMsg({ tone: r.ok ? "success" : "error", text: r.message });
            if (r.ok) setState(subscribed ? "on" : "off");
        });
    return (
        <div className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-secondary px-4 py-12">
            <div className="flex w-full max-w-md hw-rise flex-col gap-5 rounded-2xl border border-secondary bg-primary p-8 shadow-sm">
                <HourswiseLogo className="h-6 w-auto self-start" />
                <h1 className="font-display text-xl font-semibold text-primary">Digest emails</h1>
                {!valid ? (
                    <p className="text-md text-tertiary">This link isn't valid any more. Use the link at the bottom of your latest digest.</p>
                ) : (
                    <>
                        <p className="text-md text-tertiary">
                            {state === "off"
                                ? "You're unsubscribed from digests."
                                : "Stop getting the regular project digests from this workspace? Notifications about work assigned to you still arrive."}
                        </p>
                        {msg && <FormAlert tone={msg.tone}>{msg.text}</FormAlert>}
                        {state === "off" ? (
                            <Button color="secondary" isLoading={pending} onClick={() => set(true)}>
                                Subscribe again
                            </Button>
                        ) : (
                            <Button isLoading={pending} onClick={() => set(false)}>
                                Unsubscribe from digests
                            </Button>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};
