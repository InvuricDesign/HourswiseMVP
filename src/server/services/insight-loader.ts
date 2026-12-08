import { todayIn } from "@/lib/time-zones";
import type { DocumentRepository } from "@/server/ports";
import type { DocumentService } from "@/server/services/document-service";
import type { HealthService } from "@/server/services/health-service";
import type { PlanService } from "@/server/services/plan-service";
import type { InsightLoader } from "@/server/services/project-insight-service";
import type { ProjectService } from "@/server/services/project-service";

/**
 * Gathers what Hourswise already stores about a project for one viewer: details, health, plan,
 * document readings, open gaps and setup. Reads run in parallel; nothing is read by AI again.
 * Budget is left out unless the viewer is the project's PM, an Admin or Internal Leadership.
 */
export function insightLoader(deps: {
    projects: Pick<ProjectService, "overview">;
    plans: Pick<PlanService, "view">;
    health: Pick<HealthService, "forProject">;
    documents: Pick<DocumentService, "summaryFor">;
    docRepo: Pick<DocumentRepository, "gaps">;
}): InsightLoader {
    return async (projectId, viewer) => {
        const [overview, plan, docs, gaps] = await Promise.all([
            deps.projects.overview(projectId),
            deps.plans.view(projectId, viewer.company),
            deps.documents.summaryFor(projectId, null),
            deps.docRepo.gaps(projectId),
        ]);
        if (!overview || !plan) return null;
        const p = overview.project;
        const health = await deps.health.forProject(p, viewer.company);
        // A restricted document this person can't open is credited by name but never linked.
        const titles = new Map(docs.documents.filter((d) => !("closed" in d && d.closed)).map((d) => [d.title, d.id]));
        const work = plan.items.filter((i) => i.review !== "pending");
        return {
            project: {
                id: p.id,
                name: p.name,
                kind: p.kind,
                clientName: p.clientName,
                status: p.status,
                startDate: p.startDate,
                endDate: p.endDate,
                budgetAmount: p.budgetAmount,
                budgetCurrency: p.budgetCurrency,
                budgetNote: p.budgetNote,
            },
            canSeeBudget: p.canSeeBudget,
            health,
            healthNote: p.healthNote?.text ?? null,
            plan: work,
            owners: new Map(plan.owners.map((o) => [o.userId, o.name])),
            outstanding: plan.check.outstanding,
            readings: docs.readings.map((r) => ({ documentId: titles.get(r.fileName) ?? null, title: r.fileName, reading: r.reading })),
            gaps,
            setup: overview.setup,
            today: todayIn(viewer.company.timezone ?? null),
            approved: !!plan.baseline,
            flagged: plan.flagged,
        };
    };
}
