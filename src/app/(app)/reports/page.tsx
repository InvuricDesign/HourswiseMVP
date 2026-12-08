import { redirect } from "next/navigation";
import { PageFrame } from "@/components/hourswise/app-shell";
import { InsightsAcross } from "@/components/hourswise/reports/insights-panel";
import { WorkspaceReports } from "@/components/hourswise/reports/workspace-reports";
import { requireWorkspace } from "@/server/session";

/** Reports: Admins, PMs and Internal Leadership (Product Definition 6; Spec D M15.02, M15.05). */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
    const { tab } = await searchParams;
    const { user, company, seesPeople, services } = await requireWorkspace();
    if (!seesPeople) redirect("/home");
    // Leadership (and Admins) see insights across all projects (M15.05).
    const seesAcross = company.role === "leadership" || company.role === "admin";
    const current = tab === "templates" ? "templates" : tab === "insights" && seesAcross ? "insights" : "reports";
    const [reports, templates, rows] = await Promise.all([
        services.reports.listForCompany(company.id),
        services.reports.templates(company.id),
        current === "insights" ? services.projects.rows(company.id) : Promise.resolve([]),
    ]);
    const across =
        current === "insights"
            ? await services.patterns.across(
                  { user, company },
                  rows.filter((r) => !r.archivedAt).map((r) => ({ id: r.id, name: r.name })),
              )
            : [];
    return (
        <PageFrame title="Reports" hideHeading>
            <WorkspaceReports
                reports={reports}
                templates={templates}
                isAdmin={company.role === "admin"}
                tab={current}
                insights={seesAcross ? <InsightsAcross rows={across} /> : undefined}
            />
        </PageFrame>
    );
}
