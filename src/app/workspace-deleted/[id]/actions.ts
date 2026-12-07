"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { WORKSPACE_COOKIE } from "@/lib/cookies";
import { requireVerifiedUser } from "@/server/session";

/** M02.07.S2: any Admin restores a deleted workspace within 30 days; everyone gets access back. */
export async function restoreWorkspaceAction(companyId: string): Promise<{ ok: false; message: string } | undefined> {
    if (!/^[0-9a-f-]{36}$/i.test(companyId)) return { ok: false, message: "We couldn't find that workspace." };
    const { services } = await requireVerifiedUser();
    const restored = await services.admin.restoreWorkspace(companyId);
    if (!restored.ok) return { ok: false, message: restored.error.message };
    await services.workspaces.switchTo(companyId);
    (await cookies()).set(WORKSPACE_COOKIE, companyId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 400 * 24 * 3600,
    });
    revalidatePath("/", "layout");
    redirect("/home");
}
