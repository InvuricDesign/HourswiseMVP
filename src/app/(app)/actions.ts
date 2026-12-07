"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { WORKSPACE_COOKIE } from "@/lib/cookies";
import { services } from "@/server/container";
import { requireWorkspace } from "@/server/session";

const isUuid = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);

export async function signOutAction() {
    await (await services()).auth.signOut();
    (await cookies()).delete(WORKSPACE_COOKIE);
    redirect("/log-in");
}

/** The bell: mark one, several or all notifications as read, in the current workspace. */
export async function markNotificationsReadAction(ids: string[] | "all") {
    const { company, services: svc } = await requireWorkspace();
    const clean = ids === "all" ? "all" : ids.filter(isUuid).slice(0, 100);
    await svc.notifications.markRead(company.id, clean);
}

/** M01.03.S3: open another workspace or client portal, and remember it for next sign in. */
export async function switchWorkspaceAction(companyId: string) {
    if (!isUuid(companyId)) return;
    const svc = await services();
    const switched = await svc.workspaces.switchTo(companyId);
    if (!switched.ok) {
        if (switched.error.code === "deleted") redirect(`/workspace-deleted/${companyId}`);
        return;
    }
    (await cookies()).set(WORKSPACE_COOKIE, companyId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 400 * 24 * 3600,
    });
    revalidatePath("/", "layout");
    redirect(switched.data.kind === "client" ? "/portal" : "/home");
}

/** M01.07: the "You've joined" card is shown once; dismissing it remembers that. */
export async function dismissWelcomeAction() {
    const { company, services: svc } = await requireWorkspace();
    await svc.workspaces.markWelcomed(company.id);
    revalidatePath("/home");
}
