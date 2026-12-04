import { HomeFirstVisit } from "@/components/hourswise/home/home-first-visit";
import { getCurrentUser } from "@/server/auth/service";
import { countMembers, listMyCompanies } from "@/server/companies/service";
import { listProjects } from "@/server/projects/service";

export default async function HomePage() {
    const [user, companies] = await Promise.all([getCurrentUser(), listMyCompanies()]);
    const company = companies[0];
    const [projects, members] = await Promise.all([listProjects(company.id), countMembers(company.id)]);

    // The full Home (health, attention, check-ins) arrives with project execution (W03). Until then every workspace sees the first visit view.
    return (
        <HomeFirstVisit
            firstName={user?.fullName?.split(" ")[0] ?? null}
            progress={{ workspaceName: company.name, hasProject: projects.length > 0, hasTeammates: members > 1, hasIntegration: false }}
        />
    );
}
