import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BoardScreen } from "@/components/hourswise/coordination/board-screen";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { TeamTabs } from "@/components/hourswise/workload/team-tabs";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Priorities" };

/** Team, Priorities tab (Spec C M09.04): the Priority Board. Only the PM reorders. */
export default async function PrioritiesPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { company, services } = await requireWorkspace();
    const overview = await services.projects.overview(id);
    if (!overview) notFound();
    const view = await services.coordination.board(company, id);
    const archived = isReadOnly(overview.project);
    return (
        <>
            <ProjectHeader projectId={id} projectName={overview.project.name} active="team" archived={archived} />
            <TeamTabs projectId={id} active="priorities" />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-6 pb-16 lg:px-8">
                <div className="hw-rise">
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Priorities</h1>
                    <p className="text-md text-tertiary">What the team works on first: Now, Next and Later.</p>
                </div>
                <BoardScreen projectId={id} view={view} archived={archived} />
            </div>
        </>
    );
}
