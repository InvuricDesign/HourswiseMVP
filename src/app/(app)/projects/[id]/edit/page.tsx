import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageFrame } from "@/components/hourswise/app-shell";
import { EditProjectForm } from "@/components/hourswise/projects/project-overview";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Edit project" };

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const { services } = await requireWorkspace();
    const overview = await services.projects.overview(id);
    if (!overview) notFound();
    const p = overview.project;
    return (
        <PageFrame title="Edit project" description={p.name}>
            <EditProjectForm
                projectId={p.id}
                existingContacts={overview.contacts}
                initial={{
                    name: p.name,
                    kind: p.kind,
                    clientName: p.clientName ?? "",
                    description: p.description ?? "",
                    startDate: p.startDate ?? "",
                    endDate: p.endDate ?? "",
                    timezone: p.timezone ?? "",
                    scopeSummary: p.scopeSummary ?? "",
                    deliverables: p.deliverables,
                    budget: p.budget ?? "",
                    contacts: [],
                }}
            />
        </PageFrame>
    );
}
