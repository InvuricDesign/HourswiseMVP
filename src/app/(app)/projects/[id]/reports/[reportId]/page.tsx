import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReportEditor } from "@/components/hourswise/reports/report-editor";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Report" };

/** One report: edit, verify, share, versions (Spec D M15.01 to M15.04). */
export default async function ReportPage({ params }: { params: Promise<{ id: string; reportId: string }> }) {
    const { id, reportId } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(reportId)) notFound();
    const { user, company, services } = await requireWorkspace();
    const view = await services.reports.view({ user, company }, reportId);
    if (!view || view.report.projectId !== id) notFound();
    return <ReportEditor projectId={id} view={view} />;
}
