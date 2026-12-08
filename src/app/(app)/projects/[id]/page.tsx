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
    searchParams: Promise<{ created?: string; updated?: string; warn?: string; approved?: string }>;
}) {
    const [{ id }, { created, updated, warn, approved }] = await Promise.all([params, searchParams]);
    const { company, services } = await requireWorkspace();
    const [overview, view] = await Promise.all([services.projects.overview(id), services.plans.view(id, company)]);
    if (!overview) notFound();

    return (
        <ProjectOverview
            project={overview.project}
            setupItems={overview.setup}
            contacts={overview.contacts}
            documents={overview.documents}
            banner={created ? "created" : approved ? "approved" : updated ? "updated" : null}
            warning={warn ?? null}
            plan={{
                itemCount: view?.items.filter((i) => i.type !== "phase" && i.review === null).length ?? 0,
                phases: (view?.items ?? [])
                    .filter((i) => i.type === "phase" && i.review === null)
                    .map((p) => ({ id: p.id, title: p.title, startDate: view!.phaseSpans[p.id]?.startDate ?? null, endDate: view!.phaseSpans[p.id]?.endDate ?? null })),
                start: view?.span.start ?? null,
                end: view?.span.end ?? null,
                criticalCount: view?.critical.length ?? 0,
                baseline: view?.baseline ? { version: view.baseline.version, approvedAt: view.baseline.approvedAt } : null,
                outstanding: view?.baseline ? view.check.outstanding : [],
            }}
        />
    );
}
