"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { BOARD_COLUMNS, type SuggestedAction, type SuggestedDecision } from "@/server/domain/coordination";
import { requireWorkspace } from "@/server/session";

/**
 * Spec C Part 4 actions: the Decision and Meeting Log (M09.01), action items and meeting notes (M09.02), the
 * Priority Board (M09.04), coordination gaps (M09.05) and replies to check-in questions. Failures answer with a
 * plain message; nothing typed is lost on the screen.
 */

export type Done = { ok: true; id?: string; message?: string } | { ok: false; message: string };
const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
const bad: Done = { ok: false, message: "Something in that request wasn't valid. Refresh and try again." };
const first = (e: z.ZodError) => e.issues[0]?.message ?? bad.message;
const refresh = () => revalidatePath("/", "layout");

/* ------------------------------ Log ------------------------------ */

const attendee = z.object({ userId: uuid.nullable(), name: z.string().trim().min(1).max(200) });
const entrySchema = z.object({
    kind: z.enum(["meeting", "decision"]),
    title: z.string().trim().min(1, "Give it a title.").max(200, "Keep the title under 200 characters."),
    occurredOn: day,
    attendees: z.array(attendee).max(100).default([]),
    notes: z.string().max(50000).nullable().default(null),
    decidedBy: z.string().trim().max(200).nullable().default(null),
    decidedByUserId: uuid.nullable().default(null),
    context: z.string().max(4000).nullable().default(null),
    sourceDocumentId: uuid.nullable().default(null),
    sourceLink: z.string().trim().max(500).nullable().default(null),
    clientVisible: z.boolean().default(false),
    links: z
        .object({
            planItemIds: z.array(uuid).max(50),
            riskIds: z.array(uuid).max(50),
            documentIds: z.array(uuid).max(50),
            changeRequestIds: z.array(uuid).max(50).default([]),
        })
        .default({ planItemIds: [], riskIds: [], documentIds: [], changeRequestIds: [] }),
});

export async function addEntryAction(projectId: string, input: unknown): Promise<Done> {
    const parsed = entrySchema.safeParse(input);
    if (!uuid.safeParse(projectId).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    const d = parsed.data;
    const r = await services.coordination.addEntry({ user, company }, projectId, { ...d, meetingId: null, sourceLink: d.sourceLink || null });
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, id: r.data.id, message: d.kind === "decision" ? "Decision logged." : "Meeting logged." };
}

export async function updateEntryAction(entryId: string, input: unknown): Promise<Done> {
    const parsed = entrySchema.partial().safeParse(input);
    if (!uuid.safeParse(entryId).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    const r = await services.coordination.updateEntry({ user, company }, entryId, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Saved." };
}

export async function removeEntryAction(entryId: string): Promise<Done> {
    if (!uuid.safeParse(entryId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.coordination.removeEntry({ user, company }, entryId);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Deleted." };
}

/* ------------------------------ Meeting notes ------------------------------ */

export type ExtractAnswer =
    | { ok: true; actions: SuggestedAction[]; decisions: SuggestedDecision[]; dropped: number; notesText: string | null }
    | { ok: false; message: string; aiUnavailable?: boolean; notesText?: string | null };

/** Extract actions (AI) from pasted notes or an uploaded Word, PDF or text file. */
export async function extractNotesAction(projectId: string, form: FormData): Promise<ExtractAnswer> {
    if (!uuid.safeParse(projectId).success) return bad as ExtractAnswer;
    const notes = String(form.get("notes") ?? "").slice(0, 60000);
    const meetingDate = String(form.get("meetingDate") ?? "");
    if (!day.safeParse(meetingDate).success) return { ok: false, message: "Pick the meeting date first." };
    const { user, company, services } = await requireWorkspace();
    let file = null;
    const upload = form.get("file");
    if (upload instanceof File && upload.size > 0) {
        if (upload.size > 20 * 1024 * 1024) return { ok: false, message: "That file is over 20 MB. Paste the notes instead." };
        const read = await services.reader.fromBytes(upload.name, Buffer.from(await upload.arrayBuffer()));
        if (!read.ok) return { ok: false, message: read.reason };
        file = read.doc;
    }
    const r = await services.coordination.extract({ user, company }, projectId, { notes: notes.trim() || null, file, meetingDate });
    if (!r.ok)
        return {
            ok: false,
            message: r.error.message,
            aiUnavailable: r.error.code !== "invalid",
            notesText: notes.trim() || (file?.kind === "text" ? file.text : null),
        };
    return { ok: true, ...r.data };
}

const meetingSchema = z.object({
    title: z.string().trim().min(1, "Give the meeting a title.").max(200),
    occurredOn: day,
    attendees: z.array(attendee).max(100).default([]),
    notes: z.string().max(50000).nullable().default(null),
    clientVisible: z.boolean().default(false),
    decisions: z
        .array(z.object({ text: z.string().trim().min(1, "Write every decision, or remove it.").max(500), quote: z.string().max(1000).default("") }))
        .max(30)
        .default([]),
    actions: z
        .array(
            z.object({
                title: z.string().trim().min(1, "Give every action a title, or remove it.").max(300),
                ownerId: uuid.nullable().default(null),
                ownerName: z.string().trim().max(200).nullable().default(null),
                dueDate: day.nullable().default(null),
                quote: z.string().max(1000).default(""),
            }),
        )
        .max(40)
        .default([]),
});

export async function saveMeetingAction(projectId: string, input: unknown): Promise<Done> {
    const parsed = meetingSchema.safeParse(input);
    if (!uuid.safeParse(projectId).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    const r = await services.coordination.saveMeeting({ user, company }, projectId, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return {
        ok: true,
        id: r.data.id,
        message: `Meeting saved with ${r.data.decisions} decision${r.data.decisions === 1 ? "" : "s"} and ${r.data.actions} action${r.data.actions === 1 ? "" : "s"}. Owners were told.`,
    };
}

/* ------------------------------ Action items ------------------------------ */

const actionSchema = z.object({
    title: z.string().trim().min(1, "Give the action a title.").max(300),
    ownerId: uuid.nullable().default(null),
    ownerName: z.string().trim().max(200).nullable().default(null),
    dueDate: day.nullable().default(null),
    source: z.enum(["manual", "task", "risk", "check_in", "next_step"]).default("manual"),
    logEntryId: uuid.nullable().default(null),
    planItemId: uuid.nullable().default(null),
    riskId: uuid.nullable().default(null),
});

export async function addActionAction(projectId: string, input: unknown): Promise<Done> {
    const parsed = actionSchema.safeParse(input);
    if (!uuid.safeParse(projectId).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    const r = await services.coordination.addActions({ user, company }, projectId, [{ ...parsed.data, sourceQuote: null }]);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return {
        ok: true,
        id: r.data.ids[0],
        message: parsed.data.ownerId && parsed.data.ownerId !== user.id ? "Action added. The owner was told." : "Action added.",
    };
}

export async function updateActionAction(actionId: string, input: unknown): Promise<Done> {
    const parsed = actionSchema
        .pick({ title: true, ownerId: true, ownerName: true, dueDate: true })
        .partial()
        .extend({ status: z.enum(["open", "done", "cancelled"]).optional() })
        .safeParse(input);
    if (!uuid.safeParse(actionId).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    const r = await services.coordination.updateAction({ user, company }, actionId, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true };
}

export async function removeActionAction(actionId: string): Promise<Done> {
    if (!uuid.safeParse(actionId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.coordination.removeAction({ user, company }, actionId);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Action deleted." };
}

export async function actionToTaskAction(actionId: string, phaseId: string): Promise<Done> {
    if (!uuid.safeParse(actionId).success || !uuid.safeParse(phaseId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.coordination.actionToTask({ user, company }, actionId, phaseId);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, id: r.data.taskId, message: "Added to the plan as a task." };
}

/* ------------------------------ Board, gaps, replies ------------------------------ */

export async function moveCardAction(projectId: string, kind: "task" | "action", itemId: string, column: string, index: number): Promise<Done> {
    if (
        !uuid.safeParse(projectId).success ||
        !uuid.safeParse(itemId).success ||
        (kind !== "task" && kind !== "action") ||
        !BOARD_COLUMNS.includes(column as never) ||
        !Number.isInteger(index) ||
        index < 0 ||
        index > 1000
    )
        return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.coordination.move({ user, company }, projectId, { kind, id: itemId }, column as (typeof BOARD_COLUMNS)[number], index);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath(`/projects/${projectId}`, "layout");
    revalidatePath("/my-work");
    return { ok: true };
}

export async function dismissGapAction(projectId: string, key: string): Promise<Done> {
    if (!uuid.safeParse(projectId).success || typeof key !== "string" || !key || key.length > 200) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.coordination.dismiss({ user, company }, projectId, key);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Dismissed." };
}

export async function replyQuestionAction(checkInId: string, projectId: string, text: string): Promise<Done> {
    if (!uuid.safeParse(checkInId).success || !uuid.safeParse(projectId).success || typeof text !== "string") return bad;
    if (!text.trim()) return { ok: false, message: "Write a reply first." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.coordination.reply({ user, company }, checkInId, projectId, text.slice(0, 2000));
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Reply sent." };
}

/* ------------------------------ Client actions (Spec D M14) ------------------------------ */

const clientActionSchema = z.object({
    title: z.string().trim().min(1, "Give the action a title.").max(300, "Keep the title under 300 characters."),
    ownerId: uuid,
    kind: z.enum(["task", "upload", "information"]),
    details: z.string().max(4000).nullable().default(null),
    dueDate: day.nullable().default(null),
    questions: z.array(z.string().max(1000)).max(40).default([]),
});

export async function addClientActionAction(projectId: string, input: unknown, riskId: string | null = null): Promise<Done> {
    const parsed = clientActionSchema.safeParse(input);
    if (!uuid.safeParse(projectId).success || (riskId !== null && !uuid.safeParse(riskId).success)) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    const d = parsed.data;
    const payload = { ...d, questions: d.questions.filter((q) => q.trim()).map((text) => ({ gapId: null, text: text.trim() })) };
    const r = riskId
        ? await services.coordination.clientActionFromBlocker({ user, company }, projectId, riskId, payload)
        : await services.coordination.addClientAction({ user, company }, projectId, payload);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, id: r.data.id, message: "Sent to the client's portal." };
}

export async function confirmReceivedAction(actionId: string): Promise<Done> {
    if (!uuid.safeParse(actionId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.coordination.confirmReceived({ user, company }, actionId);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Confirmed. The client has been told." };
}

const questionsSchema = z.object({
    ownerId: uuid,
    dueDate: day.nullable().default(null),
    questions: z
        .array(z.object({ gapId: uuid, question: z.string().trim().min(1, "Write each question.").max(1000) }))
        .min(1, "Pick at least one question.")
        .max(40),
});

export async function sendQuestionsAction(projectId: string, input: unknown): Promise<Done> {
    const parsed = questionsSchema.safeParse(input);
    if (!uuid.safeParse(projectId).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    const r = await services.coordination.sendQuestions({ user, company }, projectId, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, id: r.data.id, message: "Questions sent to the client's portal." };
}

const baselineSendSchema = z.object({
    version: z.number().int().min(1),
    kind: z.enum(["acknowledge", "approve"]),
    summary: z.string().trim().min(1, "Write a short note for the client.").max(5000),
    recipients: z.array(uuid).min(1, "Pick at least one client user.").max(30),
    dueDate: day.nullable().default(null),
});

/** Send an approved plan version to the client to acknowledge or approve (M14.05, M07). */
export async function sendBaselineAction(projectId: string, input: unknown): Promise<Done> {
    const parsed = baselineSendSchema.safeParse(input);
    if (!uuid.safeParse(projectId).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    const d = parsed.data;
    const r = await services.coordination.sendBaseline({ user, company }, projectId, d);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: `Sent to ${r.data.sent} client user${r.data.sent === 1 ? "" : "s"}.` };
}
