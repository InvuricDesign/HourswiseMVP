import { todayIn } from "@/lib/time-zones";
import type { ActionItem, LogEntry } from "@/server/domain/coordination";
import type { RiskItem } from "@/server/domain/risk";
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
    /** The risk register, the decision log and actions (Spec C M09, M10; Spec D M14). */
    risks?: { list(projectId: string): Promise<RiskItem[]> };
    log?: { entries(projectId: string): Promise<LogEntry[]>; actions(projectId: string): Promise<ActionItem[]> };
}): InsightLoader {
    return async (projectId, viewer) => {
        const [overview, plan, docs, gaps, risks, entries, actions] = await Promise.all([
            deps.projects.overview(projectId),
            deps.plans.view(projectId, viewer.company),
            deps.documents.summaryFor(projectId, null),
            deps.docRepo.gaps(projectId),
            deps.risks ? deps.risks.list(projectId).catch(() => []) : Promise.resolve([] as RiskItem[]),
            deps.log ? deps.log.entries(projectId).catch(() => []) : Promise.resolve([] as LogEntry[]),
            deps.log ? deps.log.actions(projectId).catch(() => []) : Promise.resolve([] as ActionItem[]),
        ]);
        if (!overview || !plan) return null;
        const p = overview.project;
        const health = await deps.health.forProject(p, viewer.company);
        // A restricted document this person can't open is credited by name but never linked.
        const titles = new Map(docs.documents.filter((d) => !("closed" in d && d.closed)).map((d) => [d.title, d.id]));
        const work = plan.items.filter((i) => i.review !== "pending");
        const ownerNames = new Map(plan.owners.map((o) => [o.userId, o.name]));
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
            register: risks
                .filter((r) => r.status === "open" || r.status === "mitigating")
                .map((r) => ({
                    id: r.id,
                    type: r.type,
                    title: r.title,
                    owner: r.ownerId ? (ownerNames.get(r.ownerId) ?? null) : null,
                    waitingOn: r.waitingOn,
                    targetDate: r.targetDate,
                })),
            decisions: entries
                .filter((e) => e.kind === "decision")
                .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn))
                .map((e) => ({ id: e.id, title: e.title, occurredOn: e.occurredOn, decidedBy: e.decidedBy })),
            actions: actions
                .filter((a) => a.status === "open" || a.status === "waiting")
                .map((a) => ({
                    id: a.id,
                    title: a.title,
                    owner: a.ownerId ? (ownerNames.get(a.ownerId) ?? a.ownerName ?? (a.forClient ? "the client" : null)) : a.ownerName,
                    dueDate: a.dueDate,
                    forClient: Boolean(a.forClient),
                    status: a.status,
                })),
            approved: !!plan.baseline,
            flagged: plan.flagged,
        };
    };
}
