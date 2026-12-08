"use client";

import { Building07, CheckDone01, Folder, Plus, Settings01, UserPlus01 } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { PageFrame } from "@/components/hourswise/app-shell";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { EmptyState } from "@/components/hourswise/states";

/**
 * First time screens for each company level section.
 * Each shows a faded preview of the filled page, says what will live here,
 * and offers the one step that fills it.
 */

type Linker = { hrefFor?: (href: string) => string; canCreate?: boolean };
const id = (h: string) => h;

export const ProjectsEmpty = ({ hrefFor = id, canCreate = true }: Linker) => (
    <PageFrame
        title="Projects"
        description="Every project in your workspace, with its health and what needs attention."
        actions={
            canCreate ? (
                <Button size="sm" iconLeading={Plus} href={hrefFor("/projects/new")}>
                    New project
                </Button>
            ) : undefined
        }
    >
        <PreviewEmptyState
            icon={Folder}
            title="No projects yet"
            description={
                canCreate
                    ? "Create a project to bring its documents, plan, team and daily updates into one place."
                    : "Projects you're added to will show here. In this workspace, only Admins and chosen people create projects."
            }
            actions={
                canCreate && (
                    <>
                        <Button size="md" color="secondary" href={hrefFor("/projects/new?mode=manual")}>
                            Set up manually
                        </Button>
                        <Button size="md" iconLeading={Plus} href={hrefFor("/projects/new")}>
                            New project
                        </Button>
                    </>
                )
            }
            preview={<GhostTable rows={6} />}
        />
    </PageFrame>
);

export const PeopleEmpty = ({ hrefFor = id }: Linker) => (
    <PageFrame
        title="People"
        description="Who's in your workspace, what they own and how busy they are."
        actions={
            <Button size="sm" iconLeading={UserPlus01} href={hrefFor("/people?invite=1")}>
                Invite people
            </Button>
        }
    >
        <PreviewEmptyState
            icon={UserPlus01}
            title="It's just you for now"
            description="Invite the people you run projects with. Team members answer daily check-ins from a link, without learning another tool."
            actions={
                <Button size="md" iconLeading={UserPlus01} href={hrefFor("/people?invite=1")}>
                    Invite people
                </Button>
            }
            preview={<GhostTable rows={5} avatar />}
        />
    </PageFrame>
);

export const MyWorkEmpty = ({ hrefFor = id }: Linker) => (
    <PageFrame title="My work" description="Your tasks, check-ins, actions and the approvals you're waiting on, across every project.">
        <PreviewEmptyState
            icon={CheckDone01}
            title="Nothing assigned to you yet"
            description="When you own a task or someone asks you for something, it shows here so you can start your day from one list."
            actions={
                <Button size="md" color="secondary" href={hrefFor("/projects")}>
                    Go to projects
                </Button>
            }
            preview={<GhostTable rows={6} />}
        />
    </PageFrame>
);

export const ClientsEmpty = ({ hrefFor = id }: Linker) => (
    <PageFrame title="Clients" description="The organisations you deliver for, their people and their projects.">
        <PreviewEmptyState
            icon={Building07}
            title="No clients yet"
            description="Clients are added when you create a client project. Each one keeps its people, holidays and projects together."
            actions={
                <Button size="md" iconLeading={Plus} href={hrefFor("/projects/new")}>
                    New client project
                </Button>
            }
            preview={<GhostTable rows={5} avatar />}
        />
    </PageFrame>
);

export const SettingsPlaceholder = () => (
    <PageFrame title="Settings" description="Your profile and workspace settings.">
        <EmptyState size="md" icon={Settings01} title="Settings are on the way" description="Profile, workspace and notification settings will live here." />
    </PageFrame>
);
