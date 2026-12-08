import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlanScreen } from "@/components/hourswise/plan/plan-screen";
import { todayIn } from "@/lib/time-zones";
import { staleLabel } from "@/server/domain/check-in";
import { isReadOnly } from "@/server/domain/project";
import { staleFor } from "@/server/services/check-in-service";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Plan" };

/** Plan (Spec B M07): Gantt and List views, AI draft and review, approval and change control. */
export default async function PlanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ item?: string }> }) {
    const [{ id }, { item }] = await Promise.all([params, searchParams]);
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { user, company, services } = await requireWorkspace();
    const [view, versions, team, documents] = await Promise.all([
        services.plans.view(id, company),
        services.plans.baselines(id),
        services.people.team(id),
        services.projects.overview(id),
    ]);
    if (!view || !documents) notFound();
    const members = (team?.members ?? []).filter((m) => m.role !== "client" && m.active).map((m) => ({ userId: m.userId, name: m.name ?? m.email }));
    const [activity, load, evidence] = await Promise.all([
        services.checkIns.activity([id]).catch(() => new Map()),
        view.canEdit && !isReadOnly(documents.project) ? services.workload.forProject(company, id, members, 1).catch(() => null) : Promise.resolve(null),
        services.quality.evidenceStates(id, view.items).catch(() => ({})),
    ]);
    const stale = Object.fromEntries(
        staleFor(
            view.items.filter((i) => i.review === null),
            activity,
            documents.project.healthSettings,
            company.settings,
            todayIn(company.timezone ?? null),
        ).map((f) => [f.itemId, staleLabel(f)]),
    );

    return (
        <PlanScreen
            isAdmin={company.role === "admin"}
            initialItem={item && view.items.some((i) => i.id === item) ? item : null}
            data={{
                ...view,
                baseline: view.baseline
                    ? {
                          version: view.baseline.version,
                          approvedAt: view.baseline.approvedAt,
                          approvedByName: view.baseline.approvedByName,
                          kind: view.baseline.kind,
                          bars: view.baseline.bars,
                      }
                    : null,
                versions: versions.map((v) => ({ version: v.version, approvedAt: v.approvedAt })).reverse(),
                clientPeople: (team?.members ?? []).filter((m) => m.role === "client" && m.active).map((m) => ({ userId: m.userId, name: m.name ?? m.email })),
                hasDocuments: documents.documents.length > 0,
                archived: isReadOnly(documents.project),
                me: user.id,
                stale,
                evidence,
                assignees: load?.assignees ?? [],
            }}
        />
    );
}
