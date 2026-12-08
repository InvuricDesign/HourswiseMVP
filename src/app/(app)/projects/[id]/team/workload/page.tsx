import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { TeamTabs } from "@/components/hourswise/workload/team-tabs";
import { WorkloadScreen } from "@/components/hourswise/workload/workload-screen";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Workload" };

/** Team, Workload tab (Spec C M12.03, M12.04, M12.05): the project's people, with their load across all projects. */
export default async function ProjectWorkloadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ weeks?: string }> }) {
    const [{ id }, { weeks }] = await Promise.all([params, searchParams]);
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { company, services } = await requireWorkspace();
    const [overview, team] = await Promise.all([services.projects.overview(id), services.people.team(id)]);
    if (!overview || !team) notFound();
    const count = weeks === "8" ? 8 : 4;
    const members = team.members.filter((m) => m.role !== "client" && m.active).map((m) => ({ userId: m.userId, name: m.name ?? m.email }));
    const view = await services.workload.forProject(company, id, members, count);
    const archived = isReadOnly(overview.project);
    return (
        <>
            <ProjectHeader projectId={id} projectName={overview.project.name} active="team" archived={archived} />
            <TeamTabs projectId={id} active="workload" />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-16 lg:px-8">
                <div className="hw-rise">
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Workload</h1>
                    <p className="text-md text-tertiary">Each person's booked hours per week across all their projects, so work goes to people with room.</p>
                </div>
                <WorkloadScreen
                    view={{ ...view, canReassign: view.canReassign && !archived }}
                    weekCount={count}
                    projectId={id}
                    baseHref={`/projects/${id}/team/workload`}
                />
            </div>
        </>
    );
}
