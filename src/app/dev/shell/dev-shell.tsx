"use client";

import { Button } from "@/components/base/buttons/button";
import { AppShell, PageFrame } from "@/components/hourswise/app-shell";
import {
    ClientsEmpty,
    IntegrationsCatalog,
    MyWorkEmpty,
    PeopleEmpty,
    ProjectsEmpty,
    ReportsEmpty,
} from "@/components/hourswise/empty-screens";
import { SettingsScreen, type SettingsScreenData } from "@/components/hourswise/settings/settings-screen";
import { HomeFirstVisit } from "@/components/hourswise/home/home-first-visit";
import { AIUnavailableNotice, DataFreshness, ErrorState, PageLoading } from "@/components/hourswise/states";

const SECTIONS = ["home", "my-work", "projects", "clients", "people", "reports", "settings", "integrations", "states"];

/** Keeps every link inside the gallery so you can click around without logging in. */
const hrefFor = (href: string) => {
    const section = href.split("?")[0].split("/")[1];
    return SECTIONS.includes(section) ? `/dev/shell?section=${section}` : "/dev/shell?section=home";
};

export function DevShell({ section, collapsed, settings, settingsTab }: { section: string; collapsed: boolean; settings: SettingsScreenData; settingsTab?: string }) {
    const screens: Record<string, React.ReactNode> = {
        home: (
            <HomeFirstVisit
                firstName="Ankit"
                progress={{ workspaceName: "Invuric Technologies", hasProject: false, hasTeammates: false, hasIntegration: false }}
                hrefFor={hrefFor}
            />
        ),
        projects: <ProjectsEmpty hrefFor={hrefFor} />,
        "my-work": <MyWorkEmpty hrefFor={hrefFor} />,
        clients: <ClientsEmpty hrefFor={hrefFor} />,
        people: <PeopleEmpty hrefFor={hrefFor} />,
        reports: <ReportsEmpty hrefFor={hrefFor} />,
        integrations: <IntegrationsCatalog />,
        settings: (
            <PageFrame title="Settings" description="Workspace settings for Invuric Technologies. New projects start with these defaults.">
                <SettingsScreen data={settings} initialTab={settingsTab} />
            </PageFrame>
        ),
        states: (
            <PageFrame title="State patterns" description="Shared loading, error, AI unavailable and data freshness patterns.">
                <div className="flex flex-col gap-8">
                    <section className="rounded-xl border border-secondary p-5">
                        <PageLoading label="Loading project" />
                    </section>
                    <section className="rounded-xl border border-secondary">
                        <ErrorState message="We couldn't reach the server. Check your connection and try again." onRetry={() => {}} />
                    </section>
                    <AIUnavailableNotice
                        message="AI is unavailable right now. Everything else on this page is up to date."
                        onRetry={() => {}}
                        manualAction={
                            <Button size="sm" color="secondary">
                                Write it manually
                            </Button>
                        }
                    />
                    <div className="flex flex-col gap-2">
                        <DataFreshness source="Jira" lastUpdated={new Date(Date.now() - 1000 * 60 * 12)} isStale={false} />
                        <DataFreshness source="Jira" lastUpdated={new Date(Date.now() - 1000 * 60 * 60 * 30)} isStale />
                        <DataFreshness source="Daily check-ins" lastUpdated={null} isStale />
                    </div>
                </div>
            </PageFrame>
        ),
    };

    return (
        <AppShell
            user={{ fullName: "Ankit Dev Dumra", email: "ankit@invuric.co" }}
            company={{ name: "Invuric Technologies", role: "admin" }}
            activeUrl={`/${section}`}
            initialCollapsed={collapsed}
            hrefFor={hrefFor}
            onSignOut={async () => {}}
            notifications={[
                {
                    id: "n1",
                    title: "Charito approved the design sign off",
                    body: "Flick Connect: Design sign off",
                    link: "/projects",
                    readAt: null,
                    createdAt: new Date(Date.now() - 1000 * 60 * 8).toISOString(),
                },
                {
                    id: "n2",
                    title: "You own QA round 1",
                    body: "Assigned by Ankit in Flick Connect",
                    link: "/projects",
                    readAt: new Date().toISOString(),
                    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(),
                },
            ]}
            unreadNotifications={1}
            memberships={[
                { id: "a", name: "Invuric Technologies", kind: "internal", detail: "Workspace Admin", unread: 1, current: true },
                { id: "b", name: "Sins of Design", kind: "internal", detail: "Team Member", unread: 3, current: false },
                { id: "c", name: "Flick Anticimex", kind: "client", detail: "Client portal, Flick Connect", unread: 0, current: false },
            ]}
            onSwitchWorkspace={async () => {}}
            onMarkNotificationsRead={async () => {}}
        >
            {screens[section] ?? screens.home}
        </AppShell>
    );
}
