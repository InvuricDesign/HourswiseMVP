"use server";

import { services } from "@/server/container";

/**
 * Answering a check-in from the email link (M08.03): no sign in. The link works only for that
 * person's check-in, until the end of their next working day, and can do nothing else.
 */
export async function submitCheckInByLinkAction(token: string, answer: unknown): Promise<{ ok: true; message?: string } | { ok: false; message: string }> {
    if (typeof token !== "string" || token.length < 20 || token.length > 100)
        return { ok: false, message: "This check-in has closed. Sign in to update your tasks." };
    const s = await services();
    const r = await s.checkIns.submitByLink(token, answer);
    if (!r.ok) return { ok: false, message: r.error.message };
    return { ok: true, message: r.data.first ? "Thanks. See you tomorrow." : "Your changes are saved." };
}
