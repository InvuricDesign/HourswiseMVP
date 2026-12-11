import { z } from "zod";
import {
    CLIENT_LEVEL_LABELS,
    type ClientLevel,
    clientLevel,
    clientReasons,
    currentPhase,
    nextMilestones,
    workingDaysOverdue,
} from "@/server/domain/client-action";
import type { HealthView } from "@/server/domain/health";
import type { DocumentStorage, PortalAction, PortalPerson, PortalProject, PortalProjectCard, PortalRepository } from "@/server/ports";
import { type Result, fail } from "@/server/result";

/**
 * The client portal (Spec D M14). Client users never read internal tables; every read and write goes through
 * the portal functions in the database, which check access and return client visible data only. The PM's
 * Preview as client (M14.07) reads the same way as a chosen client user and can't change anything.
 */

export type PortalHome = {
    projects: (PortalProjectCard & { label: string | null })[];
    actions: PortalAction[];
    overdue: number;
};

export type PortalProjectView = {
    project: PortalProject;
    label: string | null;
    reasons: string[];
    phase: { id: string; title: string } | null;
    milestones: { id: string; title: string; date: string; moved: boolean }[];
    actions: PortalAction[];
    updates: { kind: string; text: string; at: string }[];
    people: PortalPerson[];
    progress: { planned: number | null; actual: number | null } | null;
    statusAt: string | null;
};

const changeRequestSchema = z.object({
    title: z.string().trim().min(1, "Say what you'd like to change.").max(200, "Keep it under 200 characters."),
    why: z.string().trim().max(5000).nullable().default(null),
    urgency: z.enum(["low", "normal", "high"]).default("normal"),
});

const awaySchema = z
    .object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), backup: z.string().uuid() })
    .nullable();

const levelLabel = (level: string | null | undefined) => (level && level in CLIENT_LEVEL_LABELS ? CLIENT_LEVEL_LABELS[level as ClientLevel] : null);

export class PortalService {
    constructor(
        private readonly repo: PortalRepository,
        private readonly storage: Pick<DocumentStorage, "upload" | "signedUrl">,
    ) {}

    /** Portal home (M14.01): actions across projects (overdue first), then one card per project. */
    async home(companyId: string, today: string): Promise<PortalHome> {
        const [projects, actions] = await Promise.all([this.repo.projects(companyId), this.repo.actions(companyId)]);
        const open = actions.filter((a) => a.status === "open" || a.status === "waiting");
        const isOverdue = (a: PortalAction) => a.status === "open" && !!a.dueDate && a.dueDate < today;
        open.sort(
            (a, b) => Number(isOverdue(b)) - Number(isOverdue(a)) || Number(b.mine) - Number(a.mine) || (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9"),
        );
        return {
            projects: projects.map((p) => ({ ...p, label: p.statusHidden ? null : levelLabel(p.level) })),
            actions: open,
            overdue: open.filter(isOverdue).length,
        };
    }

    /** A project as its client sees it (M14.02 to M14.08). `as` is set only for the PM's preview. */
    async project(companyId: string, projectId: string, today: string, as: string | null = null): Promise<PortalProjectView | null> {
        const project = await this.repo.project(projectId, as);
        if (!project) return null;
        const [actions, updates, people] = await Promise.all([
            this.repo.actions(companyId, projectId, as),
            this.repo.updates(projectId, as),
            project.executive ? this.repo.people(projectId) : Promise.resolve([] as PortalPerson[]),
        ]);
        const overdue = actions.filter((a) => a.status === "open" && workingDaysOverdue(a.dueDate, today) > 0);
        const phase = currentPhase(project.plan, today);
        const label = project.statusHidden ? null : project.hasBaseline ? levelLabel(project.clientStatus?.level) : CLIENT_LEVEL_LABELS.planning;
        return {
            project,
            label,
            reasons: project.statusHidden ? [] : clientReasons({ plan: project.plan, blockers: project.blockers, overdue }),
            phase: phase ? { id: phase.id, title: phase.title } : null,
            milestones: nextMilestones(project.plan, today).map((m) => ({
                id: m.id,
                title: m.title,
                date: m.startDate!,
                moved: !!m.firstStart && m.firstStart !== m.startDate,
            })),
            actions,
            updates,
            people,
            progress: project.clientStatus && !project.statusHidden ? { planned: project.clientStatus.planned, actual: project.clientStatus.actual } : null,
            statusAt: project.clientStatus?.at ?? null,
        };
    }

    respond(actionId: string, response: "approved" | "acknowledged" | "rejected", reason: string | null) {
        return this.repo.respond(actionId, response, reason?.trim() || null);
    }

    /** Upload or Shared elsewhere (M14.04): files become project documents "From client"; the PM confirms receipt. */
    async submit(
        companyId: string,
        action: Pick<PortalAction, "id" | "projectId" | "kind">,
        input: { link: string | null; note: string | null; answers: string[] | null; files: File[] },
    ): Promise<Result<{ waiting: boolean }>> {
        if (input.files.length > 10) return fail("too_many", "Upload up to 10 files at a time.");
        for (const file of input.files) {
            const up = await this.storage.upload(companyId, `client/${action.projectId}`, file);
            if (!up.ok) return up as Result<never>;
            const added = await this.repo.addUpload(action.id, up.data);
            if (!added.ok) return added as Result<never>;
        }
        if (action.kind === "upload" && !input.files.length && !input.link?.trim()) return fail("nothing_shared", "Upload a file or paste a link first.");
        return this.repo.submit(action.id, input.link?.trim() || null, input.note?.trim() || null, input.answers);
    }

    addNote(actionId: string, note: string) {
        return note.trim() ? this.repo.addNote(actionId, note.trim().slice(0, 2000)) : Promise.resolve(fail("note_needed", "Write a short note first."));
    }

    reassign(actionId: string, to: string) {
        return this.repo.reassign(actionId, to);
    }

    /** Request a change (M14.08): arrives as a captured change request for the PM. */
    async requestChange(companyId: string, projectId: string, raw: unknown, files: File[]): Promise<Result<{ id: string; number: number }>> {
        const parsed = changeRequestSchema.safeParse(raw);
        if (!parsed.success) return fail("invalid", parsed.error.issues[0]?.message ?? "Check the request.");
        if (files.length > 5) return fail("too_many", "Attach up to 5 files.");
        const attachments: { path: string; fileName: string }[] = [];
        for (const file of files) {
            const up = await this.storage.upload(companyId, `client/${projectId}`, file);
            if (!up.ok) return up as Result<never>;
            attachments.push({ path: up.data.path, fileName: up.data.fileName });
        }
        return this.repo.requestChange(projectId, { ...parsed.data, attachments });
    }

    /**
     * The status clients see is a snapshot of the team's health view (Ankit, 8 Dec 2026), saved when the team
     * opens the project. The database only rewrites it when it changed or is 15 minutes old.
     */
    async recordStatus(projectId: string, health: HealthView, hidden: boolean): Promise<void> {
        if (hidden) return;
        const level = clientLevel(health.level, health.progress.planned !== null);
        await this.repo.saveClientStatus(projectId, level, health.progress.planned, health.progress.actual).catch(() => undefined);
    }

    /** Client users of a project; the database answers only for a Client Executive of its organisation. */
    people(projectId: string) {
        return this.repo.people(projectId);
    }

    me(companyId: string) {
        return this.repo.me(companyId);
    }

    async setAway(companyId: string, raw: unknown): Promise<Result<null>> {
        const parsed = awaySchema.safeParse(raw);
        if (!parsed.success) return fail("invalid", "Pick the dates and a backup approver.");
        return this.repo.setAway(companyId, parsed.data);
    }

    /** A short lived link to a client visible document. */
    async documentLink(documentId: string, as: string | null = null): Promise<Result<string>> {
        const file = await this.repo.documentFile(documentId, as);
        if (!file) return fail("not_found", "That document isn't available.");
        return this.storage.signedUrl(file.path, file.fileName, true);
    }
}
