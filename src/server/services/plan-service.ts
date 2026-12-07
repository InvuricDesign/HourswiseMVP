import "server-only";
import { z } from "zod";
import { WEEKDAYS, WorkspaceSettings } from "@/server/domain/company";
import { type Baseline, type PlanItem, type PlanItemType, PlanGraph, type PlanSnapshot, samePlan, WorkCalendar, fromDay, isScheduled, toDay } from "@/server/domain/plan";
import type { ProjectRecord } from "@/server/domain/project";
import type { AuthUser } from "@/server/domain/user";
import type { NewPlanItem, PlanRepository, ProjectRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import { parseAIPlan } from "@/server/services/ai-plan-parser";
import type { AIService } from "@/server/services/ai-service";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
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
    /** Company holidays (YYYY-MM-DD), shaded like days off on the chart. */
    holidays: string[];
    approvalProblems: string[];
    baseline: Baseline | null;
    /** An AI draft waiting for the PM to keep or discard it. */
    draft: { assumptions: string[]; createdAt: string } | null;
    /** True when there is a baseline and the plan has changed since it was approved. */
    changedSinceBaseline: boolean;
    aiAvailable: boolean;
    /** Why AI is off, when it is (disabled, out_of_credits, not_configured). */
    aiOffReason: string | null;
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

const aiPlanSchema = z.unknown().transform((raw, ctx) => {
    const plan = parseAIPlan(raw);
    if (!plan) {
        ctx.addIssue({ code: "custom", message: "No usable plan items." });
        return z.NEVER;
    }
    return plan;
});

const DEFAULT_DURATION: Record<Exclude<PlanItemType, "phase">, number> = { task: 4, deliverable: 4, milestone: 0 };

/** Project planning (W02 TF02): build, AI draft, dependencies, approve to baseline. */
export class PlanService {
    constructor(
        private readonly plans: PlanRepository,
        private readonly projects: ProjectRepository,
        private readonly reader: DocumentReader,
        private readonly ai: AIService,
        private readonly history: ChangeHistoryService,
    ) {}

    /** Working days from the workspace settings, as 0 (Mon) to 6 (Sun), and the company's holidays (M02.02). */
    static calendarFor(settings: unknown) {
        const days = WorkspaceSettings.fromStored(settings).toJSON().workingDays.map((d) => WEEKDAYS.indexOf(d));
        const holidays = (settings as { holidays?: unknown } | null)?.holidays;
        const list = Array.isArray(holidays) ? holidays.filter((h): h is string => typeof h === "string") : [];
        return { calendar: new WorkCalendar(days, list), workingDays: days, holidays: list };
    }

    async view(projectId: string, workspaceSettings: unknown): Promise<PlanView | null> {
        const project = await this.projects.findById(projectId);
        if (!project) return null;
        const [snapshot, baseline, draft, ai] = await Promise.all([
            this.plans.load(projectId),
            this.plans.latestBaseline(projectId),
            this.plans.findDraft(projectId),
            this.ai.status(project.companyId),
        ]);
        const { calendar, workingDays, holidays } = PlanService.calendarFor(workspaceSettings);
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
            holidays,
            approvalProblems: graph.approvalProblems(),
            baseline,
            draft: draft ? { assumptions: draft.assumptions, createdAt: draft.createdAt } : null,
            changedSinceBaseline: baseline ? !samePlan(snapshot, baseline.snapshot) : false,
            aiAvailable: ai.available,
            aiOffReason: ai.available ? null : ai.reason,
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
            // Start after the last item in this phase; for a phase's first item, after the phases before it.
            const siblings = snapshot.items.filter((i) => i.parentId === input.parentId && isScheduled(i));
            const earlierPhases = new Set(snapshot.items.filter((i) => i.type === "phase" && parent && i.sortOrder < parent.sortOrder).map((i) => i.id));
            const earlier = snapshot.items.filter((i) => i.parentId && earlierPhases.has(i.parentId) && isScheduled(i));
            const before = siblings.length ? siblings : earlier;
            const after = before.length ? Math.max(...before.map((i) => toDay(i.endDate!))) + 1 : project?.startDate ? toDay(project.startDate) : toDay(new Date().toISOString().slice(0, 10));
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
    async updateItem(user: AuthUser, projectId: string, companyId: string, itemId: string, patch: Partial<PlanItemInput>, settings: unknown): Promise<Result<{ shifted: number }>> {
        if (patch.startDate && patch.endDate && patch.endDate < patch.startDate) return fail("invalid", "The end date is before the start date.", { endDate: "The end date is before the start date." });
        const before = (await this.plans.load(projectId)).items.find((i) => i.id === itemId);
        if (!before) return fail("not_found", "That item no longer exists. Refresh to see the latest plan.");
        const changes: Partial<NewPlanItem> = {
            ...(patch.title !== undefined && { title: patch.title }),
            ...(patch.description !== undefined && { description: patch.description }),
            ...(patch.ownerName !== undefined && { ownerName: patch.ownerName }),
            ...(patch.sourceRequirement !== undefined && { sourceRequirement: patch.sourceRequirement }),
            ...(patch.startDate !== undefined && { startDate: patch.startDate }),
            ...(patch.endDate !== undefined && { endDate: patch.endDate }),
        };
        const updated = await this.plans.updateItem(itemId, changes);
        if (!updated.ok) return updated;
        await this.history.recordPatch({ companyId, projectId, changedBy: user.id }, "plan_item", itemId, before as unknown as Record<string, unknown>, changes);
        if (patch.startDate === undefined && patch.endDate === undefined) return ok({ shifted: 0 });
        return this.shiftFrom(projectId, itemId, settings);
    }

    async deleteItem(user: AuthUser, projectId: string, companyId: string, itemId: string): Promise<Result<null>> {
        const before = (await this.plans.load(projectId)).items.find((i) => i.id === itemId);
        const deleted = await this.plans.deleteItem(itemId);
        if (deleted.ok && before) await this.history.recordEvent({ companyId, projectId, changedBy: user.id }, "plan_item", itemId, "deleted", { title: before.title, type: before.type });
        return deleted;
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
     * AI drafts a plan from whatever the project has: documents, scope, deliverables, or
     * just its name. Items backed by the documents carry the requirement they deliver;
     * everything else is marked as suggested. The result is a draft: the plan it replaced
     * is kept so the PM can discard it, and nothing counts until the PM keeps it.
     */
    async generateWithAI(user: AuthUser, project: ProjectRecord, companyId: string, settings: unknown, note: string | null): Promise<Result<{ items: number; suggested: number; assumptions: string[] }>> {
        const status = await this.ai.status(companyId);
        if (!status.available) return fail("ai_unavailable", `${status.message.replace(/ You can continue manually\.$/, "")} Build the plan manually instead.`);

        const files = await this.projects.listDocumentFiles(project.id);
        const documents = files.length ? await this.reader.read(files) : [];
        const hasDetails = Boolean(project.scopeSummary || project.deliverables.length || project.description);
        const { calendar } = PlanService.calendarFor(settings);
        const startDay = calendar.nextWorkingDay(project.startDate ? toDay(project.startDate) : toDay(new Date().toISOString().slice(0, 10)));
        const endDay = project.endDate ? toDay(project.endDate) : null;
        const available = endDay ? calendar.index(endDay) - calendar.index(startDay) : null;
        const grounded = documents.length > 0 || hasDetails;

        const result = await this.ai.askJSON({ companyId, userId: user.id, feature: "plan_draft", inputRef: project.id }, {
            system: [
                "You are an experienced delivery manager drafting a project plan for Hourswise, a tool for project managers. A project manager will review and edit your draft.",
                "Read the material and extract only what a plan needs: phases of work, the tasks and deliverables in each, milestones such as sign offs and launches, rough effort, and which work depends on which.",
                "Ignore everything else in the documents, such as commercial terms, legal clauses, pricing, team bios and background.",
                "Group work into 3 to 7 phases in delivery order. Keep it practical: about 4 to 8 items per phase and no more than 45 items in total. Merge tiny steps.",
                "For each item set basis to document when the documents or project details call for it, and quote or name that requirement in sourceRequirement (under 20 words).",
                "Where the material is silent but a real project of this kind would need the work (for example kickoff, QA, client review, launch), add it with basis suggested and no sourceRequirement.",
                grounded ? "" : "There are no documents or project details, so propose a typical plan for a project like this one and mark every item as suggested.",
                "Timing is in whole working days from the project start: startOffsetWorkdays (0 is the first day) and durationWorkdays (milestones are 0).",
                available !== null && available > 0 ? `The whole plan must fit within ${available} working days.` : "Estimate realistic durations.",
                "Give each item a short unique key like d1 or b4. dependsOn lists keys of items that must finish first. Only add real dependencies.",
                "ownerRole is a role such as Designer or Developer, never a person's name.",
                "assumptions lists up to 5 short plain sentences without dashes about what you assumed because the material didn't say, including which parts of the plan are suggested.",
                "Think briefly. Spend most of your effort on the plan itself.",
            ]
                .filter(Boolean)
                .join(" "),
            prompt: [
                `Project: ${project.name}`,
                project.clientName ? `Client: ${project.clientName}` : "Internal project",
                project.description ? `Description: ${project.description}` : "",
                project.scopeSummary ? `Scope: ${project.scopeSummary}` : "",
                project.deliverables.length ? `Deliverables: ${project.deliverables.join("; ")}` : "",
                note ? `The project manager added: ${note}` : "",
                'Return {"phases":[{"title":"","items":[{"key":"d1","type":"task","title":"","basis":"document","sourceRequirement":"","startOffsetWorkdays":0,"durationWorkdays":3,"ownerRole":"","dependsOn":[]}]}],"assumptions":[]}',
            ]
                .filter(Boolean)
                .join("\n"),
            documents,
            schema: aiPlanSchema,
            maxTokens: 32000,
            timeoutMs: 300_000,
        });
        if (!result.ok) return fail("ai_unavailable", result.message);
        const plan = result.data;

        // Turn working day offsets into dates on the workspace calendar.
        const items: (NewPlanItem & { key: string })[] = [];
        const keyOf = new Map<string, string>();
        let order = 1;
        plan.phases.forEach((phase, p) => {
            const phaseKey = `phase-${p}`;
            items.push({ key: phaseKey, parentId: null, type: "phase", title: phase.title, description: null, ownerName: null, sourceRequirement: null, startDate: null, endDate: null, sortOrder: order++, createdByAi: true });
            for (const it of phase.items) {
                const key = `item-${it.key}`;
                keyOf.set(it.key, key);
                const start = calendar.addWorkingDays(startDay, it.startOffsetWorkdays);
                const end = calendar.addWorkingDays(start, it.type === "milestone" ? 0 : Math.max(0, it.durationWorkdays - 1));
                items.push({
                    key,
                    parentId: phaseKey,
                    type: it.type,
                    title: it.title,
                    description: null,
                    ownerName: it.ownerRole,
                    sourceRequirement: it.sourceRequirement,
                    startDate: fromDay(start),
                    endDate: fromDay(end),
                    sortOrder: order++,
                    createdByAi: true,
                });
            }
        });

        // Keep the current plan so the PM can discard the draft and get it back.
        const previous = await this.plans.load(project.id);
        const assumptions = plan.dropped > 0 ? [...plan.assumptions, `${plan.dropped} item${plan.dropped > 1 ? "s" : ""} from AI had no name and ${plan.dropped > 1 ? "were" : "was"} left out.`] : plan.assumptions;
        const drafted = await this.plans.saveDraft(project.id, companyId, user.id, previous, assumptions);
        if (!drafted.ok) return drafted;

        const cleared = await this.plans.clear(project.id);
        if (!cleared.ok) return cleared;
        const saved = await this.plans.addItems(project.id, companyId, items);
        if (!saved.ok) return saved;
        const ids = saved.data;

        // Add dependencies, skipping any that would make a loop.
        let graph = new PlanGraph((await this.plans.load(project.id)).items, []);
        const links: [string, string][] = [];
        for (const phase of plan.phases) {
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

        const work = items.filter((i) => i.type !== "phase");
        return ok({ items: work.length, suggested: work.filter((i) => !i.sourceRequirement).length, assumptions });
    }

    /** Keep the AI draft: it becomes the working plan. */
    keepDraft(projectId: string) {
        return this.plans.deleteDraft(projectId);
    }

    /** Discard the AI draft and bring back the plan it replaced. */
    async discardDraft(projectId: string, companyId: string): Promise<Result<null>> {
        const draft = await this.plans.findDraft(projectId);
        if (!draft) return ok(null);
        const restored = await this.restore(projectId, companyId, draft.previous);
        if (!restored.ok) return restored;
        return this.plans.deleteDraft(projectId);
    }

    /** Replaces the plan with a saved snapshot. Ids are new; structure, dates and links are the same. */
    private async restore(projectId: string, companyId: string, snapshot: PlanSnapshot): Promise<Result<null>> {
        const cleared = await this.plans.clear(projectId);
        if (!cleared.ok) return cleared;
        if (!snapshot.items.length) return ok(null);
        const added = await this.plans.addItems(
            projectId,
            companyId,
            snapshot.items.map(({ id, ...rest }) => ({ ...rest, key: id })),
        );
        if (!added.ok) return added;
        const ids = added.data;
        await Promise.all(
            snapshot.dependencies
                .filter((d) => ids.has(d.predecessorId) && ids.has(d.successorId))
                .map((d) => this.plans.addDependency(projectId, companyId, ids.get(d.predecessorId)!, ids.get(d.successorId)!)),
        );
        return ok(null);
    }

    /** Adds several phases at once, in the order given, after any existing ones. */
    async addPhases(projectId: string, companyId: string, titles: string[]): Promise<Result<{ ids: string[] }>> {
        const clean = [...new Set(titles.map((t) => t.trim()).filter(Boolean))].slice(0, 15).map((t) => t.slice(0, 200));
        if (!clean.length) return fail("invalid", "Add at least one phase.");
        const snapshot = await this.plans.load(projectId);
        let order = snapshot.items.reduce((m, i) => Math.max(m, i.sortOrder), 0);
        const added = await this.plans.addItems(
            projectId,
            companyId,
            clean.map((title, n) => ({ key: `phase-${n}`, parentId: null, type: "phase" as const, title, description: null, ownerName: null, sourceRequirement: null, startDate: null, endDate: null, sortOrder: ++order, createdByAi: false })),
        );
        if (!added.ok) return added;
        return ok({ ids: clean.map((_, n) => added.data.get(`phase-${n}`)!) });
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
        await this.plans.deleteDraft(projectId); // approving an AI draft keeps it
        await this.projects.setStatus(projectId, "active");
        await this.history.recordEvent({ companyId, projectId, changedBy: user.id }, "plan", projectId, "approved", { version: saved.data.version });
        return saved;
    }
}
