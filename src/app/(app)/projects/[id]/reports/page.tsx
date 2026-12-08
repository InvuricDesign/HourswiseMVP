import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReportsScreen } from "@/components/hourswise/reports/reports-screen";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Reports" };

/** Reports for one project (Spec D M15.01 to M15.04). */
export default async function ProjectReportsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
    const [{ id }, { tab }] = await Promise.all([params, searchParams]);
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { user, company, services } = await requireWorkspace();
    const [overview, data] = await Promise.all([services.projects.overview(id), services.reports.list({ user, company }, id)]);
    if (!overview) notFound();
    // Insights (M15.05) are for the PM, Admins and Leadership; AI words them only when the tab is opened.
    const seesInsights = data.canManage || company.role === "leadership";
    const insights = seesInsights ? await services.patterns.forProject({ user, company }, id, { word: tab === "insights" }) : null;
    return (
        <ReportsScreen
            projectId={id}
            projectName={overview.project.name}
            archived={isReadOnly(overview.project)}
            data={data}
            tab={tab === "insights" && insights ? "insights" : "reports"}
            insights={insights}
        />
    );
}
