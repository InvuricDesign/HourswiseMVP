import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ClientPage } from "@/components/hourswise/clients/client-page";
import { requireWorkspace } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
    const { id } = await params;
    const { company, services } = await requireWorkspace();
    return { title: (await services.clients.get(company.id, id))?.name ?? "Client" };
}

/** A client organisation (Spec A, M03.03 to M03.05). */
export default async function ClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { user, company, seesPeople, services } = await requireWorkspace();
    if (!seesPeople) redirect("/home");
    const [client, people] = await Promise.all([services.clients.get(company.id, id), services.clients.people(id)]);
    if (!client || !people) notFound();

    // The client's projects this person leads (Admins: all), for invites.
    const teams = company.role === "admin" ? null : await Promise.all(client.projects.map(async (p) => [p, await services.people.team(p.id)] as const));
    const mine =
        company.role === "admin"
            ? client.projects
            : (teams ?? []).filter(([, t]) => t?.members.some((m) => m.userId === user.id && m.role === "pm")).map(([p]) => p);

    return (
        <ClientPage
            client={{ ...client, archived: Boolean(client.archivedAt) }}
            people={people.people}
            invites={people.invites}
            canManagePeople={people.canManage}
            canEdit={company.role !== "leadership"}
            myProjects={mine.filter((p) => p.status !== "closed").map((p) => ({ id: p.id, name: p.name }))}
        />
    );
}
