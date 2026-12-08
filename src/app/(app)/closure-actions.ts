"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspace } from "@/server/session";

/** Spec D M17 actions: closure checklist, exceptions, summary, acceptance, handover, close and reopen. */

export type Done = { ok: true; message?: string } | { ok: false; message: string };
const uuid = z.string().uuid();
const bad: Done = { ok: false, message: "Something in that request wasn't valid. Refresh and try again." };
const refresh = () => revalidatePath("/", "layout");
const answer = (r: { ok: true } | { ok: false; error: { message: string } }, message: string): Done =>
    r.ok ? (refresh(), { ok: true, message }) : { ok: false, message: r.error.message };
const text = (max: number) => z.string().max(max).nullable();

export async function startClosureAction(projectId: string): Promise<Done> {
    if (!uuid.safeParse(projectId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.closure.start({ user, company }, projectId), "Closure started. Here is everything that must be true before closing.");
}

export async function addExceptionAction(projectId: string, input: unknown): Promise<Done> {
    const parsed = z
        .object({ itemKey: z.string().max(200), reason: z.string().max(2000), impact: z.string().max(2000), clientFacing: z.boolean() })
        .safeParse(input);
    if (!uuid.safeParse(projectId).success || !parsed.success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.closure.addException({ user, company }, projectId, parsed.data), "Accepted as an exception.");
}

export async function removeExceptionAction(id: string): Promise<Done> {
    if (!uuid.safeParse(id).success) return bad;
    const { services } = await requireWorkspace();
    return answer(await services.closure.removeException(id), "Exception removed.");
}

export type Verdict = { id: string; code: string; statement: string; verdict: "verified" | "not_shown"; evidence: string };
export async function verifyRequirementsAction(projectId: string): Promise<{ ok: true; verdicts: Verdict[] } | { ok: false; message: string }> {
    if (!uuid.safeParse(projectId).success) return { ok: false, message: "Something in that request wasn't valid. Refresh and try again." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.closure.verifyRequirements({ user, company }, projectId);
    return r.ok ? { ok: true, verdicts: r.data } : { ok: false, message: r.error.message };
}

export async function confirmRequirementAction(projectId: string, requirementId: string, verified: boolean): Promise<Done> {
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(requirementId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(
        await services.closure.confirmRequirement({ user, company }, projectId, requirementId, !!verified),
        verified ? "Marked verified." : "Left as delivered, not verified.",
    );
}

export async function draftClosureSummaryAction(projectId: string): Promise<Done> {
    if (!uuid.safeParse(projectId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.closure.draftSummary({ user, company }, projectId);
    return r.ok
        ? (refresh(), { ok: true, message: r.data.ai ? "AI drafted both summaries. Review each one." : "Drafted from the project's data. Review each one." })
        : { ok: false, message: r.error.message };
}

export async function saveClosureTextAction(projectId: string, field: string, value: string | null): Promise<Done> {
    const f = z.enum(["internal", "client", "lessons", "handover"]).safeParse(field);
    if (!uuid.safeParse(projectId).success || !f.success || !text(10000).safeParse(value).success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.closure.saveText({ user, company }, projectId, f.data, value), "Saved.");
}

export async function sendAcceptanceAction(projectId: string, input: unknown): Promise<Done> {
    const parsed = z.object({ recipients: z.array(uuid).max(20), approverId: uuid.nullable() }).safeParse(input);
    if (!uuid.safeParse(projectId).success || !parsed.success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.closure.sendAcceptance({ user, company }, projectId, parsed.data), "Sent for acceptance.");
}

export async function respondClosureAction(projectId: string, response: string, reason: string | null): Promise<Done> {
    const r = z.enum(["accepted", "rejected"]).safeParse(response);
    if (!uuid.safeParse(projectId).success || !r.success) return bad;
    const { services } = await requireWorkspace();
    return answer(
        await services.closure.respond(projectId, r.data, reason?.slice(0, 2000) ?? null),
        r.data === "accepted" ? "You accepted the project." : "Sent back with your reasons.",
    );
}

export async function draftHandoverAction(projectId: string): Promise<Done> {
    if (!uuid.safeParse(projectId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.closure.draftHandoverNotes({ user, company }, projectId);
    return r.ok
        ? (refresh(), { ok: true, message: r.data.ai ? "AI drafted the notes. Review them." : "Drafted from the project's data. Review them." })
        : { ok: false, message: r.error.message };
}

export async function sendHandoverAction(projectId: string, receiverId: string): Promise<Done> {
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(receiverId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.closure.sendHandover({ user, company }, projectId, receiverId), "Handover sent.");
}

export async function respondHandoverAction(projectId: string, response: string, question: string | null): Promise<Done> {
    const r = z.enum(["accepted", "question"]).safeParse(response);
    if (!uuid.safeParse(projectId).success || !r.success) return bad;
    const { services } = await requireWorkspace();
    return answer(
        await services.closure.respondHandover(projectId, r.data, question?.slice(0, 2000) ?? null),
        r.data === "accepted" ? "Handover accepted." : "Question sent to the PM.",
    );
}

export async function closeProjectAction(projectId: string, withoutAcceptance: string | null): Promise<Done> {
    if (!uuid.safeParse(projectId).success || !text(1000).safeParse(withoutAcceptance).success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.closure.close({ user, company }, projectId, withoutAcceptance), "The project is closed. Its record is kept, read only.");
}

export async function reopenProjectAction(projectId: string, reason: string): Promise<Done> {
    if (!uuid.safeParse(projectId).success || typeof reason !== "string") return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.closure.reopen({ user, company }, projectId, reason.slice(0, 1000)), "The project is open again and counts toward your plan.");
}
