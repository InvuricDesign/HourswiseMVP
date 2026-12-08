"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { todayIn } from "@/lib/time-zones";
import { requirePortal } from "@/server/session";

/**
 * Client portal actions (Spec A M01.11, Spec D M14). Every write goes through the portal functions in the
 * database, which check that this person may do it. Failures answer with a plain message; nothing typed is lost.
 */

export type PortalDone = { ok: true; message: string } | { ok: false; message: string };
const uuid = z.string().uuid();
const bad: PortalDone = { ok: false, message: "Something in that request wasn't valid. Refresh and try again." };
const refresh = () => revalidatePath("/portal", "layout");

/** M01.11: the portal welcome shows once per client user per vendor workspace. */
export async function finishPortalWelcomeAction() {
    const { membership, services } = await requirePortal();
    await services.workspaces.markWelcomed(membership.companyId);
    revalidatePath("/portal");
}

const respondSchema = z.object({
    response: z.enum(["approved", "acknowledged", "rejected"]),
    reason: z.string().max(2000).nullable().default(null),
});

/** Acknowledge, approve or reject (M14.05): a reason is required to reject. */
export async function respondAction(actionId: string, input: unknown): Promise<PortalDone> {
    const parsed = respondSchema.safeParse(input);
    if (!uuid.safeParse(actionId).success || !parsed.success) return bad;
    if (parsed.data.response === "rejected" && !parsed.data.reason?.trim()) return { ok: false, message: "Tell the team why, so they can change it." };
    const { services } = await requirePortal();
    const r = await services.portal.respond(actionId, parsed.data.response, parsed.data.reason);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return {
        ok: true,
        message:
            parsed.data.response === "rejected"
                ? "Sent. The team will revise it."
                : parsed.data.response === "approved"
                  ? "Approved. Thank you."
                  : "Acknowledged. Thank you.",
    };
}

/** Upload, Shared elsewhere, answers or Mark done (M14.03, M14.04). Files arrive in the form. */
export async function submitAction(actionId: string, form: FormData): Promise<PortalDone> {
    if (!uuid.safeParse(actionId).success) return bad;
    const { membership, services } = await requirePortal();
    const actions = await services.portal.home(membership.companyId, todayIn(null));
    const action = actions.actions.find((a) => a.id === actionId);
    if (!action) return { ok: false, message: "This request is already answered or no longer yours." };
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    const link = String(form.get("link") ?? "").trim();
    if (link && !/^https?:\/\/\S+$/i.test(link)) return { ok: false, message: "Use a full web address, starting with https://" };
    const answers = form.getAll("answer").map((a) => String(a).slice(0, 5000));
    if (action.kind === "information" && !answers.some((a) => a.trim())) return { ok: false, message: "Answer at least one question." };
    const r = await services.portal.submit(membership.companyId, action, {
        link: link || null,
        note: String(form.get("note") ?? "").slice(0, 4000) || null,
        answers: action.kind === "information" ? answers : null,
        files,
    });
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: r.data.waiting ? "Sent. The team will confirm they have it." : "Marked done. Thank you." };
}

export async function reassignAction(actionId: string, to: string): Promise<PortalDone> {
    if (!uuid.safeParse(actionId).success || !uuid.safeParse(to).success) return bad;
    const { services } = await requirePortal();
    const r = await services.portal.reassign(actionId, to);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Reassigned. They have been told." };
}

/** Add a note after an escalation (M13.03), for example "Following up today". The PM is told. */
export async function addNoteAction(actionId: string, note: string): Promise<PortalDone> {
    if (!uuid.safeParse(actionId).success || typeof note !== "string") return bad;
    const { services } = await requirePortal();
    const r = await services.portal.addNote(actionId, note);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Note sent to the team." };
}

/** Request a change (M14.08): reaches the PM as a captured change request. */
export async function requestChangeAction(projectId: string, form: FormData): Promise<PortalDone> {
    if (!uuid.safeParse(projectId).success) return bad;
    const { membership, services } = await requirePortal();
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    const r = await services.portal.requestChange(
        membership.companyId,
        projectId,
        { title: String(form.get("title") ?? ""), why: String(form.get("why") ?? "") || null, urgency: String(form.get("urgency") ?? "normal") },
        files,
    );
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Sent to the project manager. You'll see it under Changes." };
}

/** Away dates and a backup approver (M14.05). */
export async function setAwayAction(input: unknown): Promise<PortalDone> {
    const { membership, services } = await requirePortal();
    const r = await services.portal.setAway(membership.companyId, input);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: input ? "Saved. Requests for your approval also go to your backup while you're away." : "Away dates cleared." };
}

/** A short lived link to a document the client can see. */
export async function openDocumentAction(documentId: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
    if (!uuid.safeParse(documentId).success) return { ok: false, message: bad.message };
    const { services } = await requirePortal();
    const r = await services.portal.documentLink(documentId);
    return r.ok ? { ok: true, url: r.data } : { ok: false, message: r.error.message };
}

/* ------------------------------ Demos and defects (Spec D M16) ------------------------------ */

/** Feedback on a demo shared with this client user (M16.03). */
export async function demoFeedbackAction(demoId: string, body: string): Promise<PortalDone> {
    if (!uuid.safeParse(demoId).success || typeof body !== "string") return bad;
    const { services } = await requirePortal();
    const r = await services.portalQuality.feedback(demoId, body);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Thanks. The team has your feedback." };
}

const clientDefectSchema = z.object({
    title: z.string().trim().min(1, "Say what is wrong in a few words.").max(200, "Keep the title under 200 characters."),
    steps: z.string().trim().max(4000).nullable().default(null),
    expected: z.string().trim().max(2000).nullable().default(null),
    actual: z.string().trim().max(2000).nullable().default(null),
    severity: z.enum(["critical", "high", "medium", "low"]).default("medium"),
    demoId: uuid.nullable().default(null),
    signOffId: uuid.nullable().default(null),
});

/** Report a defect from a demo or a sign off request (M16.01): it reaches the PM as New from client. */
export async function reportClientDefectAction(projectId: string, input: unknown): Promise<PortalDone> {
    const parsed = clientDefectSchema.safeParse(input);
    if (!uuid.safeParse(projectId).success) return bad;
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? bad.message };
    const { services } = await requirePortal();
    const d = parsed.data;
    const r = await services.portalQuality.reportDefect(projectId, { ...d, steps: d.steps || null, expected: d.expected || null, actual: d.actual || null });
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Defect sent. The team sees it now and you can follow it below." };
}

/** A short lived link to a demo video shared with this client user. */
export async function demoVideoAction(projectId: string, demoId: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(demoId).success) return { ok: false, message: bad.message };
    const { services } = await requirePortal();
    const r = await services.portalQuality.demoLink(projectId, demoId);
    return r.ok ? { ok: true, url: r.data } : { ok: false, message: r.error.message };
}

/** Accept a handover, or ask the PM a question about it (Spec D M17.05). */
export async function respondHandoverPortalAction(projectId: string, response: "accepted" | "question", question: string | null): Promise<PortalDone> {
    if (!uuid.safeParse(projectId).success || !["accepted", "question"].includes(response) || (question ?? "").length > 2000) return bad;
    if (response === "question" && !question?.trim()) return { ok: false, message: "Write your question first." };
    const { services } = await requirePortal();
    const r = await services.closure.respondHandover(projectId, response, question?.trim() || null);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: response === "accepted" ? "Handover accepted. Thank you." : "Sent. The PM will answer." };
}
