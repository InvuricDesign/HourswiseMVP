"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DIGEST_AUDIENCES } from "@/server/domain/company";
import type { EscalationDraft } from "@/server/services/governance-service";
import { PURPOSES } from "@/server/services/governance-service";
import { requireWorkspace } from "@/server/session";

/**
 * Spec D Part 2 actions: project governance (M13.01), preview digest (M13.02), escalation (M13.03), stakeholders
 * (M13.04), messages (M13.05) and meetings (M13.06). Failures answer with a plain message; nothing typed is lost.
 */

export type Done = { ok: true; id?: string; message?: string } | { ok: false; message: string };
const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
const BAD = "Something in that request wasn't valid. Refresh and try again.";
const bad = { ok: false as const, message: BAD };
const refresh = () => revalidatePath("/", "layout");

/* ------------------------------ M13.01 ------------------------------ */

export async function saveGovernanceAction(projectId: string, override: unknown, planChanges: string | null): Promise<Done> {
    if (!uuid.safeParse(projectId).success) return bad;
    const plan = planChanges === null ? null : (["pm_decides", "change_request", "inform_only"] as const).find((p) => p === planChanges);
    if (plan === undefined) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.governance.save({ user, company }, projectId, override, plan);
    if (!r.ok) return { ok: false, message: r.error.message };
    const current = await services.projects.overview(projectId);
    if (current && current.project.planChanges !== plan) {
        const p = await services.projects.setPlanChanges(user, projectId, plan);
        if (!p.ok) return { ok: false, message: p.error.message };
    }
    refresh();
    return { ok: true, message: "Saved. Changes apply from the next digest or check." };
}

export async function previewDigestAction(
    projectId: string,
    audience: string,
    userId: string,
): Promise<{ ok: true; html: string; empty: boolean } | { ok: false; message: string }> {
    const a = DIGEST_AUDIENCES.find((x) => x === audience);
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(userId).success || !a) return { ok: false, message: bad.message };
    const { company, services } = await requireWorkspace();
    const r = await services.governance.preview(company, projectId, a, userId);
    return r.ok ? { ok: true, html: r.data.html, empty: r.data.digest.empty } : { ok: false, message: r.error.message };
}

/* ------------------------------ M13.03 ------------------------------ */

export async function escalationDraftAction(target: {
    actionId?: string;
    riskId?: string;
}): Promise<{ ok: true; draft: EscalationDraft } | { ok: false; message: string }> {
    if ((target.actionId && !uuid.safeParse(target.actionId).success) || (target.riskId && !uuid.safeParse(target.riskId).success))
        return { ok: false, message: bad.message };
    const { user, company, services } = await requireWorkspace();
    const r = await services.governance.escalationDraft({ user, company }, target);
    return r.ok ? { ok: true, draft: r.data } : { ok: false, message: r.error.message };
}

const escalateSchema = z.object({
    actionId: uuid.nullable().default(null),
    riskId: uuid.nullable().default(null),
    recipients: z.array(uuid).min(1, "Pick who to escalate to.").max(30),
    message: z.string().trim().min(1, "Write the message.").max(4000),
});

export async function escalateAction(input: unknown): Promise<Done> {
    const parsed = escalateSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? bad.message };
    const { user, company, services } = await requireWorkspace();
    const r = await services.governance.escalate({ user, company }, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, id: r.data.id, message: "Escalated. They get an email and see it in the portal." };
}

/* ------------------------------ M13.04 ------------------------------ */

export async function saveStakeholderAction(projectId: string, input: unknown, id: string | null): Promise<Done> {
    if (!uuid.safeParse(projectId).success || (id !== null && !uuid.safeParse(id).success)) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.governance.saveStakeholder({ user, company }, projectId, input, id);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, id: r.data.id, message: id ? "Saved." : "Added." };
}

export async function removeStakeholderAction(id: string): Promise<Done> {
    if (!uuid.safeParse(id).success) return bad;
    const { services } = await requireWorkspace();
    const r = await services.governance.removeStakeholder(id);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Removed." };
}

export async function setStakeholderNoteAction(projectId: string, userId: string, note: string): Promise<Done> {
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(userId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.governance.setNote({ user, company }, projectId, userId, note.trim() || null);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Saved." };
}

/* ------------------------------ M13.05 ------------------------------ */

const draftSchema = z.object({ purpose: z.enum(PURPOSES), tone: z.enum(["formal", "friendly"]), toClient: z.boolean(), useAi: z.boolean() });

export async function draftMessageAction(
    projectId: string,
    input: unknown,
): Promise<{ ok: true; subject: string; body: string; ai: boolean; note?: string } | { ok: false; message: string }> {
    const parsed = draftSchema.safeParse(input);
    if (!uuid.safeParse(projectId).success || !parsed.success) return { ok: false, message: bad.message };
    const { user, company, services } = await requireWorkspace();
    const r = await services.governance.draft({ user, company }, projectId, parsed.data);
    return r.ok ? { ok: true, ...r.data } : { ok: false, message: r.error.message };
}

export async function sendMessageAction(projectId: string, input: unknown): Promise<Done> {
    if (!uuid.safeParse(projectId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.governance.send({ user, company }, projectId, input);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    const words = {
        sent: "Sent. Replies go to your inbox.",
        logged: "Saved. Email is in test mode here, so it was recorded, not sent.",
        partly_failed: "Sent to some people; others failed. See the log.",
        failed: "Not sent.",
        recorded: "Logged.",
    };
    return { ok: true, id: r.data.id, message: words[r.data.delivery] };
}

/* ------------------------------ M13.06 ------------------------------ */

const slotsSchema = z.object({
    userIds: z.array(uuid).max(40),
    stakeholderIds: z.array(uuid).max(40),
    minutes: z.number().int().min(15).max(480),
    from: day,
    to: day,
});

export async function meetingSlotsAction(
    projectId: string,
    input: unknown,
): Promise<{ ok: true; slots: { start: number; end: number }[] } | { ok: false; message: string }> {
    const parsed = slotsSchema.safeParse(input);
    if (!uuid.safeParse(projectId).success || !parsed.success)
        return { ok: false, message: parsed.success ? bad.message : (parsed.error.issues[0]?.message ?? bad.message) };
    const { user, company, services } = await requireWorkspace();
    const r = await services.governance.slots({ user, company }, projectId, parsed.data);
    return r.ok ? { ok: true, slots: r.data.slots.map((s) => ({ start: s.start, end: s.end })) } : { ok: false, message: r.error.message };
}

const inviteSchema = slotsSchema.omit({ from: true, to: true }).extend({
    start: z.number().int(),
    title: z.string().trim().min(1, "Give the meeting a title.").max(200),
    agenda: z.string().max(4000).default(""),
});

export async function sendInviteAction(projectId: string, input: unknown): Promise<Done> {
    const parsed = inviteSchema.safeParse(input);
    if (!uuid.safeParse(projectId).success || !parsed.success)
        return { ok: false, message: parsed.success ? bad.message : (parsed.error.issues[0]?.message ?? bad.message) };
    const { user, company, services } = await requireWorkspace();
    const r = await services.governance.invite({ user, company }, projectId, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return {
        ok: true,
        id: r.data.logEntryId ?? undefined,
        message: r.data.failed
            ? `Invite sent to ${r.data.sent}; ${r.data.failed} failed. The meeting is in the log.`
            : `Invite sent to ${r.data.sent}. The meeting is in the log; add notes after it.`,
    };
}
