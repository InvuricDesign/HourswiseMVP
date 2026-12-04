import "server-only";
import { z } from "zod";
import { WEEKDAYS, WorkspaceSettings } from "@/server/domain/company";
import { type Baseline, type PlanItem, type PlanItemType, PlanGraph, type PlanSnapshot, samePlan, WorkCalendar, fromDay, isScheduled, toDay } from "@/server/domain/plan";
import type { ProjectRecord } from "@/server/domain/project";
import type { AuthUser } from "@/server/domain/user";
import type { AIProvider, NewPlanItem, PlanRepository, ProjectRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { DocumentReader } from "@/server/services/document-reader";

/** Everything the plan screen needs, computed on the server. */
export type PlanView = {
    project: Pick<ProjectRecord, "id" | "name" | "startDate" | "endDate" | "status">;
    items: PlanItem[];
    dependencies: { id: string; predecessorId: string; successorId: string }[];
    phaseSpans: Record<string, { startDate: string | null; endDate: string | null }>;
    critical: string[];
    slack: Record<string, number>;
    violations: { predecessorId: string; successorId: string }[];
    span: { start: string | null; end: string | null };
    workingDays: number[];
    approvalProblems: string[];
    baseline: Baseline | null;
    /** True when there is a baseline and the plan has changed since it was approved. */
    changedSinceBaseline: boolean;
    aiAvailable: boolean;
};

export const planItemInputSchema = z.object({
    type: z.enum(["phase", "milestone", "deliverable", "task"]),
    parentId: z.string().uuid().nullable().default(null),
    title: z.string().trim().min(1, "Give it a name.").max(200, "Use 200 characters or fewer."),
    description: z.string().trim().max(2000).nullable().default(null),
    ownerName: z.string().trim().max(120).nullable().default(null),
    sourceRequirement: z.string().trim().max(300).nullable().default(null),
    startDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .nullable()
        .default(null),
    endDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .nullable()
        .default(null),
});
export type PlanItemInput = z.infer<typeof planItemInputSchema>;

const aiPlanSchema = z.object({
    phases: z
        .array(
            z.object({
                title: z.string().min(1).max(200),
                items: z
                    .array(
                        z.object({
                            key: z.string().min(1).max(40),
                            type: z.enum(["milestone", "deliverable", "task"]),
                            title: z.string().min(1).max(200),
                            startOffsetWorkdays: z.number().int().min(0).max(1000),
                            durationWorkdays: z.number().int().min(0).max(250),
                            ownerRole: z.string().max(80).nullable().optional(),
                            sourceRequirement: z.string().max(300).nullable().optional(),
                            dependsOn: z.array(z.string()).max(10).optional().default([]),
                        }),
                    )
                    .max(30),
            }),
        )
        .min(1)
        .max(8),
    assumptions: z.array(z.string().max(300)).max(8).optional().default([]),
});

const DEFAULT_DURATION: Record<Exclude<PlanItemType, "phase">, number> = { task: 4, deliverable: 4, milestone: 0 };

/** Project planning (W02 TF02): build, AI draft, dependencies, approve to baseline. */
export class PlanService {
    constructor(
        private readonly plans: PlanRepository,
        private readonly projects: ProjectRepository,
        private readonly reader: DocumentReader,
        private readonly ai: AIProvider,
    ) {}

    /** Working days from the workspace settings, as 0 (Mon) to 6 (Sun). */
    static calendarFor(settings: unknown) {
        const days = WorkspaceSettings.fromStored(settings).toJSON().workingDays.map((d) => WEEKDAYS.indexOf(d));
        return { calendar: new WorkCalendar(days), workingDays: days };
    }

    async view(projectId: string, workspaceSettings: unknown): Promise<PlanView | null> {
        const project = await this.projects.findById(projectId);
        if (!project) return null;
        const [snapshot, baseline] = await Promise.all([this.plans.load(projectId), this.plans.latestBaseline(projectId)]);
        const { calendar, workingDays } = PlanService.calendarFor(workspaceSettings);
        const graph = new PlanGraph(snapshot.items, snapshot.dependencies, calendar);
        const analysis = graph.analyse();
        const phaseSpans: PlanView["phaseSpans"] = {};
        snapshot.items.filter((i) => i.type === "phase").forEach((p) => (phaseSpans[p.id] = graph.phaseSpan(p.id)));
        return {
            project: { id: project.id, name: project.name, startDate: project.startDate, endDate: project.endDate, status: project.status },
            items: snapshot.items,
            dependencies: snapshot.dependencies,
            phaseSpans,
            critical: [...analysis.critical],
            slack: Object.fromEntries(analysis.slack),
            violations: analysis.violations.map((v) => ({ predecessorId: v.predecessorId, successorId: v.successorId })),
            span: { start: analysis.start, end: analysis.end },
            workingDays,
            approvalProblems: graph.approvalProblems(),
            baseline,
            changedSinceBaseline: baseline ? !samePlan(snapshot, baseline.snapshot) : false,
            aiAvailable: this.ai.isConfigured,
        };
    }

    async addItem(projectId: string, companyId: string, input: PlanItemInput, settings: unknown): Promise<Result<{ id: string }>> {
        const snapshot = await this.plans.load(projectId);
        const parent = input.parentId ? snapshot.items.find((i) => i.id === input.parentId) : null;
        if (input.type === "phase" && input.parentId) return fail("invalid", "Phases can't sit inside other items.");
        if (input.parentId && parent?.type !== "phase") return fail("invalid", "Items can only be added inside a phase.");

        let { startDate, endDate } = input;
        if (input.type !== "phase" && (!startDate || !endDate)) {
            // Sensible default: start after the last item in the same phase, on a working day.
            const { calendar } = PlanService.calendarFor(settings);
            const project = await this.projects.findById(projectId);
            const siblings = snapshot.items.filter((i) => i.parentId === input.parentId && isScheduled(i));
            const after = siblings.length ? Math.max(...siblings.map((i) => toDay(i.endDate!))) + 1 : project?.startDate ? toDay(project.startDate) : toDay(new Date().toISOString().slice(0, 10));
            const start = calendar.nextWorkingDay(after);
            startDate = startDate ?? fromDay(start);
            endDate = endDate ?? fromDay(calendar.addWorkingDays(toDay(startDate), DEFAULT_DURATION[input.type]));
        }
        if (startDate && endDate && endDate < startDate) return fail("invalid", "The end date is before the start date.", { endDate: "The end date is before the start date." });

        const order = snapshot.items.reduce((m, i) => Math.max(m, i.sortOrder), 0) + 1;
        const added = await this.plans.addItems(projectId, companyId, [
            {
                key: "new",
                parentId: input.parentId,
                type: input.type,
                title: input.title,
                description: input.description,
                ownerName: input.ownerName,
                sourceRequirement: input.sourceRequirement,
                startDate: input.type === "phase" ? null : startDate,
                endDate: input.type === "phase" ? null : endDate,
                sortOrder: order,
                createdByAi: false,
            },
        ]);
        if (!added.ok) return added;
        return ok({ id: added.data.get("new")! });
    }

    /** Saves changes; if dates moved, dependents are pushed later to keep the order of work. */
    async updateItem(projectId: string, itemId: string, patch: Partial<PlanItemInput>, settings: unknown): Promise<Result<{ shifted: number }>> {
        if (patch.startDate && patch.endDate && patch.endDate < patch.startDate) return fail("invalid", "The end date is before the start date.", { endDate: "The end date is before the start date." });
        const updated = await this.plans.updateItem(itemId, {
            ...(patch.title !== undefined && { title: patch.title }),
            ...(patch.description !== undefined && { description: patch.description }),
            ...(patch.ownerName !== undefined && { ownerName: patch.ownerName }),
            ...(patch.sourceRequirement !== undefined && { sourceRequirement: patch.sourceRequirement }),
            ...(patch.startDate !== undefined && { startDate: patch.startDate }),
            ...(patch.endDate !== undefined && { endDate: patch.endDate }),
        });
        if (!updated.ok) return updated;
        if (patch.startDate === undefined && patch.endDate === undefined) return ok({ shifted: 0 });
        return this.shiftFrom(projectId, itemId, settings);
    }

    deleteItem(itemId: string) {
        return this.plans.deleteItem(itemId);
    }

    async addDependency(projectId: string, companyId: string, predecessorId: string, successorId: string, settings: unknown): Promise<Result<{ shifted: number }>> {
        const snapshot = await this.plans.load(projectId);
        const graph = new PlanGraph(snapshot.items, snapshot.dependencies);
        const pred = graph.get(predecessorId);
        const succ = graph.get(successorId);
        if (!pred || !succ) return fail("not_found", "We couldn't find one of those items.");
        if (pred.type === "phase" || succ.type === "phase") return fail("invalid", "Link tasks, milestones or deliverables, not whole phases.");
        if (graph.wouldCreateCycle(predecessorId, successorId)) return fail("cycle", `That would create a loop: "${pred.title}" already depends on "${succ.title}".`);
        const added = await this.plans.addDependency(projectId, companyId, predecessorId, successorId);
        if (!added.ok) return added;
        return this.shiftFrom(projectId, predecessorId, settings);
    }

    removeDependency(predecessorId: string, successorId: string) {
        return this.plans.removeDependency(predecessorId, successorId);
    }

    /** Moves every item that starts before its dependencies finish (one pass, topological order). */
    async fixOrder(projectId: string, settings: unknown): Promise<Result<{ shifted: number }>> {
        const snapshot = await this.plans.load(projectId);
        const { calendar } = PlanService.calendarFor(settings);
        const graph = new PlanGraph(snapshot.items, snapshot.dependencies, calendar);
        const roots = snapshot.items.filter((i) => graph.predecessorsOf(i.id).size === 0).map((i) => i.id);
        // A virtual pass from every root covers the whole graph; changes are merged by id.
        const changes = new Map<string, { id: string; startDate: string; endDate: string }>();
        let current = snapshot.items;
        for (const root of roots) {
            const g = new PlanGraph(current, snapshot.dependencies, calendar);
            for (const c of g.shiftDependents(root)) {
                changes.set(c.id, c);
                current = current.map((i) => (i.id === c.id ? { ...i, startDate: c.startDate, endDate: c.endDate } : i));
            }
        }
        if (changes.size === 0) return ok({ shifted: 0 });
        const saved = await this.plans.updateDates([...changes.values()]);
        return saved.ok ? ok({ shifted: changes.size }) : saved;
    }

    private async shiftFrom(projectId: string, itemId: string, settings: unknown): Promise<Result<{ shifted: number }>> {
        const snapshot = await this.plans.load(projectId);
        const { calendar } = PlanService.calendarFor(settings);
        const changes = new PlanGraph(snapshot.items, snapshot.dependencies, calendar).shiftDependents(itemId);
        if (changes.length === 0) return ok({ shifted: 0 });
        const saved = await this.plans.updateDates(changes);
        return saved.ok ? ok({ shifted: changes.length }) : saved;
    }

    /**
     * AI drafts a plan from the project's documents and details. Replaces the current
     * draft plan (the caller confirms first). The PM reviews and edits before approving.
     */
    async generateWithAI(project: ProjectRecord, companyId: string, settings: unknown, note: string | null): Promise<Result<{ items: number; assumptions: string[] }>> {
        if (!this.ai.isConfigured) return fail("ai_unavailable", "AI isn't switched on yet. Build the plan manually instead.");

        const files = await this.projects.listDocumentFiles(project.id);
        const hasDetails = Boolean(project.scopeSummary || project.deliverables.length || project.description);
        if (files.length === 0 && !hasDetails) {
            return fail("insufficient", "There isn't enough to plan from yet. Upload the SOW or PRD, or add scope and deliverables to the project, or build the plan manually.");
        }

        const documents = await this.reader.read(files);
        const { calendar } = PlanService.calendarFor(settings);
        const startDay = calendar.nextWorkingDay(project.startDate ? toDay(project.startDate) : toDay(new Date().toISOString().slice(0, 10)));
        const endDay = project.endDate ? toDay(project.endDate) : null;
        const available = endDay ? calendar.index(endDay) - calendar.index(startDay) : null;

        const result = await this.ai.askJSON({
            system: [
                "You are an experienced delivery manager drafting a project plan for Hourswise, a tool for project managers.",
                "Plan only work the documents and details support. Group work into 3 to 7 phases in delivery order. Each phase has tasks, deliverables and milestones.",
                "Timing is in working days from the project start: startOffsetWorkdays (0 = first day) and durationWorkdays (milestones are 0).",
                available !== null ? `The whole plan must fit within ${available} working days.` : "Estimate realistic durations.",
                "Give each item a short unique key. dependsOn lists keys of items that must finish first; only add real dependencies.",
                "sourceRequirement quotes or names the requirement in the documents that the item delivers, when there is one.",
                "assumptions lists up to 5 things you assumed because the documents didn't say, in plain short sentences without dashes.",
            ].join(" "),
            prompt: [
                `Project: ${project.name}`,
                project.clientName ? `Client: ${project.clientName}` : "Internal project",
                project.description ? `Description: ${project.description}` : "",
                project.scopeSummary ? `Scope: ${project.scopeSummary}` : "",
                project.deliverables.length ? `Deliverables: ${project.deliverables.join("; ")}` : "",
                note ? `The PM added: ${note}` : "",
                'Return {"phases":[{"title":"","items":[{"key":"","type":"task","title":"","startOffsetWorkdays":0,"durationWorkdays":3,"ownerRole":"","sourceRequirement":"","dependsOn":[]}]}],"assumptions":[]}',
            ]
                .filter(Boolean)
                .join("\n"),
            documents,
            schema: aiPlanSchema,
            maxTokens: 8000,
            timeoutMs: 150_000,
        });
        if (!result.ok) return fail("ai_unavailable", result.message);

        // Turn working day offsets into dates on the workspace calendar.
        const items: (NewPlanItem & { key: string })[] = [];
        const keyOf = new Map<string, string>();
        let order = 1;
        result.data.phases.forEach((phase, p) => {
            const phaseKey = `phase-${p}`;
            items.push({ key: phaseKey, parentId: null, type: "phase", title: phase.title, description: null, ownerName: null, sourceRequirement: null, startDate: null, endDate: null, sortOrder: order++, createdByAi: true });
            for (const it of phase.items) {
                const key = `item-${p}-${it.key}`;
                keyOf.set(it.key, key);
                const start = calendar.addWorkingDays(startDay, it.startOffsetWorkdays);
                const end = calendar.addWorkingDays(start, it.type === "milestone" ? 0 : Math.max(0, it.durationWorkdays - 1));
                items.push({
                    key,
                    parentId: phaseKey,
                    type: it.type,
                    title: it.title,
                    description: null,
                    ownerName: it.ownerRole || null,
                    sourceRequirement: it.sourceRequirement || null,
                    startDate: fromDay(start),
                    endDate: fromDay(end),
                    sortOrder: order++,
                    createdByAi: true,
                });
            }
        });

        const cleared = await this.plans.clear(project.id);
        if (!cleared.ok) return cleared;
        const saved = await this.plans.addItems(project.id, companyId, items);
        if (!saved.ok) return saved;
        const ids = saved.data;

        // Add dependencies one by one, skipping any that AI got wrong (unknown keys or loops).
        const snapshot: PlanSnapshot = await this.plans.load(project.id);
        let graph = new PlanGraph(snapshot.items, snapshot.dependencies);
        const links: [string, string][] = [];
        for (const phase of result.data.phases) {
            for (const it of phase.items) {
                const succ = ids.get(keyOf.get(it.key)!);
                for (const dep of it.dependsOn) {
                    const pred = ids.get(keyOf.get(dep) ?? "");
                    if (!pred || !succ || graph.wouldCreateCycle(pred, succ)) continue;
                    links.push([pred, succ]);
                    graph = new PlanGraph(graph.items, [...graph.dependencies, { id: `${pred}:${succ}`, predecessorId: pred, successorId: succ }]);
                }
            }
        }
        await Promise.all(links.map(([pred, succ]) => this.plans.addDependency(project.id, companyId, pred, succ)));
        await this.fixOrder(project.id, settings);

        return ok({ items: items.filter((i) => i.type !== "phase").length, assumptions: result.data.assumptions });
    }

    async clear(projectId: string) {
        return this.plans.clear(projectId);
    }

    /** Approve the plan: saved as the baseline that later progress is compared against. */
    async approve(user: AuthUser, projectId: string, companyId: string, settings: unknown): Promise<Result<{ version: number }>> {
        const snapshot = await this.plans.load(projectId);
        const { calendar } = PlanService.calendarFor(settings);
        const problems = new PlanGraph(snapshot.items, snapshot.dependencies, calendar).approvalProblems();
        if (problems.length) return fail("not_ready", problems.join(" "));
        const saved = await this.plans.saveBaseline(projectId, companyId, user.id, snapshot);
        if (!saved.ok) return saved;
        await this.projects.setStatus(projectId, "active");
        return saved;
    }
}
