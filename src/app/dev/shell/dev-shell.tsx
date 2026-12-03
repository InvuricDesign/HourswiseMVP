"use client";

import { Button } from "@/components/base/buttons/button";
import { AppShell, PageFrame } from "@/components/hourswise/app-shell";
import {
    HelpPlaceholder,
    HomeEmpty,
    IntegrationsEmpty,
    ProjectsEmpty,
    ReportsEmpty,
    SettingsPlaceholder,
    TeamEmpty,
} from "@/components/hourswise/empty-screens";
import { AIUnavailableNotice, DataFreshness, ErrorState, PageLoading } from "@/components/hourswise/states";

const sections: Record<string, React.ReactNode> = {
    home: <HomeEmpty firstName="Ankit" />,
    projects: <ProjectsEmpty />,
    team: <TeamEmpty />,
    reports: <ReportsEmpty />,
    integrations: <IntegrationsEmpty />,
    settings: <SettingsPlaceholder />,
    help: <HelpPlaceholder />,
    states: (
        <PageFrame title="State patterns" description="Shared loading, error, AI unavailable and stale data patterns.">
            <div className="flex flex-col gap-8">
                <section className="rounded-xl ring-1 ring-secondary">
                    <PageLoading label="Loading project" />
                </section>
                <section className="rounded-xl ring-1 ring-secondary">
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

export function DevShell({ section }: { section: string }) {
    return (
        <AppShell user={{ fullName: "Ankit Dev Dumra", email: "ankit@invuric.co" }} company={{ name: "Invuric Technologies", role: "admin" }} activeUrl={`/${section}`} onSignOut={async () => {}}>
            {sections[section] ?? sections.home}
        </AppShell>
    );
}
