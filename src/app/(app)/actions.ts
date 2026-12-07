"use server";

import { redirect } from "next/navigation";
import { services } from "@/server/container";

export async function signOutAction() {
    await (await services()).auth.signOut();
    redirect("/log-in");
}

/** The bell: mark one, several or all notifications as read. */
export async function markNotificationsReadAction(ids: string[] | "all") {
    const svc = await services();
    const companies = await svc.workspaces.listMine();
    if (!companies[0]) return;
    const clean = ids === "all" ? "all" : ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 100);
    await svc.notifications.markRead(companies[0].id, clean);
}
