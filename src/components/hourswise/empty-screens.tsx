"use client";

import { BarChartSquare02, Folder, FolderPlus, HelpCircle, Plus, Settings01, UploadCloud02, Users01, Zap } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { PageFrame } from "@/components/hourswise/app-shell";
import { EmptyState } from "@/components/hourswise/states";

/**
 * First time screens for each company level section.
 * Copy explains what will live here and the one step that fills it.
 */

export const HomeEmpty = ({ firstName }: { firstName?: string | null }) => (
    <PageFrame title={firstName ? `Welcome, ${firstName}` : "Welcome to Hourswise"} description="Everything that needs your attention across projects will show up here.">
        <EmptyState
            icon={FolderPlus}
            title="Start with your first project"
            description="Upload an SOW or PRD and Hourswise drafts the project details for you to review. No documents yet? Set it up manually in a couple of minutes."
            primaryAction={
                <Button size="lg" iconLeading={UploadCloud02} href="/projects/new?mode=upload">
                    Upload documents
                </Button>
            }
            secondaryAction={
                <Button size="lg" color="secondary" href="/projects/new?mode=manual">
                    Set up manually
                </Button>
            }
        />
    </PageFrame>
);

export const ProjectsEmpty = () => (
    <PageFrame
        title="Projects"
        description="Every project in your workspace, with its health and what needs attention."
        actions={
            <Button size="md" iconLeading={Plus} href="/projects/new">
                New project
            </Button>
        }
    >
        <EmptyState
            icon={Folder}
            title="No projects yet"
            description="Create a project to bring its documents, plan, team and updates into one place."
            primaryAction={
                <Button size="lg" iconLeading={Plus} href="/projects/new">
                    New project
                </Button>
            }
        />
    </PageFrame>
);

export const TeamEmpty = () => (
    <PageFrame title="Team" description="Who's in your workspace, what they own and how busy they are.">
        <EmptyState
            icon={Users01}
            title="It's just you for now"
            description="Invite the people you run projects with. Team members can answer daily check-ins without learning another tool."
            primaryAction={
                <Button size="lg" iconLeading={Plus} isDisabled>
                    Invite people
                </Button>
            }
        />
    </PageFrame>
);

export const ReportsEmpty = () => (
    <PageFrame title="Reports" description="Weekly and client reports you've generated, ready to review and share.">
        <EmptyState
            icon={BarChartSquare02}
            title="No reports yet"
            description="Reports are built from a project's plan, progress and check-ins. Once a project is running, you can generate one in a click and edit it before sharing."
            primaryAction={
                <Button size="lg" color="secondary" href="/projects">
                    Go to projects
                </Button>
            }
        />
    </PageFrame>
);

export const IntegrationsEmpty = () => (
    <PageFrame title="Integrations" description="Connect the tools your team already uses. They stay the source of truth; Hourswise reads from them.">
        <EmptyState
            icon={Zap}
            title="No tools connected"
            description="Connect Jira, Asana or Monday so task updates flow in automatically, and Teams, Slack or Google for communication. Everything still works without them."
            primaryAction={
                <Button size="lg" isDisabled>
                    Connect a tool
                </Button>
            }
        />
    </PageFrame>
);

export const SettingsPlaceholder = () => (
    <PageFrame title="Settings" description="Your profile and workspace settings.">
        <EmptyState size="md" icon={Settings01} title="Settings are on the way" description="Profile, workspace and notification settings will live here." />
    </PageFrame>
);

export const HelpPlaceholder = () => (
    <PageFrame title="Help" description="Guides for PMs and team members.">
        <EmptyState size="md" icon={HelpCircle} title="Help centre is on the way" description="Guides for every workflow will live here." />
    </PageFrame>
);
