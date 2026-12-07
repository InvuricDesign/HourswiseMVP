import { HomeFirstVisit } from "@/components/hourswise/home/home-first-visit";
import { requireWorkspace } from "@/server/session";

export default async function HomePage() {
    const { user, company, services } = await requireWorkspace();
    const [projects, members, aiAvailable] = await Promise.all([
        services.projects.list(company.id),
        services.workspaces.countMembers(company.id),
        services.projects.aiAvailable(company.id),
    ]);

    // The full Home (health, attention, check-ins) arrives with project execution (W03). Until then every workspace sees the first visit view.
    return (
        <HomeFirstVisit
            firstName={user.fullName?.split(" ")[0] ?? null}
            aiAvailable={aiAvailable}
            progress={{ workspaceName: company.name, hasProject: projects.length > 0, hasTeammates: members > 1, hasIntegration: false }}
        />
    );
}
