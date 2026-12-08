import { type CompanyRecord, WorkspaceConfig } from "@/server/domain/company";
import { type FillResult, type StoredReading, applyFill, fillFromReadings, withoutMoney } from "@/server/domain/document-reading";
import { type HealthSettings, readHealthSettings } from "@/server/domain/health";
import {
    type CreateProjectInput,
    type ProjectDetails,
    type ProjectRecord,
    type SetupItem,
    type SetupKey,
    type SetupStep,
    type SetupValues,
    isSetupStep,
    parseAmount,
    readSetupValues,
    setupItems,
    toCreateInput,
} from "@/server/domain/project";
import type { AuthUser } from "@/server/domain/user";
import type { DocumentStorage, ProjectRepository, SetupDraftRecord, StoredFile } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
import type { ClientService } from "@/server/services/client-service";
import type { LimitsService } from "@/server/services/limits-service";
import type { PeopleService } from "@/server/services/people-service";
import type { ReadingService } from "@/server/services/reading-service";

export const MAX_DOCUMENTS_PER_UPLOAD = 10;

export type ProjectOverview = {
    project: ProjectRecord;
    setup: SetupItem[];
    contacts: { id: string; name: string; email: string | null; role: string | null }[];
    documents: { id: string; fileName: string; mimeType: string | null; sizeBytes: number | null; createdAt: string }[];
};

export type SetupDraft = {
    id: string;
    step: SetupStep;
    route: "manual" | "documents";
    values: SetupValues;
    fill: FillResult | null;
    files: StoredFile[];
    updatedAt: string;
};

export type CreateOutcome = { id: string; warnings: string[] };

const draftFolder = (draftId: string) => `drafts/${draftId}`;
const titleOf = (v: SetupValues) => v.name.trim() || null;

/**
 * Projects (Spec B, M05): the list, step by step creation with drafts, filling details from
 * documents, setup items and editing. Creation orchestrates the client, people and invites
 * services so a project arrives complete in one Create.
 */
export class ProjectService {
    constructor(
        private readonly projects: ProjectRepository,
        private readonly storage: DocumentStorage,
        private readonly ai: AIService,
        private readonly readings: ReadingService,
        private readonly history: ChangeHistoryService,
        private readonly limits: LimitsService,
        private readonly people: PeopleService,
        private readonly clients: ClientService,
    ) {}

    /** Whether AI actions show as on for this workspace (configured, switched on, credits left). */
    async aiAvailable(companyId: string) {
        return (await this.ai.status(companyId)).available;
    }

    /** Same, with the reason when off, so screens can say "Ask your Admin" (M02.05). */
    aiStatus(companyId: string) {
        return this.ai.status(companyId);
    }

    list(companyId: string) {
        return this.projects.listByCompany(companyId);
    }

    /** The Projects list (M05.00): what this person may see, decided by the database. */
    rows(companyId: string) {
        return this.projects.listRows(companyId);
    }

    /** "2 of 2 active projects on the Free plan", and whether New project is allowed now (M05.01 step 1). */
    roomForProject(companyId: string) {
        return this.limits.check(companyId, "active_projects");
    }

    async overview(projectId: string): Promise<ProjectOverview | null> {
        const project = await this.projects.findById(projectId);
        if (!project) return null;
        // Independent reads run in parallel.
        const [facts, contacts, documents] = await Promise.all([
            this.projects.setupFacts(projectId),
            this.projects.listContacts(projectId),
            this.projects.listDocuments(projectId),
        ]);
        const setup = facts ? setupItems(project.id, project.kind, facts) : [];
        return { project, setup, contacts, documents };
    }

    /** Marks a setup item as not needed, or takes the mark back (M05.03). */
    /** How changes to the agreed plan are handled on this project (M07.07.S2); null follows the workspace. */
    async setPlanChanges(user: AuthUser, projectId: string, value: ProjectRecord["planChanges"]): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const saved = await this.projects.setPlanChanges(projectId, value);
        if (saved.ok)
            await this.history.recordPatch(
                { companyId: project.companyId, projectId, changedBy: user.id },
                "project",
                projectId,
                { planChanges: project.planChanges },
                { planChanges: value },
            );
        return saved;
    }

    async markSetup(user: AuthUser, projectId: string, key: SetupKey, on: boolean): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const mark = key === "documents" ? "no_documents" : key === "checkins" ? "no_checkins" : null;
        if (!mark) return fail("invalid", "That item can't be marked.");
        const marks = { ...project.setupMarks, [mark]: on };
        const saved = await this.projects.setMarks(projectId, marks);
        if (saved.ok)
            await this.history.recordPatch(
                { companyId: project.companyId, projectId, changedBy: user.id },
                "project",
                projectId,
                { [mark]: project.setupMarks[mark] ?? false },
                { [mark]: on },
            );
        return saved;
    }

    /* ------------------------------ Drafts (M05.04) ------------------------------ */

    async drafts(companyId: string) {
        return (await this.projects.listDrafts(companyId)).map((d) => ({
            id: d.id,
            title: d.title,
            step: isSetupStep(d.step) ? d.step : ("client" as SetupStep),
            updatedAt: d.updatedAt,
            createdAt: d.createdAt,
        }));
    }

    async startDraft(companyId: string, route: "manual" | "documents", values: SetupValues, step: SetupStep = "client"): Promise<Result<{ id: string }>> {
        return this.projects.createDraft(companyId, { step, route, title: titleOf(values), values });
    }

    async draft(companyId: string, draftId: string): Promise<SetupDraft | null> {
        const d = await this.projects.findDraft(draftId);
        if (!d || d.companyId !== companyId) return null;
        return this.toDraft(d);
    }

    private async toDraft(d: SetupDraftRecord): Promise<SetupDraft> {
        const files = await this.storage.list(d.companyId, draftFolder(d.id));
        return {
            id: d.id,
            step: isSetupStep(d.step) ? d.step : "client",
            route: d.route,
            values: readSetupValues(d.values),
            fill: (d.fill as FillResult | null) ?? null,
            files,
            updatedAt: d.updatedAt,
        };
    }

    /** Autosave: the steps call this as the PM types. */
    async saveDraft(draftId: string, step: SetupStep, values: SetupValues, companyId?: string) {
        // Someone who can't see budgets can't set one either (budget visibility).
        if (companyId && !(await this.projects.canSeeDraftBudget(companyId))) values = { ...values, budgetAmount: "", budgetCurrency: "", budgetNote: "" };
        return this.projects.saveDraft(draftId, { step, values, title: titleOf(values) });
    }

    /** Whether the person setting up a project may see a budget before it exists. */
    canSeeDraftBudget(companyId: string) {
        return this.projects.canSeeDraftBudget(companyId);
    }

    /** Who sees this project's budget; null follows the workspace. */
    async setBudgetVisibility(user: AuthUser, projectId: string, rule: ProjectRecord["budgetVisibility"]): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const saved = await this.projects.setBudgetVisibility(projectId, rule);
        if (saved.ok)
            await this.history.recordPatch(
                { companyId: project.companyId, projectId, changedBy: user.id },
                "project",
                projectId,
                { budgetVisibility: project.budgetVisibility },
                { budgetVisibility: rule },
            );
        return saved;
    }

    async discardDraft(companyId: string, draftId: string): Promise<Result<null>> {
        const files = await this.storage.list(companyId, draftFolder(draftId));
        await Promise.all(files.map((f) => this.storage.remove(f.path)));
        return this.projects.deleteDraft(draftId);
    }

    async uploadToDraft(companyId: string, draftId: string, files: File[]): Promise<{ stored: StoredFile[]; errors: string[] }> {
        const existing = await this.storage.list(companyId, draftFolder(draftId));
        const room = Math.max(0, MAX_DOCUMENTS_PER_UPLOAD - existing.length);
        const results = await Promise.all(files.slice(0, room).map((f) => this.storage.upload(companyId, draftFolder(draftId), f)));
        const stored: StoredFile[] = [];
        const errors: string[] =
            files.length > room ? [`A project can start with up to ${MAX_DOCUMENTS_PER_UPLOAD} documents. Add more after it's created.`] : [];
        results.forEach((r) => (r.ok ? stored.push(r.data) : errors.push(r.error.message)));
        if (stored.length) await this.projects.saveDraft(draftId, { route: "documents" });
        return { stored, errors };
    }

    async removeDraftFile(companyId: string, draftId: string, path: string): Promise<Result<null>> {
        // Only files inside this draft's own folder.
        if (!path.startsWith(`${companyId}/${draftFolder(draftId)}/`)) return fail("invalid", "That file isn't part of this project.");
        return this.storage.remove(path);
    }

    /** The people the People step can add. */
    setupPeople(companyId: string) {
        return this.projects.setupPeople(companyId);
    }

    /* ------------------------ Fill details from documents (M05.01.S2) ------------------------ */

    /**
     * Reads the draft's documents (each document once: a file already read is reused, never
     * paid for again) and fills the steps with suggestions. Fields the PM typed are kept.
     */
    async fillFromDocuments(
        user: AuthUser,
        company: CompanyRecord,
        draftId: string,
    ): Promise<Result<{ fill: FillResult; values: SetupValues; filled: string[] }>> {
        const draft = await this.draft(company.id, draftId);
        if (!draft) return fail("not_found", "This draft no longer exists. Start a new project.");
        if (draft.files.length === 0) return fail("no_documents", "Upload at least one document first.");

        const status = await this.ai.status(company.id);
        const previous = new Map((await this.readings.repository.readingsForDraft(draftId)).map((r) => [r.storagePath, r]));
        const toRead = draft.files.filter((f) => !previous.has(f.path));
        if (toRead.length && !status.available) return fail(status.reason, status.message);

        const fresh = await Promise.all(toRead.map((f) => this.readings.read(user, company.id, f, { draftId, projectId: null, documentId: null })));
        const failed = fresh.find((r) => !r.ok);
        if (failed && !failed.ok && fresh.every((r) => !r.ok)) return failed;

        const seesBudget = await this.projects.canSeeDraftBudget(company.id);
        const readings: StoredReading[] = [
            ...draft.files.flatMap((f) => (previous.has(f.path) ? [previous.get(f.path)!] : [])),
            ...fresh.flatMap((r) => (r.ok ? [r.data] : [])),
        ].map((r) => (seesBudget || !r.reading ? r : { ...r, reading: withoutMoney(r.reading) }));
        const fill = fillFromReadings(readings, await this.clients.list(company.id));
        if (failed && !failed.ok) fill.problems.unshift(`Some documents weren't read: ${failed.error.message}`);
        const applied = fill.notProject ? { values: draft.values, filled: [] } : applyFill(draft.values, fill);
        const saved = await this.projects.saveDraft(draftId, { fill, values: applied.values, title: titleOf(applied.values), route: "documents" });
        if (!saved.ok) return saved;
        return ok({ fill, values: applied.values, filled: applied.filled });
    }

    /* ------------------------------ Create (M05.01) ------------------------------ */

    /**
     * Creates the project from the draft: client (created inline when new), project, documents,
     * the AI reading, team, client people and invites. The project exists even if a later part
     * fails; what didn't save becomes a warning and stays a setup item. The draft is kept until
     * the project exists, so nothing is lost.
     */
    async create(user: AuthUser, company: CompanyRecord, draftId: string): Promise<Result<CreateOutcome>> {
        const draft = await this.draft(company.id, draftId);
        if (!draft) return fail("not_found", "This draft no longer exists. Start a new project.");
        const checked = toCreateInput(draft.values);
        if (!checked.ok) return fail("invalid", checked.problems[0].message, { step: checked.problems[0].step });
        const input = checked.input;

        // Limit first: another PM may have created a project while this one was being set up.
        const room = await this.limits.check(company.id, "active_projects");
        if (!room.allowed) return fail("limit", room.message ?? "Your workspace has reached its active project limit.");

        const clientOrgId = await this.resolveClient(user, company, input);
        if (!clientOrgId.ok) return clientOrgId;

        const created = await this.projects.create({
            companyId: company.id,
            createdBy: user.id,
            name: input.name,
            kind: input.kind,
            clientOrgId: clientOrgId.data,
            description: null,
            startDate: input.startDate,
            endDate: input.endDate,
            timezone: input.timezone,
            clientTimezone: input.clientTimezone,
            scopeSummary: input.scopeSummary,
            deliverables: input.deliverables,
            budgetAmount: input.budgetAmount,
            budgetCurrency: input.budgetCurrency,
            budgetNote: input.budgetNote,
            source: draft.files.length ? "documents" : "manual",
        });
        if (!created.ok) {
            if (created.error.code === "limit") return fail("limit", room.message ?? created.error.message);
            return created;
        }
        const projectId = created.data.id;
        const project = { id: projectId, name: input.name };
        // The budget lives apart from the project; only people who may see it write it (budget visibility).
        if (input.budgetAmount !== null || input.budgetNote)
            await this.projects.saveBudget(
                projectId,
                company.id,
                { amount: input.budgetAmount, currency: input.budgetCurrency, note: input.budgetNote },
                user.id,
            );
        await this.history.recordEvent({ companyId: company.id, projectId, changedBy: user.id }, "project", projectId, "created", input.name);

        const warnings: string[] = [];
        // Documents and what AI read from them move to the project.
        const visibility = WorkspaceConfig.fromStored(company.settings).projects.documentVisibility;
        const attached = await this.projects.attachDocuments(projectId, company.id, user.id, draft.files, visibility);
        if (!attached.ok) warnings.push(attached.error.message);
        else await this.readings.repository.linkReadings(draftId, projectId, new Map(attached.data.map((d) => [d.path, d.id])));
        // A single budget in the documents is kept even when this PM can't see budgets (the COO still does).
        if (draft.files.length) await this.projects.adoptReadingBudget(projectId);

        warnings.push(...(await this.addPeople(user, company, project, input)));

        await this.projects.deleteDraft(draftId);
        return ok({ id: projectId, warnings });
    }

    /** An existing organisation, or the one typed inline (with "Did you mean Flick?" first). */
    private async resolveClient(user: AuthUser, company: CompanyRecord, input: CreateProjectInput): Promise<Result<string | null>> {
        if (input.kind === "internal") return ok(null);
        if (input.clientOrgId) return ok(input.clientOrgId);
        if (!input.newClient) return fail("invalid", "Choose the client, or add a new one.", { step: "client" });
        const created = await this.clients.create(
            user,
            company,
            { name: input.newClient.name, website: input.newClient.website },
            input.newClient.confirmedNew,
        );
        if (!created.ok) return fail(created.error.code, created.error.message, { ...(created.error.fieldErrors ?? {}), step: "client" });
        return ok(created.data.id);
    }

    private async addPeople(user: AuthUser, company: CompanyRecord, project: { id: string; name: string }, input: CreateProjectInput): Promise<string[]> {
        const warnings: string[] = [];
        for (const m of input.team.filter((t) => t.userId !== user.id)) {
            const r = await this.people.addToProject(user, company, project, m.userId, m.role);
            if (!r.ok && r.error.code !== "already") warnings.push(r.error.message);
        }
        for (const role of ["member", "pm"] as const) {
            const emails = input.teamInvites.filter((i) => i.role === role).map((i) => i.email);
            if (emails.length === 0) continue;
            const r = await this.people.inviteInternal(
                user,
                company,
                { emails: emails.join(", "), role: "member", projectRoles: { [project.id]: role }, note: "" },
                new Map([[project.id, project.name]]),
            );
            if (!r.ok) warnings.push(r.error.message);
            else warnings.push(...r.data.filter((x) => x.status === "failed" || x.status === "invalid").map((x) => `${x.email}: ${x.message}`));
        }
        for (const c of input.clientUsers) {
            const r = await this.people.addToProject(user, company, project, c.userId, "client");
            if (!r.ok && r.error.code !== "already") warnings.push(r.error.message);
        }
        const project_ = await this.projects.findById(project.id);
        for (const c of input.clientInvites) {
            if (!project_?.clientOrgId) break;
            const r = await this.people.inviteClient(
                user,
                company,
                {
                    clientId: project_.clientOrgId,
                    email: c.email,
                    name: c.name,
                    role: "project_member",
                    approver: c.approver,
                    projectIds: [project.id],
                    note: "",
                },
                true,
            );
            if (!r.ok) warnings.push(`${c.email}: ${r.error.message}`);
        }
        return warnings;
    }

    /* ------------------------------ Health note and thresholds (M05.05) ------------------------------ */

    /** A note beside the calculated health ("Client agreed new date verbally"). It never changes the health. */
    async setHealthNote(user: AuthUser, projectId: string, note: string | null): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const clean = note?.trim().slice(0, 500) || null;
        const saved = await this.projects.setHealthNote(projectId, clean, user.id);
        if (saved.ok)
            await this.history.recordPatch(
                { companyId: project.companyId, projectId, changedBy: user.id },
                "project",
                projectId,
                { healthNote: project.healthNote?.text ?? null },
                { healthNote: clean },
            );
        return saved;
    }

    async setHealthSettings(user: AuthUser, projectId: string, settings: HealthSettings): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const clean = readHealthSettings(settings);
        const saved = await this.projects.setHealthSettings(projectId, clean);
        if (saved.ok)
            await this.history.recordPatch(
                { companyId: project.companyId, projectId, changedBy: user.id },
                "project",
                projectId,
                { healthSettings: readHealthSettings(project.healthSettings) },
                { healthSettings: clean },
            );
        return saved;
    }

    /** M14.02: the PM may hide the status from the client portal; clients then see what's planned and done only. */
    async setClientStatusHidden(user: AuthUser, projectId: string, hidden: boolean): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const saved = await this.projects.setClientStatusHidden(projectId, hidden);
        if (saved.ok && project.clientStatusHidden !== hidden)
            await this.history.recordPatch(
                { companyId: project.companyId, projectId, changedBy: user.id },
                "project",
                projectId,
                { clientStatusHidden: project.clientStatusHidden },
                { clientStatusHidden: hidden },
            );
        return saved;
    }

    /* ------------------------------ Archive, restore, delete (M05.10) ------------------------------ */

    /** Archive makes the project read only; Restore brings it back (refused over the active project limit). */
    async archive(user: AuthUser, projectId: string, restore = false): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const r = await this.projects.lifecycle(restore ? "restore" : "archive", projectId);
        if (r.ok)
            await this.history.recordEvent(
                { companyId: project.companyId, projectId, changedBy: user.id },
                "project",
                projectId,
                restore ? "restored" : "archived",
                project.name,
            );
        return r;
    }

    /** Delete after typing the name. It disappears for everyone; Admins can restore it for 30 days. */
    async remove(user: AuthUser, projectId: string, typedName: string): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        if (typedName.trim() !== project.name.trim())
            return fail("name_mismatch", "Type the project's name exactly to delete it.", { name: "Type the name exactly as shown." });
        const r = await this.projects.lifecycle("delete", projectId, typedName);
        if (r.ok)
            await this.history.recordEvent({ companyId: project.companyId, projectId, changedBy: user.id }, "project", projectId, "deleted", project.name);
        return r;
    }

    async restoreDeleted(user: AuthUser, companyId: string, projectId: string): Promise<Result<null>> {
        const r = await this.projects.lifecycle("restore_deleted", projectId);
        if (r.ok) await this.history.recordEvent({ companyId, projectId, changedBy: user.id }, "project", projectId, "restored_after_delete", null);
        return r;
    }

    deletedProjects(companyId: string) {
        return this.projects.deletedProjects(companyId);
    }

    /** For a project page that can't be opened: was it deleted ("no longer available") or never yours? */
    availability(projectId: string) {
        return this.projects.availability(projectId);
    }

    /* ------------------------------ Edit (M05.09) ------------------------------ */

    async updateDetails(user: AuthUser, projectId: string, details: ProjectDetails): Promise<Result<null>> {
        const project = await this.projects.findById(projectId);
        if (!project) return fail("not_found", "We couldn't find that project.");
        const amount = parseAmount(details.budgetAmount);
        const budget = {
            amount: Number.isNaN(amount) ? null : amount,
            currency: amount === null || Number.isNaN(amount) ? null : details.budgetCurrency || null,
            note: details.budgetNote || null,
        };
        const patch = {
            name: details.name,
            startDate: details.startDate,
            endDate: details.endDate,
            timezone: details.timezone,
            clientTimezone: project.kind === "client" ? details.clientTimezone : null,
            scopeSummary: details.scopeSummary,
            deliverables: details.deliverables,
        };
        const updated = await this.projects.update(projectId, patch);
        if (!updated.ok) return updated;
        const before = { ...project } as unknown as Record<string, unknown>;
        const after: Record<string, unknown> = { ...patch };
        // Only people who see the budget change it. History notes that it changed, never the amounts, since more people read history.
        if (project.canSeeBudget) {
            const saved = await this.projects.saveBudget(projectId, project.companyId, budget, user.id);
            if (!saved.ok) return saved;
            const changed =
                budget.amount !== project.budgetAmount ||
                (budget.amount !== null && budget.currency !== project.budgetCurrency) ||
                (budget.note ?? null) !== (project.budgetNote ?? null);
            if (changed) {
                before.budget = "earlier budget";
                after.budget = "changed";
            }
        }
        await this.history.recordPatch({ companyId: project.companyId, projectId, changedBy: user.id }, "project", projectId, before, after);
        return ok(null);
    }
}
