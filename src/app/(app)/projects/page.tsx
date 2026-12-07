import type { Metadata } from "next";
import { ProjectsEmpty } from "@/components/hourswise/empty-screens";
import { ProjectsTable } from "@/components/hourswise/projects/projects-table";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage() {
    const { company, canCreateProjects, services } = await requireWorkspace();
    const projects = await services.projects.list(company.id);
    if (projects.length === 0) return <ProjectsEmpty canCreate={canCreateProjects} />;
    return (
        <ProjectsTable
            canCreate={canCreateProjects}
            projects={projects.map((p) => ({
                id: p.id,
                name: p.name,
                kind: p.kind,
                status: p.status,
                clientName: p.clientName,
                startDate: p.startDate,
                endDate: p.endDate,
                updatedAt: p.updatedAt,
            }))}
        />
    );
}
