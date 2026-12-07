"use server";

import { revalidatePath } from "next/cache";
import { requirePortal } from "@/server/session";

/** M01.11: the portal welcome shows once per client user per vendor workspace. */
export async function finishPortalWelcomeAction() {
    const { membership, services } = await requirePortal();
    await services.workspaces.markWelcomed(membership.companyId);
    revalidatePath("/portal");
}
