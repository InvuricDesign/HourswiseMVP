"use server";

import { services } from "@/server/container";

/** Unsubscribe from digests, or subscribe again, from the link in a digest (Spec D M13.02). */
export async function setDigestsAction(token: string, subscribed: boolean): Promise<{ ok: boolean; message: string }> {
    if (typeof token !== "string" || token.length > 300) return { ok: false, message: "This link isn't valid." };
    return (await services()).digests.set(token, subscribed === true);
}
