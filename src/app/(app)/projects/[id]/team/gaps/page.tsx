import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GapsScreen } from "@/components/hourswise/coordination/gaps-screen";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { TeamTabs } from "@/components/hourswise/workload/team-tabs";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Gaps" };

/** Team, Gaps tab (Spec C M09.05): coordination gaps found by rules, each with one fix. */
export default async function GapsPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { company, services } = await requireWorkspace();
    const [overview, team, plan] = await Promise.all([services.projects.overview(id), services.people.team(id), services.plans.view(id, company)]);
    if (!overview) notFound();
    const archived = isReadOnly(overview.project);
    const { gaps, canManage } = await services.coordination.gaps(company, id);
    const members = (team?.members ?? []).filter((m) => m.role !== "client" && m.active).map((m) => ({ userId: m.userId, name: m.name ?? m.email }));
    const load = canManage && !archived ? await services.workload.forProject(company, id, members, 1).catch(() => null) : null;
    const titles = Object.fromEntries((plan?.items ?? []).map((i) => [i.id, { title: i.title, ownerId: i.ownerId }]));
    return (
        <>
            <ProjectHeader projectId={id} projectName={overview.project.name} active="team" archived={archived} />
            <TeamTabs projectId={id} active="gaps" />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-6 pb-16 lg:px-8">
                <div className="hw-rise">
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Coordination gaps</h1>
                    <p className="text-md text-tertiary">Commitments falling between people, caught before they cause a delay.</p>
                </div>
                <GapsScreen projectId={id} gaps={gaps} canManage={canManage} assignees={load?.assignees ?? []} titles={titles} archived={archived} />
            </div>
        </>
    );
}
