import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageFrame } from "@/components/hourswise/app-shell";
import { ProjectDetailsForm } from "@/components/hourswise/projects/project-details-form";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Edit project" };

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const { company, config, services } = await requireWorkspace();
    const [overview, rows] = await Promise.all([services.projects.overview(id), services.projects.rows(company.id)]);
    if (!overview) notFound();
    const p = overview.project;
    return (
        <PageFrame title="Edit project" description={p.name}>
            <ProjectDetailsForm
                projectId={p.id}
                kind={p.kind}
                clientName={p.clientName}
                workingHours={config.workTime.workingHours}
                otherProjectNames={rows.filter((r) => r.id !== p.id && !r.archivedAt).map((r) => r.name)}
                initial={{
                    name: p.name,
                    scopeSummary: p.scopeSummary ?? "",
                    startDate: p.startDate ?? "",
                    endDate: p.endDate ?? "",
                    timezone: p.timezone ?? company.timezone ?? "",
                    clientTimezone: p.clientTimezone ?? "",
                    budgetAmount: p.budgetAmount === null ? "" : String(p.budgetAmount),
                    budgetCurrency: p.budgetCurrency ?? "",
                    budgetNote: p.budgetNote ?? "",
                    deliverables: p.deliverables,
                }}
            />
        </PageFrame>
    );
}
