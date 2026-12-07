import { HomeFirstVisit } from "@/components/hourswise/home/home-first-visit";
import { WelcomeCard } from "@/components/hourswise/home/welcome-card";
import { aiOffMessage } from "@/lib/ai-messages";
import { ROLE_LABELS } from "@/server/domain/invitation";
import { requireWorkspace } from "@/server/session";

export default async function HomePage() {
    const { user, company, membership, canCreateProjects, services } = await requireWorkspace();
    const [projects, members, ai] = await Promise.all([
        services.projects.list(company.id),
        services.workspaces.countMembers(company.id),
        services.projects.aiStatus(company.id),
    ]);

    // M01.07: invited people see a one time welcome card naming the workspace and their role.
    const banner =
        membership && !membership.welcomed ? (
            <WelcomeCard
                workspaceName={company.name}
                role={ROLE_LABELS[company.role] ?? "Team Member"}
                projects={projects.map((p) => ({ id: p.id, name: p.name }))}
            />
        ) : null;

    // The full Home (M04) arrives with the next modules. Until then every workspace sees the first visit view.
    return (
        <HomeFirstVisit
            firstName={user.fullName?.split(" ")[0] ?? null}
            aiAvailable={ai.available}
            aiOffNote={ai.available ? undefined : aiOffMessage(ai.reason, company.role === "admin")}
            canCreateProjects={canCreateProjects}
            banner={banner}
            progress={{ workspaceName: company.name, hasProject: projects.length > 0, hasTeammates: members > 1, hasIntegration: false }}
        />
    );
}
