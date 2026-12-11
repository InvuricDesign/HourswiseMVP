import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ClientsScreen } from "@/components/hourswise/clients/clients-screen";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Clients" };

/** Clients (Spec A, M03.03): Admins, PMs and Internal Leadership (read only). */
export default async function ClientsPage() {
    const { company, seesPeople, services } = await requireWorkspace();
    if (!seesPeople) redirect("/home");
    const clients = await services.clients.list(company.id);
    const pending = await services.coordination
        .pendingClientActions(clients.flatMap((c) => c.projects.map((p) => p.id)))
        .catch(() => new Map<string, number>());
    return (
        <ClientsScreen
            canAdd={company.role !== "leadership"}
            clients={clients.map((c) => ({
                id: c.id,
                name: c.name,
                logoUrl: c.logoUrl,
                website: c.website,
                archived: Boolean(c.archivedAt),
                projects: c.projects.length,
                activeProjects: c.projects.filter((p) => p.status !== "closed").length,
                people: c.peopleCount,
                pending: c.projects.reduce((n, p) => n + (pending.get(p.id) ?? 0), 0),
            }))}
        />
    );
}
