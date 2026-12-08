import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReportsScreen } from "@/components/hourswise/reports/reports-screen";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Reports" };

/** Reports for one project (Spec D M15.01 to M15.04). */
export default async function ProjectReportsPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { user, company, services } = await requireWorkspace();
    const [overview, data] = await Promise.all([services.projects.overview(id), services.reports.list({ user, company }, id)]);
    if (!overview) notFound();
    return <ReportsScreen projectId={id} projectName={overview.project.name} archived={!!overview.project.archivedAt} data={data} />;
}
