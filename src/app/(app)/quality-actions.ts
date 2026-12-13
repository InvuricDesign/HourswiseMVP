"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DEFECT_STATUSES, SEVERITIES } from "@/server/domain/quality";
import { requireWorkspace } from "@/server/session";

/**
 * Spec D M16 actions: defects, evidence for Done, test plans, demos and UAT sign off. Failures answer with a
 * plain message; nothing typed is lost on the screen.
 */

export type Done = { ok: true; id?: string; message?: string } | { ok: false; message: string };
const uuid = z.string().uuid();
const bad: Done = { ok: false, message: "Something in that request wasn't valid. Refresh and try again." };
const first = (e: z.ZodError) => e.issues[0]?.message ?? bad.message;
const refresh = () => revalidatePath("/", "layout");
const text = (max: number) => z.string().trim().max(max).nullable().default(null);
const answer = (r: { ok: true; data?: unknown } | { ok: false; error: { message: string } }, message: string, id?: string): Done =>
    r.ok ? (refresh(), { ok: true, message, id }) : { ok: false, message: r.error.message };

/* ------------------------------ Defects ------------------------------ */

const defectSchema = z.object({
    title: z.string().trim().min(1, "Give the defect a title.").max(200, "Keep the title under 200 characters."),
    steps: text(4000),
    expected: text(2000),
    actual: text(2000),
    severity: z.enum(SEVERITIES, { message: "Choose a severity." }),
    planItemId: uuid.nullable().default(null),
    requirementId: uuid.nullable().default(null),
    ownerId: uuid.nullable().default(null),
});

export async function reportDefectAction(projectId: string, input: unknown): Promise<Done> {
    const parsed = defectSchema.safeParse(input);
    if (!uuid.safeParse(projectId).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    const r = await services.quality.reportDefect({ user, company }, projectId, parsed.data);
    return answer(r, "Defect logged.", r.ok ? r.data.id : undefined);
}

export async function updateDefectAction(id: string, input: unknown): Promise<Done> {
    const parsed = defectSchema.partial().safeParse(input);
    if (!uuid.safeParse(id).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    const patch = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => k in (input as object)));
    return answer(await services.quality.updateDefect({ user, company }, id, patch), "Saved.");
}

export async function moveDefectAction(projectId: string, id: string, to: string, reason: string | null): Promise<Done> {
    const status = z.enum(DEFECT_STATUSES).safeParse(to);
    if (!uuid.safeParse(id).success || !uuid.safeParse(projectId).success || !status.success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.quality.moveDefect({ user, company }, id, status.data, reason?.slice(0, 1000) ?? null), "Status changed.");
}

export async function attachToDefectAction(id: string, form: FormData): Promise<Done> {
    const file = form.get("file");
    if (!uuid.safeParse(id).success || !(file instanceof File)) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.quality.attachToDefect({ user, company }, id, file), "File attached.");
}

export async function defectFileLinkAction(id: string, path: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
    if (!uuid.safeParse(id).success) return bad as { ok: false; message: string };
    const { services } = await requireWorkspace();
    const r = await services.quality.defectFileLink(id, path);
    return r.ok ? { ok: true, url: r.data } : { ok: false, message: r.error.message };
}

/* ------------------------------ Evidence ------------------------------ */

export async function addEvidenceAction(projectId: string, form: FormData): Promise<Done> {
    const kind = z.enum(["file", "link", "test_run", "demo"]).safeParse(form.get("kind"));
    const item = uuid.safeParse(form.get("planItemId"));
    if (!uuid.safeParse(projectId).success || !kind.success || !item.success) return bad;
    const file = form.get("file");
    const str = (k: string) => (typeof form.get(k) === "string" ? (form.get(k) as string) : null);
    const { user, company, services } = await requireWorkspace();
    const r = await services.quality.addEvidence({ user, company }, projectId, {
        planItemId: item.data,
        kind: kind.data,
        file: file instanceof File && file.size > 0 ? file : null,
        link: str("link"),
        testRunId: str("testRunId") || null,
        demoId: str("demoId") || null,
        note: str("note")?.slice(0, 2000) ?? null,
    });
    return answer(r, "Evidence added.");
}

export async function reviewEvidenceAction(projectId: string, id: string, verdict: "verified" | "sent_back", comment: string | null): Promise<Done> {
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(id).success || !["verified", "sent_back"].includes(verdict)) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.quality.reviewEvidence({ user, company }, projectId, id, verdict, comment?.slice(0, 1000) ?? null);
    return answer(r, verdict === "verified" ? "Evidence verified." : "Sent back with your comment.");
}

export async function removeEvidenceAction(id: string): Promise<Done> {
    if (!uuid.safeParse(id).success) return bad;
    const { services } = await requireWorkspace();
    return answer(await services.quality.removeEvidence(id), "Evidence removed.");
}

export async function evidenceFileLinkAction(projectId: string, id: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(id).success) return bad as { ok: false; message: string };
    const { services } = await requireWorkspace();
    const r = await services.quality.evidenceFileLink(projectId, id);
    return r.ok ? { ok: true, url: r.data } : { ok: false, message: r.error.message };
}

export async function setEvidenceRuleAction(projectId: string, rule: string): Promise<Done> {
    const parsed = z.enum(["off", "deliverables", "all"]).safeParse(rule);
    if (!uuid.safeParse(projectId).success || !parsed.success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.quality.setRule({ user, company }, projectId, parsed.data), "Evidence rule saved.");
}

/* ------------------------------ Test plans ------------------------------ */

const caseSchema = z.object({
    title: z.string().trim().min(1, "Give the test case a title.").max(300, "Keep the title under 300 characters."),
    steps: text(4000),
    expected: text(2000),
    requirementId: uuid.nullable().default(null),
});

export async function addCaseAction(projectId: string, planItemId: string, input: unknown): Promise<Done> {
    const parsed = caseSchema.safeParse(input);
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(planItemId).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    return answer(await services.quality.addCase({ user, company }, projectId, { ...parsed.data, planItemId }), "Test case added.");
}

// No defaults on an edit: a field that isn't sent stays as it is (caseSchema's default would unlink the requirement).
const caseEditSchema = z.object({
    title: caseSchema.shape.title.optional(),
    steps: z.string().trim().max(4000).nullable().optional(),
    expected: z.string().trim().max(2000).nullable().optional(),
    requirementId: uuid.nullable().optional(),
});

export async function updateCaseAction(id: string, input: unknown): Promise<Done> {
    const parsed = caseEditSchema.safeParse(input);
    if (!uuid.safeParse(id).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { services } = await requireWorkspace();
    return answer(await services.quality.updateCase(id, parsed.data), "Saved.");
}

export async function removeCaseAction(id: string): Promise<Done> {
    if (!uuid.safeParse(id).success) return bad;
    const { services } = await requireWorkspace();
    return answer(await services.quality.removeCase(id), "Test case removed.");
}

export type DraftCase = { title: string; steps: string | null; expected: string | null; requirementId: string; requirementCode: string };

export async function draftCasesAction(
    projectId: string,
    planItemId: string,
): Promise<{ ok: true; cases: DraftCase[] } | { ok: false; message: string; code?: string }> {
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(planItemId).success) return bad as { ok: false; message: string };
    const { user, company, services } = await requireWorkspace();
    const r = await services.quality.draftCases({ user, company }, projectId, planItemId);
    return r.ok ? { ok: true, cases: r.data.cases } : { ok: false, message: r.error.message, code: r.error.code };
}

export async function keepCasesAction(projectId: string, planItemId: string, cases: unknown): Promise<Done> {
    const parsed = z
        .array(caseSchema.extend({ requirementId: uuid }))
        .max(60)
        .safeParse(cases);
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(planItemId).success || !parsed.success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.quality.keepCases({ user, company }, projectId, planItemId, parsed.data), "Test cases added.");
}

export async function recordRunAction(projectId: string, planItemId: string, results: unknown): Promise<Done> {
    const parsed = z
        .array(z.object({ caseId: uuid, result: z.enum(["pass", "fail", "blocked"]), note: text(1000) }))
        .min(1)
        .max(500)
        .safeParse(results);
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(planItemId).success || !parsed.success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.quality.recordRun({ user, company }, projectId, planItemId, parsed.data);
    return answer(r, "Test run recorded.", r.ok ? r.data.id : undefined);
}

export async function defectFromResultAction(projectId: string, resultId: string, severity: string): Promise<Done> {
    const sev = z.enum(SEVERITIES).safeParse(severity);
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(resultId).success || !sev.success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.quality.defectFromResult({ user, company }, projectId, resultId, sev.data);
    return answer(r, "Defect created from the failed case.", r.ok ? r.data.id : undefined);
}

/* ------------------------------ Demos ------------------------------ */

export async function addDemoAction(projectId: string, form: FormData): Promise<Done> {
    if (!uuid.safeParse(projectId).success) return bad;
    const str = (k: string) => (typeof form.get(k) === "string" ? (form.get(k) as string).trim() : "");
    const shared = z
        .array(uuid)
        .max(50)
        .safeParse(JSON.parse(str("sharedWith") || "[]"));
    const item = str("planItemId");
    if (!shared.success || (item && !uuid.safeParse(item).success)) return bad;
    const file = form.get("file");
    const { user, company, services } = await requireWorkspace();
    const r = await services.quality.addDemo({ user, company }, projectId, {
        planItemId: item || null,
        title: str("title").slice(0, 200),
        link: str("link") || null,
        file: file instanceof File && file.size > 0 ? file : null,
        notes: str("notes").slice(0, 4000) || null,
        sharedWith: shared.data,
    });
    return answer(r, shared.data.length ? "Demo shared with the client." : "Demo saved.");
}

export async function shareDemoAction(projectId: string, id: string, sharedWith: string[]): Promise<Done> {
    const parsed = z.array(uuid).max(50).safeParse(sharedWith);
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(id).success || !parsed.success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.quality.shareDemo({ user, company }, projectId, id, parsed.data), "Sharing updated.");
}

export async function removeDemoAction(id: string): Promise<Done> {
    if (!uuid.safeParse(id).success) return bad;
    const { services } = await requireWorkspace();
    return answer(await services.quality.removeDemo(id), "Demo removed.");
}

export async function demoFileLinkAction(projectId: string, id: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(id).success) return bad as { ok: false; message: string };
    const { services } = await requireWorkspace();
    const r = await services.quality.demoFileLink(projectId, id);
    return r.ok ? { ok: true, url: r.data } : { ok: false, message: r.error.message };
}

export async function handleFeedbackAction(projectId: string, feedbackId: string, outcome: string, severity: string | null): Promise<Done> {
    const o = z.enum(["noted", "defect", "change_request"]).safeParse(outcome);
    const sev = severity ? z.enum(SEVERITIES).safeParse(severity) : null;
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(feedbackId).success || !o.success || (sev && !sev.success)) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.quality.handleFeedback({ user, company }, projectId, feedbackId, o.data, sev?.success ? sev.data : undefined);
    return answer(r, o.data === "defect" ? "Defect created." : o.data === "change_request" ? "Change request captured." : "Marked noted.");
}

/* ------------------------------ UAT sign off ------------------------------ */

export async function signOffPreviewAction(projectId: string, itemIds: string[]) {
    const parsed = z.array(uuid).min(1).max(50).safeParse(itemIds);
    if (!uuid.safeParse(projectId).success || !parsed.success) return { ok: false as const, message: "Pick the deliverables to sign off." };
    const { services } = await requireWorkspace();
    const r = await services.quality.signOffPreview(projectId, parsed.data);
    return r.ok ? { ok: true as const, ...r.data } : { ok: false as const, message: r.error.message };
}

export async function sendSignOffAction(projectId: string, input: unknown): Promise<Done> {
    const parsed = z
        .object({
            itemIds: z.array(uuid).min(1, "Pick the deliverables to sign off.").max(50),
            recipients: z.array(uuid).min(1, "Pick a client Approver.").max(20),
            dueDate: z
                .string()
                .regex(/^\d{4}-\d{2}-\d{2}$/)
                .nullable()
                .default(null),
        })
        .safeParse(input);
    if (!uuid.safeParse(projectId).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    return answer(await services.quality.sendSignOff({ user, company }, projectId, parsed.data), "Sent for sign off.");
}

export async function defectFromRejectionAction(projectId: string, signOffId: string): Promise<Done> {
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(signOffId).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.quality.defectFromRejection({ user, company }, projectId, signOffId);
    return answer(r, "Defect created from the rejection.", r.ok ? r.data.id : undefined);
}
