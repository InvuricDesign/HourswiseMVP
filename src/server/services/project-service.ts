import mammoth from "mammoth";
import "server-only";
import { z } from "zod";
import { Project, type ProjectDraft, type ProjectRecord } from "@/server/domain/project";
import type { AuthUser } from "@/server/domain/user";
import type { AIDocument, AIProvider, AIResult, CompanyRepository, DocumentStorage, ProjectRepository, StoredFile } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

export const MAX_DOCUMENTS_PER_UPLOAD = 5;
/** Text sent to AI per document is capped so one huge file can't crowd out the rest. */
const MAX_TEXT_CHARS = 120_000;

const nullableText = z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));

/** What AI extracts from an SOW or PRD. Everything is optional: AI never invents what isn't there. */
export const extractionSchema = z.object({
    name: nullableText,
    kind: z
        .enum(["client", "internal"])
        .nullable()
        .optional()
        .transform((v) => v ?? null),
    clientName: nullableText,
    description: nullableText,
    startDate: nullableText,
    endDate: nullableText,
    scopeSummary: nullableText,
    deliverables: z.array(z.string()).max(50).optional().default([]),
    budget: nullableText,
    contacts: z
        .array(z.object({ name: z.string(), email: z.string().nullable().optional(), role: z.string().nullable().optional() }))
        .max(20)
        .optional()
        .default([]),
    gaps: z.array(z.string()).max(10).optional().default([]),
});
export type Extraction = z.infer<typeof extractionSchema>;

export type ProjectOverview = {
    project: ProjectRecord;
    entity: Project;
    contacts: { id: string; name: string; email: string | null; role: string | null }[];
    documents: { id: string; fileName: string; mimeType: string | null; sizeBytes: number | null; createdAt: string }[];
};

/** Project creation and setup (W02 TF01). */
export class ProjectService {
    constructor(
        private readonly projects: ProjectRepository,
        private readonly companies: CompanyRepository,
        private readonly storage: DocumentStorage,
        private readonly ai: AIProvider,
    ) {}

    get aiAvailable() {
        return this.ai.isConfigured;
    }

    list(companyId: string) {
        return this.projects.listByCompany(companyId);
    }

    async overview(projectId: string): Promise<ProjectOverview | null> {
        const project = await this.projects.findById(projectId);
        if (!project) return null;
        // Independent reads run in parallel.
        const [contacts, documents, memberCount] = await Promise.all([
            this.projects.listContacts(projectId),
            this.projects.listDocuments(projectId),
            this.companies.countMembers(project.companyId),
        ]);
        const entity = new Project(project, { contactCount: contacts.length, documentCount: documents.length, memberCount, hasPlan: false });
        return { project, entity, contacts, documents };
    }

    /**
     * Stores uploaded documents before any AI runs, so they are never lost
     * if extraction fails (SOW: "without losing uploaded documents").
     */
    async uploadDocuments(companyId: string, folder: string, files: File[]): Promise<{ stored: StoredFile[]; errors: string[] }> {
        const results = await Promise.all(files.slice(0, MAX_DOCUMENTS_PER_UPLOAD).map((f) => this.storage.upload(companyId, folder, f)));
        const stored: StoredFile[] = [];
        const errors: string[] = files.length > MAX_DOCUMENTS_PER_UPLOAD ? [`Only the first ${MAX_DOCUMENTS_PER_UPLOAD} documents were uploaded.`] : [];
        results.forEach((r) => (r.ok ? stored.push(r.data) : errors.push(r.error.message)));
        return { stored, errors };
    }

    /** Documents uploaded to a draft before the project exists. */
    draftDocuments(companyId: string, draftId: string) {
        return this.storage.list(companyId, `drafts/${draftId}`);
    }

    /** AI reads the documents and drafts project details for the PM to review. */
    async extractFromDocuments(files: StoredFile[], brief: string | null): Promise<AIResult<Extraction>> {
        if (!this.ai.isConfigured) return { ok: false, reason: "not_configured", message: "AI isn't switched on yet, so set the project up manually." };

        const documents = (await Promise.all(files.map((f) => this.toAIDocument(f)))).filter((d): d is AIDocument => d !== null);
        if (documents.length === 0)
            return { ok: false, reason: "invalid_output", message: "We couldn't read those documents, so set the project up manually." };

        return this.ai.askJSON({
            system: [
                "You extract project setup details from project documents (SOW, PRD, proposals) for Hourswise, a tool for project managers.",
                "Only use what the documents say. Use null or an empty list when something isn't stated. Never invent names, dates, budgets or contacts.",
                "Dates must be YYYY-MM-DD. If only a duration is given, leave dates null and mention it in gaps.",
                "kind is 'client' when the work is delivered to an external client, 'internal' otherwise.",
                "gaps lists up to 5 important things a PM would expect but the documents don't state or leave unclear, in plain short sentences without dashes.",
            ].join(" "),
            prompt: `Extract: name, kind, clientName, description (two sentences), startDate, endDate, scopeSummary (under 120 words), deliverables (short phrases), budget (as written), contacts (client side people with name, email, role), gaps.${brief ? `\n\nThe PM added this note: ${brief}` : ""}`,
            documents,
            schema: extractionSchema,
            maxTokens: 3000,
        });
    }

    /** Creates the project even when setup is incomplete; contacts and documents are attached after. */
    async create(
        user: AuthUser,
        companyId: string,
        draft: ProjectDraft,
        documents: StoredFile[],
        source: "manual" | "documents",
    ): Promise<Result<{ id: string; warnings: string[] }>> {
        const created = await this.projects.create({
            companyId,
            createdBy: user.id,
            name: draft.name,
            kind: draft.kind,
            clientName: draft.kind === "client" ? draft.clientName : null,
            description: draft.description,
            startDate: draft.startDate,
            endDate: draft.endDate,
            timezone: draft.timezone,
            scopeSummary: draft.scopeSummary,
            deliverables: draft.deliverables,
            budget: draft.budget,
            source,
        });
        if (!created.ok) return created;

        const id = created.data.id;
        const [contacts, docs] = await Promise.all([
            draft.kind === "client" ? this.projects.addContacts(id, companyId, draft.contacts) : Promise.resolve(ok(null)),
            this.projects.attachDocuments(id, companyId, user.id, documents),
        ]);
        // The project exists either way; anything that didn't save shows up as an outstanding item.
        const warnings = [contacts, docs].flatMap((r) => (r.ok ? [] : [r.error.message]));
        return ok({ id, warnings });
    }

    async updateDetails(projectId: string, draft: ProjectDraft): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const updated = await this.projects.update(projectId, {
            name: draft.name,
            kind: draft.kind,
            clientName: draft.kind === "client" ? draft.clientName : null,
            description: draft.description,
            startDate: draft.startDate,
            endDate: draft.endDate,
            timezone: draft.timezone,
            scopeSummary: draft.scopeSummary,
            deliverables: draft.deliverables,
            budget: draft.budget,
        });
        if (!updated.ok) return updated;
        if (draft.kind === "client" && draft.contacts.length) return this.projects.addContacts(projectId, project.companyId, draft.contacts);
        return ok(null);
    }

    async addDocuments(user: AuthUser, projectId: string, files: File[]): Promise<Result<{ errors: string[] }>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const { stored, errors } = await this.uploadDocuments(project.companyId, projectId, files);
        const attached = await this.projects.attachDocuments(projectId, project.companyId, user.id, stored);
        if (!attached.ok) return attached;
        return ok({ errors });
    }

    private async toAIDocument(file: StoredFile): Promise<AIDocument | null> {
        const downloaded = await this.storage.download(file.path);
        if (!downloaded.ok) return null;
        const { bytes } = downloaded.data;
        if (file.mimeType === "application/pdf") return { name: file.fileName, kind: "pdf", base64: Buffer.from(bytes).toString("base64") };
        if (file.mimeType.includes("wordprocessingml")) {
            try {
                const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
                return { name: file.fileName, kind: "text", text: value.slice(0, MAX_TEXT_CHARS) };
            } catch {
                return null;
            }
        }
        if (file.mimeType.startsWith("text/")) return { name: file.fileName, kind: "text", text: new TextDecoder().decode(bytes).slice(0, MAX_TEXT_CHARS) };
        return null; // old .doc files are stored but can't be read by AI
    }
}
