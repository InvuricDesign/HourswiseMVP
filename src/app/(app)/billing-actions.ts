"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { LIMIT_KEYS } from "@/server/domain/limits";
import { requireVerifiedUser, requireWorkspace } from "@/server/session";

/** Spec D M19 actions: Request an upgrade (Admins and PMs) and the Hourswise team's plan changes. */

export type Done = { ok: true; message: string } | { ok: false; message: string };
const bad: Done = { ok: false, message: "Something in that request wasn't valid. Refresh and try again." };

export async function requestUpgradeAction(limitKey: string | null, note: string | null): Promise<Done> {
    const parsed = z.object({ limitKey: z.enum(LIMIT_KEYS).nullable(), note: z.string().max(2000).nullable() }).safeParse({ limitKey, note });
    if (!parsed.success) return bad;
    const { user, company, isPm, services } = await requireWorkspace();
    if (company.role !== "admin" && !isPm) return { ok: false, message: "Ask your workspace Admin or a PM to request an upgrade." };
    const r = await services.billing.requestUpgrade({ user, company }, parsed.data.limitKey, parsed.data.note);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/settings");
    return { ok: true, message: r.data.message };
}

const overrideValue = z.union([z.number().min(0).max(1_000_000), z.null()]);
export async function staffSetPlanAction(companyId: string, input: unknown): Promise<Done> {
    const parsed = z
        .object({ planKey: z.string().min(1).max(60), overrides: z.record(z.enum(LIMIT_KEYS), overrideValue), reason: z.string().max(1000) })
        .safeParse(input);
    if (!z.string().uuid().safeParse(companyId).success || !parsed.success) return bad;
    const { services } = await requireVerifiedUser();
    const r = await services.billing.setPlan(companyId, parsed.data.planKey, parsed.data.overrides, parsed.data.reason);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath("/hourswise-admin");
    return { ok: true, message: "Plan saved and logged." };
}
