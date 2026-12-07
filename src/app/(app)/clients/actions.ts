"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/server/session";

/** Client organisations and client users (Spec A, M03.03 to M03.05). The database checks every permission again. */

export type ClientActionResult =
    { ok: true; id?: string; message?: string; link?: string } | { ok: false; code?: string; message: string; fieldErrors?: Record<string, string> };

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

export async function createClientAction(input: unknown, confirmedNew = false): Promise<ClientActionResult> {
    const { user, company, services } = await requireWorkspace();
    const r = await services.clients.create(user, company, input, Boolean(confirmedNew));
    if (!r.ok) return { ok: false, code: r.error.code, message: r.error.message, fieldErrors: r.error.fieldErrors };
    revalidatePath("/clients");
    return { ok: true, id: r.data.id };
}

export async function updateClientAction(id: string, input: unknown): Promise<ClientActionResult> {
    if (!isUuid(id)) return { ok: false, message: "We couldn't find that client." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.clients.update(user, company, id, input);
    revalidatePath(`/clients/${id}`);
    return r.ok ? { ok: true, message: "Saved." } : { ok: false, code: r.error.code, message: r.error.message, fieldErrors: r.error.fieldErrors };
}

export async function uploadClientLogoAction(id: string, form: FormData): Promise<ClientActionResult> {
    if (!isUuid(id)) return { ok: false, message: "We couldn't find that client." };
    const { user, company, services } = await requireWorkspace();
    const file = form.get("logo");
    const r = await services.clients.uploadLogo(user, company, id, file instanceof File ? file : null);
    revalidatePath(`/clients/${id}`);
    return r.ok ? { ok: true, message: "Logo saved." } : { ok: false, message: r.error.message };
}

export async function archiveClientAction(id: string, archived: boolean): Promise<ClientActionResult> {
    if (!isUuid(id)) return { ok: false, message: "We couldn't find that client." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.clients.setArchived(user, company, id, Boolean(archived));
    revalidatePath(`/clients/${id}`);
    revalidatePath("/clients");
    return r.ok ? { ok: true, message: archived ? "Archived. Its people no longer reach the portal." : "Restored." } : { ok: false, message: r.error.message };
}

/** Invite a client user. A different email domain comes back as a warning first; sending again with acknowledged = true goes ahead. */
export async function inviteClientUserAction(input: unknown, acknowledgedDomain = false): Promise<ClientActionResult> {
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.inviteClient(user, company, input, Boolean(acknowledgedDomain));
    const clientId = (input as { clientId?: string })?.clientId;
    if (isUuid(clientId)) revalidatePath(`/clients/${clientId}`);
    if (!r.ok) return { ok: false, code: r.error.code, message: r.error.message, fieldErrors: r.error.fieldErrors };
    return { ok: true, message: r.data.message, link: r.data.link };
}

export async function setClientPersonAction(
    clientId: string,
    membershipId: string,
    change: { role?: "executive" | "project_member"; approver?: boolean },
): Promise<ClientActionResult> {
    if (!isUuid(membershipId)) return { ok: false, message: "We couldn't find that person." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.setClientPerson(user, company, membershipId, change ?? {});
    if (isUuid(clientId)) revalidatePath(`/clients/${clientId}`);
    return r.ok ? { ok: true, message: "Saved." } : { ok: false, message: r.error.message };
}

export async function removeClientPersonAction(clientId: string, membershipId: string): Promise<ClientActionResult> {
    if (!isUuid(membershipId)) return { ok: false, message: "We couldn't find that person." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.removeClientPerson(user, company, membershipId);
    if (isUuid(clientId)) revalidatePath(`/clients/${clientId}`);
    return r.ok ? { ok: true, message: "Removed. Their portal access has ended." } : { ok: false, message: r.error.message };
}

export async function renewClientInviteAction(clientId: string, inviteId: string, sendEmail: boolean): Promise<ClientActionResult> {
    if (!isUuid(inviteId)) return { ok: false, message: "We couldn't find that invite." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.renew(user, company, inviteId, Boolean(sendEmail));
    if (isUuid(clientId)) revalidatePath(`/clients/${clientId}`);
    return r.ok
        ? {
              ok: true,
              link: r.data.link,
              message: sendEmail ? `A fresh invite went to ${r.data.email}.` : "A fresh link is ready to copy. The old one no longer works.",
          }
        : { ok: false, message: r.error.message };
}

export async function revokeClientInviteAction(clientId: string, inviteId: string): Promise<ClientActionResult> {
    if (!isUuid(inviteId)) return { ok: false, message: "We couldn't find that invite." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.revoke(user, company, inviteId);
    if (isUuid(clientId)) revalidatePath(`/clients/${clientId}`);
    return r.ok ? { ok: true, message: `Invite to ${r.data.email} revoked.` } : { ok: false, message: r.error.message };
}
