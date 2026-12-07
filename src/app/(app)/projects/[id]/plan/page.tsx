import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlanScreen } from "@/components/hourswise/plan/plan-screen";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Plan" };

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const { company, services } = await requireWorkspace();
    const [view, overview] = await Promise.all([services.plans.view(id, company.settings), services.projects.overview(id)]);
    if (!view || !overview) notFound();

    const p = overview.project;
    return (
        <PlanScreen
            isAdmin={company.role === "admin"}
            data={{
                ...view,
                baseline: view.baseline ? { version: view.baseline.version, approvedAt: view.baseline.approvedAt, approvedByName: view.baseline.approvedByName } : null,
                hasDocuments: overview.documents.length > 0,
                hasScope: Boolean(p.scopeSummary || p.deliverables.length || p.description),
            }}
        />
    );
}
