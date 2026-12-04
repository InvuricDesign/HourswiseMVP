"use client";

import { Button } from "@/components/base/buttons/button";
import { AppShell, PageFrame } from "@/components/hourswise/app-shell";
import { HelpPlaceholder, IntegrationsCatalog, ProjectsEmpty, ReportsEmpty, SettingsPlaceholder, TeamEmpty } from "@/components/hourswise/empty-screens";
import { HomeFirstVisit } from "@/components/hourswise/home/home-first-visit";
import { AIUnavailableNotice, DataFreshness, ErrorState, PageLoading } from "@/components/hourswise/states";

const SECTIONS = ["home", "projects", "team", "reports", "integrations", "settings", "help", "states"];

/** Keeps every link inside the gallery so you can click around without logging in. */
const hrefFor = (href: string) => {
    const section = href.split("?")[0].split("/")[1];
    return SECTIONS.includes(section) ? `/dev/shell?section=${section}` : "/dev/shell?section=home";
};

export function DevShell({ section, collapsed }: { section: string; collapsed: boolean }) {
    const screens: Record<string, React.ReactNode> = {
        home: (
            <HomeFirstVisit
                firstName="Ankit"
                progress={{ workspaceName: "Invuric Technologies", hasProject: false, hasTeammates: false, hasIntegration: false }}
                hrefFor={hrefFor}
            />
        ),
        projects: <ProjectsEmpty hrefFor={hrefFor} />,
        team: <TeamEmpty hrefFor={hrefFor} />,
        reports: <ReportsEmpty hrefFor={hrefFor} />,
        integrations: <IntegrationsCatalog />,
        settings: <SettingsPlaceholder />,
        help: <HelpPlaceholder />,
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
        >
            {screens[section] ?? screens.home}
        </AppShell>
    );
}
