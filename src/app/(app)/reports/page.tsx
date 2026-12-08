import { redirect } from "next/navigation";
import { PageFrame } from "@/components/hourswise/app-shell";
import { WorkspaceReports } from "@/components/hourswise/reports/workspace-reports";
import { requireWorkspace } from "@/server/session";

/** Reports: Admins, PMs and Internal Leadership (Product Definition 6; Spec D M15.02). */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
    const { tab } = await searchParams;
    const { company, seesPeople, services } = await requireWorkspace();
    if (!seesPeople) redirect("/home");
    const [reports, templates] = await Promise.all([services.reports.listForCompany(company.id), services.reports.templates(company.id)]);
    return (
        <PageFrame title="Reports" hideHeading>
            <WorkspaceReports reports={reports} templates={templates} isAdmin={company.role === "admin"} tab={tab === "templates" ? "templates" : "reports"} />
        </PageFrame>
    );
}
