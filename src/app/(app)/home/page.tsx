import { HomeScreen } from "@/components/hourswise/home/home-screen";
import { WelcomeCard } from "@/components/hourswise/home/welcome-card";
import { aiOffMessage } from "@/lib/ai-messages";
import { ROLE_LABELS } from "@/server/domain/invitation";
import { requireWorkspace } from "@/server/session";

/** Home (Spec A, M04): what needs me today, laid out by role. */
export default async function HomePage({ searchParams }: { searchParams: Promise<{ checklist?: string }> }) {
    const { user, company, membership, canCreateProjects, isPm, services } = await requireWorkspace();
    const { checklist } = await searchParams;
    // The Help menu's "Show getting started checklist" brings a hidden checklist back.
    const mine = await services.checkIns.mine({ user, company }).catch(() => null);
    const checkInDue = mine && mine.open && mine.status !== "submitted" ? { dayLabel: mine.dayLabel, missed: mine.status === "missed" } : null;
    const [shown, ai] = await Promise.all([
        services.home.view(company, { isPm, canCreate: canCreateProjects, showChecklist: checklist === "show", userId: user.id, checkInDue }),
        services.projects.aiStatus(company.id),
    ]);

    // M01.07: invited people see a one time welcome card naming the workspace and their role.
    const banner =
        membership && !membership.welcomed ? (
            <WelcomeCard workspaceName={company.name} role={ROLE_LABELS[company.role] ?? "Team Member"} projects={shown.projects} />
        ) : null;

    return (
        <HomeScreen
            firstName={user.fullName?.split(" ")[0] ?? null}
            role={shown.role}
            greeting={shown.greeting}
            attention={shown.attention}
            attentionShown={shown.attentionShown}
            checklist={shown.checklist}
            portfolio={shown.portfolio}
            escalations={shown.escalations}
            checkIn={
                mine ? { dayLabel: mine.dayLabel, due: Boolean(checkInDue), missed: Boolean(checkInDue?.missed), submitted: mine.status === "submitted" } : null
            }
            start={{ canCreate: canCreateProjects, projects: shown.projects, clients: shown.clients, chips: shown.chips, summaries: shown.summaries }}
            aiAvailable={ai.available}
            aiOffNote={ai.available ? undefined : aiOffMessage(ai.reason, company.role === "admin")}
            canCreate={canCreateProjects}
            banner={banner}
        />
    );
}
