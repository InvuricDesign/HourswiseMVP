"use server";

import { revalidatePath } from "next/cache";
import { type DocType, type Gap, type PartValue, type Priority, SUMMARY_PARTS, type SummaryPart, isDocType } from "@/server/domain/documents";
import type { UploadOutcome } from "@/server/services/document-service";
import { requireWorkspace } from "@/server/session";

/** Server actions for Documents and Requirements (Spec B, M06). Every one answers; none throws to the screen. */

type Done = { ok: true } | { ok: false; message: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const done = (projectId: string, r: { ok: boolean; error?: { message: string } }): Done => {
    if (r.ok) revalidatePath(`/projects/${projectId}`, "layout");
    return r.ok ? { ok: true } : { ok: false, message: r.error?.message ?? "Something went wrong. Try again." };
};
const bad: Done = { ok: false, message: "That didn't look right. Refresh and try again." };

/* ---------------------------------- Files ---------------------------------- */

type UploadResult = { ok: true; outcome: UploadOutcome } | { ok: false; message: string };

/** One file per call, so each shows its own progress and Retry (M06.01). */
export async function uploadDocumentAction(projectId: string, form: FormData): Promise<UploadResult> {
    if (!UUID.test(projectId)) return { ok: false, message: "This project no longer exists." };
    const { user, company, services } = await requireWorkspace();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose a file." };
    const type = String(form.get("docType") ?? "");
    const asVersionOf = String(form.get("asVersionOf") ?? "");
    const r = await services.documents.upload(user, company, projectId, file, {
        docType: isDocType(type) ? type : undefined,
        asVersionOf: UUID.test(asVersionOf) ? asVersionOf : null,
        keepBoth: form.get("keepBoth") === "1",
        note: String(form.get("note") ?? "").trim() || null,
    });
    if (r.ok && r.data.kind !== "duplicate") revalidatePath(`/projects/${projectId}`, "layout");
    return r.ok ? { ok: true, outcome: r.data } : { ok: false, message: r.error.message };
}

export async function setDocumentDetailsAction(projectId: string, documentId: string, title: string | null, docType: DocType | null): Promise<Done> {
    if (!UUID.test(documentId) || (docType !== null && !isDocType(docType))) return bad;
    const { user, services } = await requireWorkspace();
    return done(projectId, await services.documents.setDetails(user, documentId, title?.slice(0, 255) ?? null, docType));
}

export async function documentAudienceAction(projectId: string): Promise<string[]> {
    if (!UUID.test(projectId)) return [];
    const { services } = await requireWorkspace();
    return services.documents.audience(projectId);
}

export async function setVisibilityAction(projectId: string, documentId: string, visibility: "internal" | "client" | "restricted"): Promise<Done> {
    if (!UUID.test(documentId) || (visibility !== "internal" && visibility !== "client" && visibility !== "restricted")) return bad;
    const { user, services } = await requireWorkspace();
    return done(projectId, await services.documents.setVisibility(user, documentId, visibility));
}

export async function deleteDocumentAction(projectId: string, documentId: string): Promise<Done> {
    if (!UUID.test(documentId)) return bad;
    const { user, services } = await requireWorkspace();
    return done(projectId, await services.documents.remove(user, documentId));
}

export async function restoreDocumentAction(projectId: string, documentId: string): Promise<Done> {
    if (!UUID.test(documentId)) return bad;
    const { user, services } = await requireWorkspace();
    return done(projectId, await services.documents.restore(user, documentId));
}

export async function restoreVersionAction(projectId: string, versionId: string): Promise<Done> {
    if (!UUID.test(versionId)) return bad;
    const { user, services } = await requireWorkspace();
    return done(projectId, await services.documents.restoreVersion(user, versionId));
}

export async function fileLinkAction(versionId: string, download: boolean): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
    if (!UUID.test(versionId)) return { ok: false, message: "We couldn't find that file." };
    const { services } = await requireWorkspace();
    const r = await services.documents.link(versionId, download);
    return r.ok ? { ok: true, url: r.data } : { ok: false, message: r.error.message };
}

export async function setUploadersAction(projectId: string, uploaders: "pms_and_members" | "pms_only" | "workspace"): Promise<Done> {
    if (!UUID.test(projectId) || !["pms_and_members", "pms_only", "workspace"].includes(uploaders)) return bad;
    const { user, services } = await requireWorkspace();
    return done(projectId, await services.documents.setUploaders(user, projectId, uploaders === "workspace" ? null : uploaders));
}

/* ---------------------------------- Reading and summary ---------------------------------- */

type ReadResult = { ok: true; read: number; reused: number; failed: string[] } | { ok: false; reason: string; message: string };

export async function readDocumentsAction(projectId: string, documentIds: string[]): Promise<ReadResult> {
    const ids = documentIds.filter((d) => UUID.test(d)).slice(0, 30);
    if (!UUID.test(projectId) || ids.length === 0) return { ok: false, reason: "invalid", message: "Choose at least one document to read." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.documents.read(user, company, projectId, ids);
    if (r.ok) revalidatePath(`/projects/${projectId}`, "layout");
    return r.ok ? { ok: true, ...r.data } : { ok: false, reason: r.error.code, message: r.error.message };
}

export async function correctSummaryAction(projectId: string, part: SummaryPart, value: PartValue | null): Promise<Done> {
    if (!UUID.test(projectId) || !(SUMMARY_PARTS as readonly string[]).includes(part)) return bad;
    const { user, services } = await requireWorkspace();
    return done(projectId, await services.documents.correct(user, projectId, part, value));
}

export async function keepCorrectionAction(projectId: string, part: SummaryPart): Promise<Done> {
    if (!UUID.test(projectId) || !(SUMMARY_PARTS as readonly string[]).includes(part)) return bad;
    const { user, services } = await requireWorkspace();
    return done(projectId, await services.documents.keepCorrection(user, projectId, part));
}

/* ---------------------------------- Gaps and questions ---------------------------------- */

export async function addGapAction(projectId: string, input: { type: Gap["type"]; text: string; importance: Gap["importance"] }): Promise<Done> {
    if (!UUID.test(projectId)) return bad;
    const { user, services } = await requireWorkspace();
    return done(
        projectId,
        await services.documents.addGap(user, projectId, { type: input.type, text: String(input.text).slice(0, 600), importance: input.importance }),
    );
}

export async function gapStatusAction(projectId: string, gapId: string, action: "keep" | "reopen" | "dismiss", reason?: string): Promise<Done> {
    if (!UUID.test(gapId)) return bad;
    const { user, services } = await requireWorkspace();
    const r =
        action === "keep"
            ? await services.documents.keepGap(user, gapId)
            : action === "reopen"
              ? await services.documents.reopenGap(gapId)
              : await services.documents.dismissGap(user, gapId, reason ?? "");
    return done(projectId, r);
}

export async function resolveGapAction(
    projectId: string,
    gapId: string,
    input: {
        answer: string;
        target: "none" | "start_date" | "end_date" | "requirement" | "new_requirement";
        value?: string | null;
        requirementId?: string | null;
    },
): Promise<Done> {
    if (!UUID.test(gapId) || (input.requirementId && !UUID.test(input.requirementId))) return bad;
    const { user, services } = await requireWorkspace();
    return done(projectId, await services.documents.resolveGap(user, projectId, gapId, input));
}

type QuestionsResult =
    { ok: true; groups: { topic: string; questions: { gapId: string; question: string }[] }[]; byAi: boolean } | { ok: false; message: string };

export async function draftQuestionsAction(projectId: string, gapIds: string[]): Promise<QuestionsResult> {
    const ids = gapIds.filter((g) => UUID.test(g)).slice(0, 40);
    if (!UUID.test(projectId) || ids.length === 0) return { ok: false, message: "Select at least one gap." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.documents.draftQuestions(user, company, projectId, ids);
    return r.ok ? { ok: true, ...r.data } : { ok: false, message: r.error.message };
}

export async function saveQuestionsAction(projectId: string, questions: { gapId: string; question: string }[], copied: boolean): Promise<Done> {
    if (!UUID.test(projectId) || questions.some((q) => !UUID.test(q.gapId))) return bad;
    const { user, services } = await requireWorkspace();
    return done(projectId, await services.documents.saveQuestions(user, questions.slice(0, 40), copied));
}

/* ---------------------------------- Requirements ---------------------------------- */

const PRIORITIES = new Set(["must", "should", "could"]);

export async function addRequirementAction(projectId: string, statement: string, priority: Priority): Promise<Done> {
    if (!UUID.test(projectId) || !PRIORITIES.has(priority)) return bad;
    const { user, services } = await requireWorkspace();
    return done(projectId, await services.documents.addRequirement(user, projectId, { statement: String(statement).slice(0, 1000), priority }));
}

export async function updateRequirementAction(
    projectId: string,
    id: string,
    patch: { statement?: string; priority?: Priority; suggested?: boolean },
): Promise<Done> {
    if (!UUID.test(id) || (patch.priority && !PRIORITIES.has(patch.priority))) return bad;
    const { services } = await requireWorkspace();
    const clean: { statement?: string; priority?: Priority; suggested?: boolean } = {};
    if (typeof patch.statement === "string") {
        if (!patch.statement.trim()) return { ok: false, message: "A requirement can't be empty." };
        clean.statement = patch.statement.trim().slice(0, 1000);
    }
    if (patch.priority) clean.priority = patch.priority;
    if (typeof patch.suggested === "boolean") clean.suggested = patch.suggested;
    return done(projectId, await services.documents.updateRequirement(id, clean));
}

export async function verifyRequirementAction(projectId: string, id: string, verified: boolean): Promise<Done> {
    if (!UUID.test(id)) return bad;
    const { services } = await requireWorkspace();
    return done(projectId, await services.documents.setVerified(projectId, id, verified));
}

export async function keepAllRequirementsAction(projectId: string): Promise<Done> {
    if (!UUID.test(projectId)) return bad;
    const { services } = await requireWorkspace();
    return done(projectId, await services.documents.keepAllRequirements(projectId));
}

export async function removeRequirementAction(projectId: string, id: string): Promise<Done> {
    if (!UUID.test(id)) return bad;
    const { services } = await requireWorkspace();
    return done(projectId, await services.documents.removeRequirement(id));
}

export async function linkTaskAction(projectId: string, requirementId: string, planItemId: string, on: boolean): Promise<Done> {
    if (!UUID.test(requirementId) || !UUID.test(planItemId)) return bad;
    const { services } = await requireWorkspace();
    return done(projectId, await services.documents.linkTask(projectId, requirementId, planItemId, on));
}

/* ---------------------------------- What changed ---------------------------------- */

type CompareResult =
    | {
          ok: true;
          differences: { area: string; summary: string; before: string | null; after: string | null; whereBefore: string | null; whereAfter: string | null }[];
      }
    | { ok: false; reason: string; message: string; texts?: { before: string | null; after: string | null } };

export async function compareVersionsAction(fromVersionId: string, toVersionId: string): Promise<CompareResult> {
    if (!UUID.test(fromVersionId) || !UUID.test(toVersionId)) return { ok: false, reason: "invalid", message: "Choose two versions." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.documents.compare(user, company, fromVersionId, toVersionId);
    if (r.ok) return { ok: true, differences: r.data.comparison.differences };
    // Fallback (M06.02): both versions side by side for the PM to compare.
    const [before, after] = await Promise.all([services.documents.versionText(fromVersionId), services.documents.versionText(toVersionId)]);
    return { ok: false, reason: r.error.code, message: r.error.message, texts: { before, after } };
}
