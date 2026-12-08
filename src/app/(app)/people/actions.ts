"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { WORKSPACE_COOKIE } from "@/lib/cookies";
import type { InviteResult } from "@/server/services/people-service";
import { requireWorkspace } from "@/server/session";

/** People page actions (Spec A, M03.01, M03.02, M03.07). The database checks every permission again. */

export type ActionResult = { ok: true; message?: string } | { ok: false; message: string; fieldErrors?: Record<string, string> };

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const answer = (r: { ok: true } | { ok: false; error: { message: string; fieldErrors?: Record<string, string> } }, message?: string): ActionResult =>
    r.ok ? { ok: true, message } : { ok: false, message: r.error.message, fieldErrors: r.error.fieldErrors };

async function projectNames(companyId: string) {
    const { services } = await requireWorkspace();
    return new Map((await services.projects.list(companyId)).map((p) => [p.id, p.name] as const));
}

export async function checkEmailsAction(text: string) {
    const { company, services, seesPeople } = await requireWorkspace();
    if (!seesPeople) return [];
    return services.people.checkEmails(company.id, String(text ?? "").slice(0, 20000));
}

export async function inviteInternalAction(
    input: unknown,
): Promise<{ ok: true; results: InviteResult[] } | { ok: false; message: string; fieldErrors?: Record<string, string> }> {
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.inviteInternal(user, company, input, await projectNames(company.id));
    revalidatePath("/people");
    return r.ok ? { ok: true, results: r.data } : { ok: false, message: r.error.message, fieldErrors: r.error.fieldErrors };
}

/** Resend (emails a fresh link) or Copy invite link (fresh link, no email). The old link stops working. */
export async function renewInviteAction(id: string, sendEmail: boolean): Promise<{ ok: true; link: string } | { ok: false; message: string }> {
    if (!isUuid(id)) return { ok: false, message: "We couldn't find that invite. Refresh and try again." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.renew(user, company, id, Boolean(sendEmail));
    revalidatePath("/people");
    return r.ok ? { ok: true, link: r.data.link } : { ok: false, message: r.error.message };
}

export async function revokeInviteAction(id: string): Promise<ActionResult> {
    if (!isUuid(id)) return { ok: false, message: "We couldn't find that invite. Refresh and try again." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.revoke(user, company, id);
    revalidatePath("/people");
    return answer(r, r.ok ? `Invite to ${r.data.email} revoked. The link no longer works.` : undefined);
}

export async function answerRequestAction(input: {
    id: string;
    approve: boolean;
    role?: string;
    projectRoles?: Record<string, "pm" | "member">;
    reason?: string;
    email?: string;
}): Promise<ActionResult> {
    if (!isUuid(input?.id)) return { ok: false, message: "We couldn't find that request. Refresh and try again." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.answerRequest(user, company, {
        id: input.id,
        approve: Boolean(input.approve),
        role: input.role as never,
        projectRoles: input.projectRoles,
        reason: input.reason,
        email: input.email,
    });
    revalidatePath("/people");
    return answer(r, input.approve ? "Approved. They're in the workspace now." : "Declined.");
}

export async function changeRoleAction(userId: string, role: string): Promise<ActionResult> {
    if (!isUuid(userId)) return { ok: false, message: "We couldn't find that person." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.changeRole(user, company, userId, role);
    revalidatePath("/people");
    return answer(r, "Role changed.");
}

export async function setActiveAction(userId: string, active: boolean): Promise<ActionResult> {
    if (!isUuid(userId)) return { ok: false, message: "We couldn't find that person." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.setActive(user, company, userId, Boolean(active));
    revalidatePath("/people");
    return answer(r, active ? "Reactivated. They can sign in to this workspace again." : "Deactivated. They can no longer reach this workspace.");
}

export async function footprintAction(userId: string) {
    if (!isUuid(userId)) return [];
    const { company, services } = await requireWorkspace();
    return services.people.footprint(company.id, userId);
}

export async function removeMemberAction(userId: string, newPms: Record<string, string>, newOwners: Record<string, string> = {}): Promise<ActionResult> {
    if (!isUuid(userId)) return { ok: false, message: "We couldn't find that person." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.remove(user, company, userId, newPms ?? {}, newOwners ?? {});
    revalidatePath("/people");
    if (!r.ok) return answer(r);
    const moved = r.data.tasksMoved;
    const left = r.data.tasksUnassigned;
    const tasks = [
        moved ? `${moved} open ${moved === 1 ? "task was" : "tasks were"} handed over` : null,
        left ? `${left} ${left === 1 ? "is" : "are"} now Unassigned and show in Needs your attention` : null,
    ].filter(Boolean);
    return { ok: true, message: `Removed. Their name stays on everything they did.${tasks.length ? ` ${tasks.join("; ")}.` : ""}` };
}

/** M03.07: leave a workspace yourself (not as its last Admin). */
export async function leaveWorkspaceAction(newPms: Record<string, string>): Promise<ActionResult> {
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.remove(user, company, user.id, newPms ?? {});
    if (!r.ok) return answer(r);
    (await cookies()).delete(WORKSPACE_COOKIE);
    revalidatePath("/", "layout");
    redirect("/start");
}
