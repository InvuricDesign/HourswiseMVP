import { checkFile, fileTypeOf } from "@/lib/files";
import { type CompanyRecord, WorkspaceConfig } from "@/server/domain/company";
import { type StoredReading, mentionsMoney, suggestDocType } from "@/server/domain/document-reading";
import {
    COMPARE_SYSTEM,
    type Comparison,
    type DocType,
    type Gap,
    type PartValue,
    type ProjectDocument,
    type ProjectSummary,
    QUESTIONS_SYSTEM,
    READ_BY_DEFAULT,
    type Requirement,
    type SummaryPart,
    aiParts,
    comparisonSchema,
    currentVersion,
    fallbackQuestion,
    newGapsFrom,
    newRequirementsFrom,
    questionsSchema,
    readStateOf,
    sameNameDocument,
    summaryParts,
} from "@/server/domain/documents";
import { accessMessage } from "@/server/domain/people";
import type { AuthUser } from "@/server/domain/user";
import type { DocAnswer, DocumentRepository, DocumentStorage, PlanRepository, ProjectReading, ProjectRepository, StoredFile } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
import type { DocumentReader } from "@/server/services/document-reader";
import type { LimitsService } from "@/server/services/limits-service";
import type { ReadingService } from "@/server/services/reading-service";

export type DocumentsView = {
    documents: (ProjectDocument & { read: { state: ReturnType<typeof readStateOf>["state"]; reason: string | null } })[];
    deleted: ProjectDocument[];
    canUpload: boolean;
    canManage: boolean;
    uploaders: "pms_and_members" | "pms_only";
    uploadersOverridden: boolean;
};

export type UploadOutcome =
    | { kind: "added"; documentId: string; title: string }
    | { kind: "version"; documentId: string; version: number; title: string }
    | { kind: "duplicate"; documentId: string; title: string };

const DOC_FEATURE = { questions: "client_questions", compare: "document_compare" } as const;

/**
 * Documents and Requirements (Spec B, M06): the project's single, versioned home for documents,
 * the stored understanding of them (project summary), gaps, client questions and requirements.
 */
/** A restricted document this person can't open: its file can't be read again, linked or shown. */
const isClosed = (d: ProjectDocument) => d.versions[0]?.storagePath.startsWith("restricted:") ?? false;

export class DocumentService {
    constructor(
        private readonly docs: DocumentRepository,
        private readonly projects: ProjectRepository,
        private readonly plans: PlanRepository,
        private readonly storage: DocumentStorage,
        private readonly reader: DocumentReader,
        private readonly readings: ReadingService,
        private readonly ai: AIService,
        private readonly limits: LimitsService,
        private readonly history: ChangeHistoryService,
    ) {}

    aiStatus(companyId: string) {
        return this.ai.status(companyId);
    }

    /* ------------------------------ Files (M06.01 to M06.03) ------------------------------ */

    async view(company: CompanyRecord, projectId: string): Promise<DocumentsView | null> {
        const project = await this.projects.findById(projectId);
        if (!project) return null;
        const [all, readings, canUpload, canManage] = await Promise.all([
            this.docs.list(projectId, true),
            this.readings.repository.readingsForProject(projectId),
            this.docs.canUpload(projectId),
            this.docs.canManage(projectId),
        ]);
        const live = all.filter((d) => !d.deletedAt);
        const overridden = project.documentUploaders;
        const uploaders = WorkspaceConfig.fromStored(company.settings).projects.uploaders;
        return {
            documents: live.map((d) => {
                const read = readStateOf(d, readings);
                const cur = currentVersion(d);
                const reason = read.state === "unreadable" ? (readings.find((r) => r.storagePath === cur?.storagePath)?.reason ?? null) : null;
                return { ...d, read: { state: read.state, reason } };
            }),
            // Restore is for PMs and Admins, within 30 days (M06.02).
            deleted: canManage ? all.filter((d) => d.deletedAt && Date.now() - new Date(d.deletedAt).getTime() < 30 * 86_400_000) : [],
            canUpload,
            canManage,
            uploaders: overridden ?? uploaders,
            uploadersOverridden: overridden !== null,
        };
    }

    document(documentId: string) {
        return this.docs.find(documentId);
    }

    /**
     * One file at a time, so each shows its own progress, failure and Retry (M06.01). A name that
     * already exists asks "new version, or keep both" unless the person already chose.
     */
    async upload(
        user: AuthUser,
        company: CompanyRecord,
        projectId: string,
        file: File,
        choice: { docType?: DocType; asVersionOf?: string | null; keepBoth?: boolean; note?: string | null } = {},
    ): Promise<Result<UploadOutcome>> {
        const limit = await this.limits.check(company.id, "file_size_mb", 0);
        const problem = checkFile(file.name, file.size, limit.limit ?? undefined);
        if (problem) return fail("invalid_file", problem);
        if (fileTypeOf(file.name)?.kind === "video") return fail("invalid_file", "Videos can't be project documents. Share them as a demo in Quality.");
        if (!(await this.docs.canUpload(projectId)))
            return fail("not_allowed", "Only PMs can upload documents to this project. Ask the PM to change this in Project settings.");

        const existing = await this.docs.list(projectId);
        const target = choice.asVersionOf ? existing.find((d) => d.id === choice.asVersionOf) : null;
        if (!target && !choice.keepBoth) {
            const same = sameNameDocument(file.name, existing);
            if (same) return ok({ kind: "duplicate", documentId: same.id, title: same.title });
        }

        const stored = await this.storage.upload(company.id, projectId, file);
        if (!stored.ok) return stored;
        if (target) {
            const v = await this.docs.addVersion(target.id, projectId, company.id, user.id, stored.data, choice.note ?? null);
            if (!v.ok) return v;
            await this.history.recordEvent({ companyId: company.id, projectId, changedBy: user.id }, "document", target.id, "version", {
                version: v.data.version,
                file: file.name,
            });
            return ok({ kind: "version", documentId: target.id, version: v.data.version, title: target.title });
        }
        const visibility = WorkspaceConfig.fromStored(company.settings).projects.documentVisibility;
        const created = await this.docs.create(
            { projectId, companyId: company.id, title: file.name, docType: choice.docType ?? suggestDocType(file.name), visibility, createdBy: user.id },
            stored.data,
            choice.note ?? null,
        );
        if (!created.ok) {
            await this.storage.remove(stored.data.path);
            return created;
        }
        await this.history.recordEvent({ companyId: company.id, projectId, changedBy: user.id }, "document", created.data.documentId, "created", file.name);
        return ok({ kind: "added", documentId: created.data.documentId, title: file.name });
    }

    /** Restore makes an older file current again, as a new version; history is never rewritten (M06.02). */
    async restoreVersion(user: AuthUser, versionId: string): Promise<Result<{ version: number }>> {
        const v = await this.docs.findVersion(versionId);
        if (!v) return fail("not_found", "We couldn't find that version.");
        if (!(await this.docs.canUpload(v.projectId))) return fail("not_allowed", accessMessage("not_allowed"));
        const file: StoredFile = { path: v.storagePath, fileName: v.fileName, mimeType: v.mimeType, sizeBytes: v.sizeBytes };
        const added = await this.docs.addVersion(v.documentId, v.projectId, v.companyId, user.id, file, `Restored from version ${v.version}`);
        if (added.ok)
            await this.history.recordEvent(
                { companyId: v.companyId, projectId: v.projectId, changedBy: user.id },
                "document",
                v.documentId,
                "restored_version",
                v.version,
            );
        return added.ok ? ok({ version: added.data.version }) : added;
    }

    private async answered(user: AuthUser, a: DocAnswer, documentId: string, field: string, value: unknown): Promise<Result<null>> {
        if (!a.ok) return fail(a.reason, accessMessage(a.reason));
        await this.history.recordPatch(
            { companyId: a.companyId, projectId: a.projectId, changedBy: user.id },
            "document",
            documentId,
            { [field]: a.before ?? null },
            { [field]: value },
        );
        return ok(null);
    }

    async setDetails(user: AuthUser, documentId: string, title: string | null, docType: DocType | null) {
        return this.answered(user, await this.docs.setDetails(documentId, title?.trim() || null, docType), documentId, "details", { title, docType });
    }

    /** Making a document client visible names who will see it first (M06.03). */
    async audience(projectId: string) {
        return this.docs.audience(projectId);
    }

    async setVisibility(user: AuthUser, documentId: string, visibility: "internal" | "client" | "restricted") {
        return this.answered(user, await this.docs.setVisibility(documentId, visibility), documentId, "visibility", visibility);
    }

    async remove(user: AuthUser, documentId: string) {
        return this.answered(user, await this.docs.remove(documentId), documentId, "deleted", true);
    }

    async restore(user: AuthUser, documentId: string) {
        return this.answered(user, await this.docs.restore(documentId), documentId, "deleted", false);
    }

    async setUploaders(user: AuthUser, projectId: string, uploaders: "pms_and_members" | "pms_only" | null): Promise<Result<null>> {
        if (!(await this.docs.canManage(projectId))) return fail("not_allowed", "Only PMs and Admins can change who uploads.");
        return this.docs.setUploaders(projectId, uploaders);
    }

    /** A short lived link to open or download one version (Product Definition 8.5). */
    async link(versionId: string, download: boolean): Promise<Result<string>> {
        const v = await this.docs.findVersion(versionId);
        if (!v) return fail("not_found", "We couldn't find that file. It may have been removed.");
        return this.storage.signedUrl(v.storagePath, v.fileName, download);
    }

    /* ------------------------------ Reading and the summary (M06.04) ------------------------------ */

    /**
     * Reads the chosen documents' current versions. A version already read is never read again; a
     * restored version reuses its earlier reading. New gaps and requirements come in as Suggested.
     */
    async read(
        user: AuthUser,
        company: CompanyRecord,
        projectId: string,
        documentIds: string[],
    ): Promise<Result<{ read: number; reused: number; failed: string[] }>> {
        const docs = (await this.docs.list(projectId)).filter((d) => documentIds.includes(d.id));
        if (docs.length === 0) return fail("invalid", "Choose at least one document to read.");
        const existing = await this.readings.repository.readingsForProject(projectId);
        const toRead = docs.filter((d) => readStateOf(d, existing).state !== "read" && readStateOf(d, existing).state !== "not_project");
        if (toRead.length === 0) return ok({ read: 0, reused: docs.length, failed: [] });

        const status = await this.ai.status(company.id);
        if (!status.available) return fail(status.reason, status.message);

        const results = await Promise.all(
            toRead.map(async (d) => {
                const v = currentVersion(d);
                const r = await this.readings.read(
                    user,
                    company.id,
                    { path: v.storagePath, fileName: v.fileName, mimeType: v.mimeType, sizeBytes: v.sizeBytes },
                    {
                        draftId: null,
                        projectId,
                        documentId: v.id,
                    },
                );
                return { doc: d, r };
            }),
        );
        const failed = results.flatMap(({ doc, r }) => (r.ok ? [] : [`${doc.title}: ${r.error.message}`]));
        const done = results.flatMap(({ r }) => (r.ok ? [r.data] : []));
        if (done.length === 0 && failed.length) return fail("ai_failed", failed[0]);

        await this.importFrom(
            user,
            company.id,
            projectId,
            done.filter((x) => !x.reused),
        );
        return ok({ read: done.filter((x) => !x.reused).length, reused: done.filter((x) => x.reused).length + (docs.length - toRead.length), failed });
    }

    /** Gaps and requirements from new readings, without duplicating what the project has. */
    private async importFrom(user: AuthUser, companyId: string, projectId: string, readings: StoredReading[]) {
        const [gaps, reqs] = await Promise.all([this.docs.gaps(projectId), this.docs.requirements(projectId)]);
        const known = [...gaps];
        const knownReqs = [...reqs];
        for (const r of readings) {
            if (r.outcome !== "read" || !r.reading) continue;
            const g = newGapsFrom(r.reading, r.fileName, known);
            await this.docs.addGaps(
                projectId,
                companyId,
                user.id,
                g.map((x) => ({ ...x, status: "suggested", origin: "ai", readingId: r.id })),
            );
            known.push(...g.map((x) => ({ ...x }) as unknown as Gap));
            const q = newRequirementsFrom(r.reading, r.fileName, knownReqs);
            await this.docs.addRequirements(
                projectId,
                companyId,
                user.id,
                q.map((x) => ({ ...x, suggested: true, origin: "ai", readingId: r.id })),
            );
            knownReqs.push(...q.map((x) => ({ ...x }) as unknown as Requirement));
        }
    }

    /** Readings of the current version of each live document, in document order (SOW first). */
    private async currentReadings(projectId: string) {
        const [visible, restricted, readings] = await Promise.all([
            this.docs.list(projectId),
            this.docs.restrictedSources(projectId),
            this.readings.repository.readingsForProject(projectId),
        ]);
        // A restricted document this person can't open still gives its substance (Ankit, 8 Dec 2026): scope, requirements
        // and dates count everywhere; its file stays closed and its money was never in the reading.
        const docs: ProjectDocument[] = [
            ...visible,
            ...restricted.map((r) => ({
                id: r.documentId,
                projectId,
                title: r.title,
                docType: r.docType,
                visibility: "restricted" as const,
                fromClient: false,
                createdBy: null,
                createdAt: r.createdAt,
                deletedAt: null,
                versions: [
                    {
                        id: r.versionId,
                        version: 1,
                        fileName: r.title,
                        mimeType: "",
                        sizeBytes: 0,
                        storagePath: `restricted:${r.versionId}`,
                        note: null,
                        uploadedBy: null,
                        uploadedByName: null,
                        createdAt: r.createdAt,
                    },
                ],
            })),
        ];
        const order = ["sow", "contract", "proposal", "prd", "other", "design", "meeting_notes"];
        const sorted = [...docs].sort((a, b) => order.indexOf(a.docType) - order.indexOf(b.docType));
        const pick = (d: ProjectDocument): ProjectReading | null => {
            const v = currentVersion(d);
            return v ? (readings.find((r) => r.documentId === v.id || r.storagePath === v.storagePath) ?? null) : null;
        };
        return { docs: sorted, readings, current: sorted.map((d) => ({ doc: d, reading: pick(d) })) };
    }

    async summary(projectId: string): Promise<ProjectSummary> {
        const [{ docs, readings, current }, corrections, project] = await Promise.all([
            this.currentReadings(projectId),
            this.docs.corrections(projectId),
            this.projects.findById(projectId),
        ]);
        const usable = current
            .filter((c) => c.reading?.outcome === "read" && c.reading.reading)
            .map((c) => ({ fileName: c.doc.title, reading: c.reading!.reading! }));
        // Budget and payment terms show only to people who see the budget (budget visibility).
        const parts = summaryParts(aiParts(usable), corrections).filter((p) => p.part !== "budget" || project?.canSeeBudget);
        return {
            parts,
            readDocuments: current
                .filter((c) => c.reading)
                .map((c) => ({
                    documentId: c.doc.id,
                    title: c.doc.title,
                    fileName: currentVersion(c.doc)?.fileName ?? c.doc.title,
                    state: readStateOf(c.doc, readings).state,
                    closed: isClosed(c.doc),
                })),
            outdated: docs.filter((d) => readStateOf(d, readings).state === "outdated").map((d) => ({ documentId: d.id, title: d.title })),
            notProject: current.filter((c) => c.reading?.outcome === "not_project").map((c) => c.doc.title),
            unreadable: current.filter((c) => c.reading?.outcome === "unreadable").map((c) => ({ title: c.doc.title, reason: c.reading!.reason })),
            unreadParts: usable.flatMap((u) => u.reading.unreadParts.map((p) => `${u.fileName}: ${p}`)),
            hasReading: usable.length > 0,
        };
    }

    /**
     * The project summary limited to chosen documents, for drafting a plan (M07.05): what Hourswise
     * already understood, with the PM's corrections. Never reads a document again.
     */
    async summaryFor(projectId: string, documentIds: readonly string[] | null) {
        const [{ current }, corrections] = await Promise.all([this.currentReadings(projectId), this.docs.corrections(projectId)]);
        const chosen = documentIds ? current.filter((c) => documentIds.includes(c.doc.id)) : current;
        const usable = chosen
            .filter((c) => c.reading?.outcome === "read" && c.reading.reading)
            .map((c) => ({ fileName: c.doc.title, reading: c.reading!.reading! }));
        return {
            parts: summaryParts(aiParts(usable), corrections),
            readings: usable,
            documents: current.map((c) => ({ id: c.doc.id, title: c.doc.title, outcome: c.reading?.outcome ?? null, closed: isClosed(c.doc) })),
            chosenNotProject: chosen.length > 0 && chosen.every((c) => c.reading?.outcome === "not_project"),
        };
    }

    /** Documents offered for Read with AI, SOW, PRD and proposal preselected. */
    async readChoices(projectId: string) {
        const { docs, readings } = await this.currentReadings(projectId);
        return docs
            .filter((d) => !isClosed(d))
            .map((d) => ({ id: d.id, title: d.title, docType: d.docType, state: readStateOf(d, readings).state, preselected: READ_BY_DEFAULT.has(d.docType) }));
    }

    /** The PM corrects a part; it is marked checked by the PM and kept on later reads unless contradicted. */
    async correct(user: AuthUser, projectId: string, part: SummaryPart, value: PartValue | null): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const { current } = await this.currentReadings(projectId);
        const usable = current
            .filter((c) => c.reading?.outcome === "read" && c.reading.reading)
            .map((c) => ({ fileName: c.doc.title, reading: c.reading!.reading! }));
        const ai = aiParts(usable)[part];
        const saved =
            value === null
                ? await this.docs.removeCorrection(projectId, part)
                : await this.docs.saveCorrection(projectId, project.companyId, { part, value, aiValue: ai, correctedBy: user.id });
        if (saved.ok)
            await this.history.recordPatch(
                { companyId: project.companyId, projectId, changedBy: user.id },
                "project_summary",
                projectId,
                { [part]: ai },
                { [part]: value },
            );
        return saved;
    }

    /** "Keep mine" after a contradicting read: the correction now stands against the new text. */
    async keepCorrection(user: AuthUser, projectId: string, part: SummaryPart): Promise<Result<null>> {
        const c = (await this.docs.corrections(projectId)).find((x) => x.part === part);
        if (!c) return fail("not_found", "There is no correction to keep.");
        return this.correct(user, projectId, part, c.value);
    }

    /* ------------------------------ Gaps (M06.05) ------------------------------ */

    gaps(projectId: string) {
        return this.docs.gaps(projectId);
    }

    async addGap(user: AuthUser, projectId: string, input: Pick<Gap, "type" | "text" | "importance">): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        if (!input.text.trim()) return fail("invalid", "Describe the gap.");
        const r = await this.docs.addGaps(projectId, project.companyId, user.id, [
            { ...input, text: input.text.trim(), sources: [], status: "open", origin: "manual" },
        ]);
        return r.ok ? ok(null) : r;
    }

    async keepGap(user: AuthUser, gapId: string) {
        return this.docs.updateGap(gapId, { status: "open" });
    }

    async dismissGap(user: AuthUser, gapId: string, reason: string): Promise<Result<null>> {
        if (!reason.trim()) return fail("invalid", "Say why, so the team knows later.");
        return this.docs.updateGap(gapId, { status: "dismissed", dismissReason: reason.trim().slice(0, 500), resolvedBy: user.id });
    }

    async reopenGap(gapId: string) {
        return this.docs.updateGap(gapId, { status: "open", dismissReason: null, answer: null, resolvedField: null, resolvedBy: null });
    }

    /**
     * Resolve with the answer. When it settles a project field or a requirement, that value is
     * updated and shows "Resolved from gap" (M06.05).
     */
    async resolveGap(
        user: AuthUser,
        projectId: string,
        gapId: string,
        input: {
            answer: string;
            target: "none" | "start_date" | "end_date" | "requirement" | "new_requirement";
            value?: string | null;
            requirementId?: string | null;
        },
    ): Promise<Result<null>> {
        const answer = input.answer.trim();
        if (!answer) return fail("invalid", "Type the answer.");
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        if (!project.canSeeBudget && mentionsMoney(answer))
            return fail(
                "budget_only",
                "This answer mentions money, which only people who see the budget can record. Leave the amount out, or ask an Admin to record it.",
            );
        let resolvedField: Gap["resolvedField"] = null;
        let requirementId: string | null = null;

        if (input.target === "start_date" || input.target === "end_date") {
            const day = (input.value ?? "").trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return fail("invalid", "Pick the date.");
            const start = input.target === "start_date" ? day : project.startDate;
            const end = input.target === "end_date" ? day : project.endDate;
            if (start && end && end < start) return fail("invalid", "The end date would be before the start date.");
            const patch = input.target === "start_date" ? { startDate: day } : { endDate: day };
            const updated = await this.projects.update(projectId, patch);
            if (!updated.ok) return updated;
            await this.history.recordPatch(
                { companyId: project.companyId, projectId, changedBy: user.id },
                "project",
                projectId,
                project as unknown as Record<string, unknown>,
                {
                    ...patch,
                    resolvedFromGap: gapId,
                },
            );
            resolvedField = input.target;
        } else if (input.target === "requirement" && input.requirementId) {
            const statement = (input.value ?? "").trim();
            if (!statement) return fail("invalid", "Write the requirement as it now stands.");
            const r = await this.docs.updateRequirement(input.requirementId, { statement, resolvedFromGap: gapId });
            if (!r.ok) return r;
            resolvedField = "requirement";
            requirementId = input.requirementId;
        } else if (input.target === "new_requirement") {
            const statement = (input.value ?? "").trim();
            if (!statement) return fail("invalid", "Write the requirement.");
            const r = await this.docs.addRequirements(projectId, project.companyId, user.id, [
                { statement, source: "Resolved from gap", priority: "should", suggested: false, origin: "manual", resolvedFromGap: gapId },
            ]);
            if (!r.ok) return r;
            resolvedField = "requirement";
            requirementId = r.data[0];
        }
        return this.docs.updateGap(gapId, { status: "resolved", answer: answer.slice(0, 2000), resolvedField, requirementId, resolvedBy: user.id });
    }

    /* ------------------------------ Client questions (M06.06) ------------------------------ */

    /** One clear question per selected gap, grouped by topic. AI drafts; the PM edits. Without AI, rule based questions. */
    async draftQuestions(
        user: AuthUser,
        company: CompanyRecord,
        projectId: string,
        gapIds: string[],
    ): Promise<Result<{ groups: { topic: string; questions: { gapId: string; question: string }[] }[]; byAi: boolean }>> {
        const gaps = (await this.docs.gaps(projectId)).filter((g) => gapIds.includes(g.id) && (g.status === "open" || g.status === "suggested"));
        if (gaps.length === 0) return fail("invalid", "Select at least one open gap.");
        const manual = () => ({
            groups: [{ topic: "Questions", questions: gaps.map((g) => ({ gapId: g.id, question: g.question ?? fallbackQuestion(g) })) }],
            byAi: false,
        });

        const status = await this.ai.status(company.id);
        if (!status.available) return ok(manual());
        const answer = await this.ai.askJSON(
            { companyId: company.id, userId: user.id, feature: DOC_FEATURE.questions, inputRef: `${projectId}:${[...gapIds].sort().join(",")}`, projectId },
            {
                system: QUESTIONS_SYSTEM,
                prompt: `Write one question per gap. Use each gap's id as gapId.\n\n${gaps.map((g) => JSON.stringify({ gapId: g.id, type: g.type, gap: g.text, sources: g.sources })).join("\n")}`,
                schema: questionsSchema,
                maxTokens: 2000,
                timeoutMs: 30_000,
            },
        );
        if (!answer.ok) return ok(manual());
        // Only questions for the chosen gaps; any gap AI skipped gets the rule based question.
        const wanted = new Set(gaps.map((g) => g.id));
        const groups = answer.data.groups
            .map((grp) => ({ topic: grp.topic, questions: grp.questions.filter((q) => wanted.has(q.gapId) && wanted.delete(q.gapId)) }))
            .filter((grp) => grp.questions.length);
        if (wanted.size)
            groups.push({ topic: "Other", questions: gaps.filter((g) => wanted.has(g.id)).map((g) => ({ gapId: g.id, question: fallbackQuestion(g) })) });
        return ok({ groups, byAi: true });
    }

    /** Questions are kept on their gaps; Copy marks them asked. Nothing is ever sent without the PM. */
    async saveQuestions(user: AuthUser, questions: { gapId: string; question: string }[], copied: boolean): Promise<Result<null>> {
        for (const q of questions) {
            const r = await this.docs.updateGap(q.gapId, {
                question: q.question.trim().slice(0, 1000),
                ...(copied ? { askedAt: new Date().toISOString(), askedHow: "copied" as const } : {}),
            });
            if (!r.ok) return r;
        }
        return ok(null);
    }

    /* ------------------------------ Requirements (M06.07) ------------------------------ */

    async requirements(projectId: string) {
        const [reqs, plan] = await Promise.all([this.docs.requirements(projectId), this.plans.load(projectId)]);
        return { requirements: reqs, items: plan.items.filter((i) => i.type !== "phase").map((i) => ({ id: i.id, title: i.title, type: i.type })) };
    }

    async addRequirement(user: AuthUser, projectId: string, input: { statement: string; priority: Requirement["priority"] }): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        if (!input.statement.trim()) return fail("invalid", "Write the requirement.");
        const r = await this.docs.addRequirements(projectId, project.companyId, user.id, [
            { statement: input.statement.trim(), source: null, priority: input.priority, suggested: false, origin: "manual" },
        ]);
        return r.ok ? ok(null) : r;
    }

    updateRequirement(id: string, patch: Partial<Pick<Requirement, "statement" | "priority" | "suggested">>) {
        return this.docs.updateRequirement(id, patch);
    }

    /** Verified is set by the PM (Delivered follows from tasks once they have statuses, M07). */
    async setVerified(projectId: string, id: string, verified: boolean): Promise<Result<null>> {
        if (!(await this.docs.canManage(projectId))) return fail("not_allowed", "Only PMs verify requirements.");
        return this.docs.updateRequirement(id, { status: verified ? "verified" : "open" });
    }

    async keepAllRequirements(projectId: string): Promise<Result<number>> {
        const suggested = (await this.docs.requirements(projectId)).filter((r) => r.suggested);
        for (const r of suggested) {
            const u = await this.docs.updateRequirement(r.id, { suggested: false });
            if (!u.ok) return u;
        }
        return ok(suggested.length);
    }

    removeRequirement(id: string) {
        return this.docs.removeRequirement(id);
    }

    async linkTask(projectId: string, requirementId: string, planItemId: string, on: boolean): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        return on ? this.docs.link(requirementId, planItemId, projectId, project.companyId) : this.docs.unlink(requirementId, planItemId);
    }

    /* ------------------------------ What changed (M06.02) ------------------------------ */

    /** On request; a comparison is kept, so asking twice never pays twice. Fallback: both versions side by side. */
    async compare(
        user: AuthUser,
        company: CompanyRecord,
        fromVersionId: string,
        toVersionId: string,
    ): Promise<Result<{ comparison: Comparison; cached: boolean }>> {
        const [a, b] = await Promise.all([this.docs.findVersion(fromVersionId), this.docs.findVersion(toVersionId)]);
        if (!a || !b || a.documentId !== b.documentId) return fail("invalid", "Choose two versions of the same document.");
        const cached = await this.docs.comparison(a.id, b.id);
        if (cached) return ok({ comparison: cached, cached: true });
        const status = await this.ai.status(company.id);
        if (!status.available) return fail(status.reason, status.message);
        const asFile = (v: typeof a): StoredFile => ({
            path: v.storagePath,
            fileName: `Version ${v.version}: ${v.fileName}`,
            mimeType: v.mimeType,
            sizeBytes: v.sizeBytes,
        });
        const docs = await this.reader.read([asFile(a), asFile(b)]);
        if (docs.length < 2) return fail("unreadable", "One of these versions can't be read. Open both to compare them yourself.");
        const answer = await this.ai.askJSON(
            { companyId: company.id, userId: user.id, feature: DOC_FEATURE.compare, inputRef: `${a.id}:${b.id}` },
            {
                system: COMPARE_SYSTEM,
                prompt: `Compare version ${a.version} (the first document) with version ${b.version} (the second).`,
                documents: docs,
                schema: comparisonSchema,
                maxTokens: 3000,
                timeoutMs: 90_000,
            },
        );
        if (!answer.ok) return fail(answer.reason, answer.message);
        await this.docs.saveComparison(a.id, b.id, a.projectId, a.companyId, user.id, answer.data);
        // Money differences are kept for budget holders; others never see them, even on the first run.
        const seesBudget = (await this.projects.findById(a.projectId))?.canSeeBudget ?? false;
        return ok({ comparison: seesBudget ? answer.data : { differences: answer.data.differences.filter((d) => d.area !== "budget") }, cached: false });
    }

    /** Text of a version for the side by side fallback (PDFs and images open in the browser instead). */
    async versionText(versionId: string): Promise<string | null> {
        const v = await this.docs.findVersion(versionId);
        if (!v) return null;
        return this.reader.plainText({ path: v.storagePath, fileName: v.fileName, mimeType: v.mimeType, sizeBytes: v.sizeBytes });
    }
}
