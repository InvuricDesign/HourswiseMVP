import { todayIn } from "@/lib/time-zones";
import type { CompanyRecord } from "@/server/domain/company";
import { WorkspaceConfig } from "@/server/domain/company";
import { strayNumbers } from "@/server/domain/grounding";
import type { AttentionItem } from "@/server/domain/home";
import { PlanGraph, type PlanSnapshot, addDays, inPlan, workingDaysMoved } from "@/server/domain/plan";
import type { AuthUser } from "@/server/domain/user";
import {
    DEFAULT_HOURS_PER_DAY,
    type FixCandidate,
    type ForecastFlag,
    type RoleSummary,
    type Slip,
    type VariancePoint,
    type WorkloadPerson,
    type WorkloadRow,
    candidateEffect,
    candidateText,
    fixCandidates,
    fixChoiceSchema,
    forecastFlags,
    roleSummary,
    slips,
    varianceSeries,
    weekLabel,
    weekOf,
    weekStarts,
    workload,
} from "@/server/domain/workload";
import type { AvailabilityRepository, PlanRepository, ProgressRepository, WorkloadRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import { PlanService } from "@/server/services/plan-service";

type Ctx = { user: AuthUser; company: CompanyRecord };

export type WorkloadView = {
    weeks: string[];
    rows: WorkloadRow[];
    roles: RoleSummary[];
    flags: ForecastFlag[];
    /** The viewer may reassign and move dates on this project (plan editors). */
    canReassign: boolean;
    /** Who work can be given to (project members), with this week's load and leave. */
    assignees: Assignee[];
    aiAvailable: boolean;
};

export type Assignee = {
    userId: string;
    name: string;
    roleTitle: string | null;
    percent: number | null;
    level: WorkloadRow["cells"][number]["level"];
    onLeave: boolean;
};

export type Suggestion = { key: string; text: string; reason: string; effect: string; kind: FixCandidate["kind"]; itemId: string };

const hoursPerDayOf = (settings: unknown) => {
    const h = WorkspaceConfig.fromStored(settings).workTime.workingHours;
    const span = (Number(h.end.slice(0, 2)) * 60 + Number(h.end.slice(3, 5)) - (Number(h.start.slice(0, 2)) * 60 + Number(h.start.slice(3, 5)))) / 60;
    return Math.max(1, Math.min(DEFAULT_HOURS_PER_DAY, span));
};
const candidateKey = (c: FixCandidate) => (c.kind === "reassign" ? `reassign:${c.itemId}:${c.toId}` : `shift:${c.itemId}:${c.days}`);

const SUGGEST_SYSTEM = [
    "You help a PM fix overloaded weeks on one project.",
    "You get numbered candidate fixes worked out by rules. Choose up to 5 that together relieve the most overload with the least disruption.",
    "Prefer reassigning to someone with plenty of room; prefer a date shift when nobody suitable is free.",
    "For each pick give one plain sentence explaining why. Use only names, tasks and numbers in the candidates. No dashes.",
].join("\n");

/**
 * Workload, capacity forecast and suggestions (Spec C M12.03 to M12.05). Calculated from plan dates, effort,
 * availability and leave on every view; nothing is stored. AI only chooses among rule candidates and explains them.
 */
export class WorkloadService {
    constructor(
        private readonly repo: WorkloadRepository,
        private readonly availability: Pick<AvailabilityRepository, "availability" | "leave">,
        private readonly plans: Pick<PlanRepository, "load" | "canEdit" | "ownerChoices">,
        private readonly planService: Pick<PlanService, "reassign" | "updateItem">,
        private readonly ai: Pick<AIService, "askJSON" | "status">,
    ) {}

    /** Rows for these people over these weeks, across all their projects. */
    async rows(company: CompanyRecord, people: { userId: string; name: string }[], weeks: string[]): Promise<WorkloadRow[]> {
        if (!people.length) return [];
        const ids = people.map((p) => p.userId);
        const from = weeks[0];
        const to = addDays(weeks[weeks.length - 1], 6);
        const [avail, leave, items] = await Promise.all([
            this.availability.availability(company.id, ids),
            this.availability.leave(company.id, { userIds: ids, from, to }),
            this.repo.items(company.id, ids, from, to),
        ]);
        const byUser = new Map(avail.map((a) => [a.userId, a]));
        const { workingDays, holidays } = PlanService.calendarFor(company.settings);
        const persons: WorkloadPerson[] = people.map((p) => ({
            userId: p.userId,
            name: p.name,
            roleTitle: byUser.get(p.userId)?.roleTitle ?? null,
            workingDays: byUser.get(p.userId)?.workingDays ?? null,
            hoursPerDay: byUser.get(p.userId)?.hoursPerDay ?? null,
        }));
        return workload({
            people: persons,
            tasks: items,
            leave,
            holidays,
            workspaceDays: workingDays,
            weeks,
            defaultHoursPerDay: hoursPerDayOf(company.settings),
        }).sort((a, b) => a.person.name.localeCompare(b.person.name));
    }

    /** A project's Team, Workload tab (M12.03), or its 8 week forecast (M12.04). */
    async forProject(company: CompanyRecord, projectId: string, members: { userId: string; name: string }[], weekCount: number): Promise<WorkloadView> {
        const today = todayIn(company.timezone ?? null);
        const weeks = weekStarts(today, weekCount);
        const [rows, canEdit, unowned, ai] = await Promise.all([
            this.rows(company, members, weeks),
            this.plans.canEdit(projectId),
            this.repo.unowned(company.id, addDays(weeks[0], 28), [projectId]),
            this.ai.status(company.id),
        ]);
        const roles = roleSummary(rows);
        return {
            weeks,
            rows,
            roles,
            flags: forecastFlags(rows, roles, unowned, today),
            canReassign: canEdit,
            assignees: assigneesOf(rows),
            aiAvailable: ai.available,
        };
    }

    /** People, Workload (M12.03): everyone the viewer may see, across the workspace. */
    async forPeople(company: CompanyRecord, people: { userId: string; name: string }[], weekCount: number): Promise<WorkloadView> {
        const today = todayIn(company.timezone ?? null);
        const weeks = weekStarts(today, weekCount);
        const [rows, unowned] = await Promise.all([this.rows(company, people, weeks), this.repo.unowned(company.id, addDays(weeks[0], 28))]);
        const roles = roleSummary(rows);
        return { weeks, rows, roles, flags: forecastFlags(rows, roles, unowned, today), canReassign: false, assignees: [], aiAvailable: false };
    }

    /**
     * Needs your attention for a PM (M12.04 flags): people on projects they lead who are over 100% in the next
     * 4 weeks, and tasks starting in the next 4 weeks with no owner.
     */
    async attentionFor(company: CompanyRecord, led: { id: string; name: string }[]): Promise<AttentionItem[]> {
        if (!led.length) return [];
        const today = todayIn(company.timezone ?? null);
        const weeks = weekStarts(today, 4);
        const [choices, unowned] = await Promise.all([
            Promise.all(led.map((p) => this.plans.ownerChoices(p.id))),
            this.repo.unowned(
                company.id,
                addDays(weeks[0], 28),
                led.map((p) => p.id),
            ),
        ]);
        const projectOf = new Map<string, { id: string; name: string }>();
        const people = new Map<string, string>();
        choices.forEach((list, n) => list.forEach((o) => (people.set(o.userId, o.name), projectOf.has(o.userId) || projectOf.set(o.userId, led[n]))));
        const out: AttentionItem[] = [];
        const rows = await this.rows(
            company,
            [...people].map(([userId, name]) => ({ userId, name })),
            weeks,
        );
        for (const r of rows) {
            const c = r.cells.find((x) => x.level === "busy" && x.percent !== null);
            if (!c) continue;
            const p = projectOf.get(r.person.userId)!;
            out.push({
                key: `overload:${r.person.userId}:${c.weekStart}`,
                type: "overload",
                title: `${r.person.name} is at ${c.percent}% in the ${weekOf(c.weekStart)}`,
                detail: `${c.booked} hours booked against ${c.capacity} available, across all their projects.`,
                projectId: p.id,
                projectName: p.name,
                since: c.weekStart,
                action: { label: "See workload", href: `/projects/${p.id}/team/workload` },
                level: c.percent! >= 130 ? 2 : 1,
            });
        }
        const byProject = new Map<string, typeof unowned>();
        for (const t of unowned) (byProject.get(t.projectId) ?? byProject.set(t.projectId, []).get(t.projectId)!).push(t);
        for (const [projectId, list] of byProject)
            out.push({
                key: `unassigned:${projectId}`,
                type: "unassigned",
                title: `${list.length} task${list.length > 1 ? "s have" : " has"} no owner`,
                detail:
                    list
                        .slice(0, 3)
                        .map((t) => t.title)
                        .join(", ") + (list.length > 3 ? ` and ${list.length - 3} more` : ""),
                projectId,
                projectName: list[0].projectName,
                since: list[0].startDate,
                action: { label: "Assign", href: `/projects/${projectId}/plan?item=${list[0].id}` },
                level: list.length,
            });
        return out;
    }

    /** Rule candidates for one project's overloads, over the next 8 weeks. */
    private async candidates(
        company: CompanyRecord,
        projectId: string,
        members: { userId: string; name: string }[],
    ): Promise<{ list: FixCandidate[]; plan: PlanSnapshot }> {
        const weeks = weekStarts(todayIn(company.timezone ?? null), 8);
        const [rows, raw] = await Promise.all([this.rows(company, members, weeks), this.plans.load(projectId)]);
        const plan = inPlan(raw);
        const { calendar } = PlanService.calendarFor(company.settings);
        const analysis = new PlanGraph(plan.items, plan.dependencies, calendar).analyse();
        return {
            list: fixCandidates({
                rows,
                projectId,
                members: new Set(members.map((m) => m.userId)),
                plan,
                critical: analysis.critical,
                slack: analysis.slack,
                cal: calendar,
            }),
            plan,
        };
    }

    /** Suggest fixes (M12.05), on request: up to 5, each concrete and explained. AI unavailable: say so; the grid and Reassign still work. */
    async suggest(
        ctx: Ctx,
        projectId: string,
        members: { userId: string; name: string }[],
    ): Promise<Result<{ suggestions: Suggestion[]; message: string | null }>> {
        const { list } = await this.candidates(ctx.company, projectId, members);
        if (!list.length)
            return ok({
                suggestions: [],
                message: "Nothing to fix: nobody on this project is over 100% in the next 8 weeks, or no move fits within the same role and the plan's slack.",
            });
        const res = await this.ai.askJSON(
            { companyId: ctx.company.id, userId: ctx.user.id, feature: "resource_recommendations", inputRef: projectId, projectId },
            {
                system: SUGGEST_SYSTEM,
                prompt: `Candidates:\n${list.map((c, n) => `[${n + 1}] ${candidateText(c)} Effect: ${candidateEffect(c)}.`).join("\n")}`,
                schema: fixChoiceSchema,
                maxTokens: 1500,
            },
        );
        if (!res.ok) return fail(res.reason, res.message);
        const given = list.map((c) => `${candidateText(c)} ${candidateEffect(c)}`).join("\n");
        const seen = new Set<string>();
        const suggestions = res.data.picks
            .filter((p) => p.candidate >= 1 && p.candidate <= list.length)
            .map((p) => ({ c: list[p.candidate - 1], reason: p.reason.replace(/\s+[–—-]\s+/g, ", ") }))
            // A reason with a number the candidates don't have (AI's own arithmetic) is left out; the fix and its effect stay.
            .map(({ c, reason }) => ({ c, reason: strayNumbers(reason, given).length ? "" : reason }))
            .filter(({ c }) => (seen.has(c.itemId) ? false : (seen.add(c.itemId), true)))
            .slice(0, 5)
            .map(({ c, reason }) => ({ key: candidateKey(c), text: candidateText(c), reason, effect: candidateEffect(c), kind: c.kind, itemId: c.itemId }));
        return ok({ suggestions, message: suggestions.length ? null : "AI found no fix worth suggesting. You can reassign by hand." });
    }

    /** Apply a suggestion: worked out again on the server, then run through the normal plan rules (M12.05). */
    async apply(ctx: Ctx, projectId: string, members: { userId: string; name: string }[], key: string): Promise<Result<{ message: string }>> {
        const { list } = await this.candidates(ctx.company, projectId, members);
        const c = list.find((x) => candidateKey(x) === key);
        if (!c) return fail("stale", "The workload has changed since this was suggested. Ask for suggestions again.");
        if (c.kind === "reassign") {
            const r = await this.planService.reassign(ctx, projectId, [c.itemId], c.toId, "Suggested to balance workload.");
            return r.ok ? ok({ message: `"${c.title}" moved to ${c.toName}. Both were told.` }) : r;
        }
        const r = await this.planService.updateItem(ctx, projectId, c.itemId, { startDate: c.newStart, endDate: c.newEnd });
        if (!r.ok) return r;
        if (!r.data.saved) return fail("needs_decision", "This move changes the agreed plan. Open the task to decide.");
        return ok({ message: `"${c.title}" moved ${c.days} working day${c.days === 1 ? "" : "s"} later.` });
    }
}

function assigneesOf(rows: WorkloadRow[]): Assignee[] {
    return rows.map((r) => ({
        userId: r.person.userId,
        name: r.person.name,
        roleTitle: r.person.roleTitle,
        percent: r.cells[0]?.percent ?? null,
        level: r.cells[0]?.level ?? "available",
        onLeave: (r.cells[0]?.leaveDays ?? 0) > 0,
    }));
}

/* ======================================= Variance (M08.07) ======================================= */

export type VarianceView = {
    versions: number[];
    version: number | null;
    series: VariancePoint[];
    slips: (Slip & { ownerName: string | null })[];
    forecastEnd: string | null;
    baselineEnd: string | null;
    daysLate: number | null;
};

export class VarianceService {
    constructor(
        private readonly plans: Pick<PlanRepository, "load" | "baselines" | "baseline" | "ownerChoices">,
        private readonly progress: Pick<ProgressRepository, "updates">,
    ) {}

    async view(company: CompanyRecord, projectId: string, version: number | null): Promise<VarianceView> {
        const [baselines, raw, owners] = await Promise.all([this.plans.baselines(projectId), this.plans.load(projectId), this.plans.ownerChoices(projectId)]);
        const versions = baselines.map((b) => b.version).sort((a, b) => b - a);
        const pick = versions.includes(version ?? -1) ? version! : versions[0];
        const chosen = pick ? await this.plans.baseline(projectId, pick) : null;
        if (!chosen) return { versions, version: null, series: [], slips: [], forecastEnd: null, baselineEnd: null, daysLate: null };
        const today = todayIn(company.timezone ?? null);
        const { calendar } = PlanService.calendarFor(company.settings);
        const current = inPlan(raw);
        const updates = await this.progress.updates(projectId, { limit: 5000 });
        const series = varianceSeries({
            baseline: chosen.snapshot,
            current,
            updates: updates.map((u) => ({ itemId: u.itemId, status: u.status, percent: u.percent, at: u.at })),
            today,
            cal: calendar,
        });
        const names = new Map(owners.map((o) => [o.userId, o.name]));
        const end = new PlanGraph(current.items, current.dependencies, calendar).analyse().end;
        const forecastEnd =
            end && end < today && current.items.some((i) => i.type !== "phase" && i.status !== "done" && i.status !== "cancelled") ? today : end;
        const baselineEnd = chosen.snapshot.items.reduce<string | null>((m, i) => (i.endDate && (!m || i.endDate > m) ? i.endDate : m), null);
        const days = forecastEnd && baselineEnd ? workingDaysMoved(calendar, baselineEnd, forecastEnd) : null;
        return {
            versions,
            version: chosen.version,
            series,
            slips: slips(chosen.snapshot, current, calendar).map((s) => ({ ...s, ownerName: s.ownerId ? (names.get(s.ownerId) ?? null) : null })),
            forecastEnd,
            baselineEnd,
            daysLate: days,
        };
    }
}
