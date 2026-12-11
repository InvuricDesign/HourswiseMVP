import { todayIn } from "@/lib/time-zones";
import { readStaleSettings, staleFlags } from "@/server/domain/check-in";
import { workingDaysOverdue } from "@/server/domain/client-action";
import { WorkspaceConfig } from "@/server/domain/company";
import { type HealthView, projectHealth, readHealthSettings } from "@/server/domain/health";
import { PlanGraph } from "@/server/domain/plan";
import type { ProjectRecord } from "@/server/domain/project";
import { isRed } from "@/server/domain/risk";
import type { CheckInRepository, PlanRepository, RiskRepository } from "@/server/ports";
import { PlanService } from "@/server/services/plan-service";

type HealthProject = Pick<ProjectRecord, "id" | "startDate" | "endDate"> & { healthSettings?: unknown };

/**
 * Health for one project or a whole list (M05.05). Worked out from the plan and its baseline every
 * time it is shown, so it is always current: there is nothing stored that could go stale.
 * Blockers (M10), client actions (M14) and stale tasks (M08) join the inputs when those modules exist.
 */
export class HealthService {
    constructor(
        private readonly plans: Pick<PlanRepository, "loadMany" | "latestBaselines">,
        /** Open blockers (Spec C M10): red ones count toward health. */
        private readonly risks: Pick<RiskRepository, "openBlockers"> | null = null,
        /** Last progress per item (Spec C M08.06): stale in progress tasks count toward health. */
        private readonly activity: Pick<CheckInRepository, "activity"> | null = null,
        /** Client actions (Spec D M14): overdue past the escalation threshold make the project At risk (M05.05). */
        private readonly clientActions: {
            clientActions(projectIds: string[]): Promise<{ projectId: string; title: string; status: string; dueDate: string | null }[]>;
        } | null = null,
    ) {}

    async forProjects(projects: HealthProject[], company: { settings: unknown; timezone?: string | null }): Promise<Map<string, HealthView>> {
        const ids = projects.map((p) => p.id);
        const [plans, baselines, open] = await Promise.all([
            this.plans.loadMany(ids),
            this.plans.latestBaselines(ids),
            this.risks ? this.risks.openBlockers(ids) : Promise.resolve(new Map()),
        ]);
        const activity = this.activity ? await this.activity.activity(ids).catch(() => new Map()) : new Map();
        const client = this.clientActions ? await this.clientActions.clientActions(ids).catch(() => []) : [];
        const { calendar } = PlanService.calendarFor(company.settings);
        const today = todayIn(company.timezone ?? null);
        const escalationDays = WorkspaceConfig.fromStored(company.settings).governance.escalationDays;
        const out = new Map<string, HealthView>();
        for (const p of projects) {
            const plan = plans.get(p.id) ?? { items: [], dependencies: [] };
            const critical = new PlanGraph(plan.items, plan.dependencies, calendar).analyse().critical;
            const settings = readHealthSettings(p.healthSettings);
            const blockers = (open.get(p.id) ?? []).map((b: import("@/server/domain/risk").RiskItem) => ({
                itemId: b.linkedItemIds.find((id) => critical.has(id)) ?? b.linkedItemIds[0] ?? null,
                title: b.title,
                red: isRed(b, { critical, cal: calendar, today, redAfterDays: settings.redBlockerDays }),
            }));
            const staleTaskIds = activity.size
                ? staleFlags(plan.items, activity, readStaleSettings(p.healthSettings), calendar, today)
                      .filter((f) => f.kind === "stale")
                      .map((f) => f.itemId)
                : [];
            const overdueClientActions = client
                .filter((a) => a.projectId === p.id && a.status === "open")
                .map((a) => ({ title: a.title, workingDaysOverdue: workingDaysOverdue(a.dueDate, today, calendar) }))
                .filter((a) => a.workingDaysOverdue > 0);
            out.set(
                p.id,
                projectHealth({
                    overdueClientActions,
                    project: p,
                    plan,
                    baseline: baselines.get(p.id) ?? null,
                    today,
                    calendar,
                    settings,
                    critical,
                    escalationDays,
                    blockers,
                    staleTaskIds,
                }),
            );
        }
        return out;
    }

    async forProject(project: HealthProject, company: { settings: unknown; timezone?: string | null }): Promise<HealthView> {
        return (await this.forProjects([project], company)).get(project.id)!;
    }
}
