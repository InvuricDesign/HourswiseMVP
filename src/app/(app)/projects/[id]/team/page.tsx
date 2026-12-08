import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { TeamScreen } from "@/components/hourswise/projects/team-screen";
import { TeamTabs } from "@/components/hourswise/workload/team-tabs";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Team" };

/** Project Team (Spec A, M03.06). */
export default async function TeamPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { user, company, services } = await requireWorkspace();
    const [overview, team] = await Promise.all([services.projects.overview(id), services.people.team(id)]);
    if (!overview || !team) notFound();
    const p = overview.project;
    const client = p.clientOrgId ? await services.clients.get(company.id, p.clientOrgId) : null;
    const known = new Set(team.members.map((m) => m.email.toLowerCase()));

    return (
        <>
            <ProjectHeader projectId={p.id} projectName={p.name} active="team" archived={isReadOnly(p)} />
            <TeamTabs projectId={p.id} active="members" />
            <TeamScreen
                me={user.id}
                project={{ id: p.id, name: p.name, kind: p.kind }}
                client={client ? { id: client.id, name: client.name, domain: client.domain, archived: Boolean(client.archivedAt) } : null}
                canManage={team.canManage}
                isAdmin={company.role === "admin"}
                members={team.members}
                candidates={team.candidates}
                suggestions={overview.contacts
                    .filter((c) => !c.email || !known.has(c.email.toLowerCase()))
                    .map((c) => ({ name: c.name, email: c.email, role: c.role }))}
            />
        </>
    );
}
