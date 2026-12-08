import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BaselinesScreen } from "@/components/hourswise/plan/baselines-screen";
import { WorkspaceConfig } from "@/server/domain/company";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Baselines" };

/** Baseline versions and comparison (Spec B M07.08). */
export default async function BaselinesPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { company, services } = await requireWorkspace();
    const [view, baselines] = await Promise.all([services.plans.view(id, company), services.plans.baselines(id)]);
    if (!view) notFound();
    const overview = await services.projects.overview(id);
    // Send the newest version to the client (Spec D M14.05): PMs on client projects only.
    const clients =
        view.canApprove && overview?.project.kind === "client" && !isReadOnly(overview.project) ? await services.coordination.clientUsers(id) : null;
    return (
        <BaselinesScreen
            projectId={id}
            projectName={view.project.name}
            baselines={baselines.map((b) => ({
                version: b.version,
                approvedAt: b.approvedAt,
                approvedByName: b.approvedByName,
                kind: b.kind,
                record: b.record,
                clientResponse: b.clientResponse,
            }))}
            canEdit={view.canEdit}
            planChanges={view.planChanges}
            projectOverride={overview?.project.planChanges ?? null}
            workspaceDefault={WorkspaceConfig.fromStored(company.settings).governance.planChanges}
            clients={clients}
        />
    );
}
