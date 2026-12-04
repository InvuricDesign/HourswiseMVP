import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProjectOverview } from "@/components/hourswise/projects/project-overview";
import { requireWorkspace } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
    const { id } = await params;
    const { services } = await requireWorkspace();
    const project = (await services.projects.overview(id))?.project;
    return { title: project?.name ?? "Project" };
}

export default async function ProjectPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ created?: string; updated?: string; warn?: string }>;
}) {
    const [{ id }, { created, updated, warn }] = await Promise.all([params, searchParams]);
    const { services } = await requireWorkspace();
    const overview = await services.projects.overview(id);
    if (!overview) notFound();

    return (
        <ProjectOverview
            project={overview.project}
            setupItems={overview.entity.outstandingSetupItems()}
            setupProgress={overview.entity.setupProgress()}
            contacts={overview.contacts}
            documents={overview.documents}
            banner={created ? "created" : updated ? "updated" : null}
            warning={warn ?? null}
        />
    );
}
