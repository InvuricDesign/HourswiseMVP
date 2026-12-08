import { WorkspaceConfig } from "@/server/domain/company";
import { type HealthView, projectHealth, readHealthSettings } from "@/server/domain/health";
import { PlanGraph } from "@/server/domain/plan";
import type { ProjectRecord } from "@/server/domain/project";
import { todayIn } from "@/lib/time-zones";
import type { PlanRepository } from "@/server/ports";
import { PlanService } from "@/server/services/plan-service";

type HealthProject = Pick<ProjectRecord, "id" | "startDate" | "endDate"> & { healthSettings?: unknown };

/**
 * Health for one project or a whole list (M05.05). Worked out from the plan and its baseline every
 * time it is shown, so it is always current: there is nothing stored that could go stale.
 * Blockers (M10), client actions (M14) and stale tasks (M08) join the inputs when those modules exist.
 */
export class HealthService {
    constructor(private readonly plans: Pick<PlanRepository, "loadMany" | "latestBaselines">) {}

    async forProjects(projects: HealthProject[], company: { settings: unknown; timezone?: string | null }): Promise<Map<string, HealthView>> {
        const ids = projects.map((p) => p.id);
        const [plans, baselines] = await Promise.all([this.plans.loadMany(ids), this.plans.latestBaselines(ids)]);
        const { calendar } = PlanService.calendarFor(company.settings);
        const today = todayIn(company.timezone ?? null);
        const escalationDays = WorkspaceConfig.fromStored(company.settings).governance.escalationDays;
        const out = new Map<string, HealthView>();
        for (const p of projects) {
            const plan = plans.get(p.id) ?? { items: [], dependencies: [] };
            const critical = new PlanGraph(plan.items, plan.dependencies, calendar).analyse().critical;
            out.set(p.id, projectHealth({ project: p, plan, baseline: baselines.get(p.id) ?? null, today, calendar, settings: readHealthSettings(p.healthSettings), critical, escalationDays }));
        }
        return out;
    }

    async forProject(project: HealthProject, company: { settings: unknown; timezone?: string | null }): Promise<HealthView> {
        return (await this.forProjects([project], company)).get(project.id)!;
    }
}
