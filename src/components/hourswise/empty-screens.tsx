"use client";

import { BarChartSquare02, Building07, CheckDone01, Folder, Plus, Settings01, UserPlus01 } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { PageFrame } from "@/components/hourswise/app-shell";
import { GhostReportCard, GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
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

export const ReportsEmpty = ({ hrefFor = id }: Linker) => (
    <PageFrame title="Reports" description="Weekly and client reports, ready to review, edit and share.">
        <PreviewEmptyState
            icon={BarChartSquare02}
            title="No reports yet"
            description="Reports are built from a project's plan, progress and check-ins. Once a project is running, generate one in a click and edit it before sharing."
            actions={
                <Button size="md" color="secondary" href={hrefFor("/projects")}>
                    Go to projects
                </Button>
            }
            preview={
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    {Array.from({ length: 6 }, (_, i) => (
                        <GhostReportCard key={i} />
                    ))}
                </div>
            }
        />
    </PageFrame>
);

type Tool = { name: string; monogram: string; category: string; description: string };

const TOOLS: { group: string; description: string; tools: Tool[] }[] = [
    {
        group: "Task tracking",
        description: "Task status and updates flow in automatically. These tools stay the source of truth.",
        tools: [
            { name: "Jira", monogram: "J", category: "Task tracking", description: "Sync issues, status and check-in updates both ways." },
            { name: "Asana", monogram: "A", category: "Task tracking", description: "Bring tasks and progress into project health." },
            { name: "Monday", monogram: "M", category: "Task tracking", description: "Follow boards and items without double entry." },
        ],
    },
    {
        group: "Communication",
        description: "Send check-ins and updates where your team already talks.",
        tools: [
            { name: "Microsoft Teams", monogram: "T", category: "Communication", description: "Check-ins, alerts and meeting notes in Teams." },
            { name: "Slack", monogram: "S", category: "Communication", description: "Daily check-ins and blocker alerts in channels." },
            { name: "Google Workspace", monogram: "G", category: "Communication", description: "Calendar for meetings, Drive for documents." },
        ],
    },
];

export const IntegrationsCatalog = () => (
    <PageFrame title="Integrations" description="Connect the tools your team already uses. Everything in Hourswise also works without them.">
        <div className="flex flex-col gap-10">
            {TOOLS.map((section, s) => (
                <section key={section.group} className="flex hw-rise flex-col gap-4" style={{ animationDelay: `${60 + s * 60}ms` }}>
                    <div>
                        <h2 className="font-display text-md font-semibold text-primary">{section.group}</h2>
                        <p className="text-sm text-tertiary">{section.description}</p>
                    </div>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                        {section.tools.map((tool) => (
                            <div key={tool.name} className="flex flex-col gap-5 rounded-xl border border-secondary bg-primary p-5 transition hover:shadow-sm">
                                <div className="flex items-start justify-between">
                                    <span className="flex size-10 items-center justify-center rounded-lg bg-secondary font-display text-md font-semibold text-secondary ring-1 ring-secondary">
                                        {tool.monogram}
                                    </span>
                                    <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-tertiary">Coming soon</span>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <h3 className="text-md font-semibold text-primary">{tool.name}</h3>
                                    <p className="text-sm text-tertiary">{tool.description}</p>
                                </div>
                                <Button size="sm" color="secondary" isDisabled className="w-fit">
                                    Connect
                                </Button>
                            </div>
                        ))}
                    </div>
                </section>
            ))}
        </div>
    </PageFrame>
);

export const SettingsPlaceholder = () => (
    <PageFrame title="Settings" description="Your profile and workspace settings.">
        <EmptyState size="md" icon={Settings01} title="Settings are on the way" description="Profile, workspace and notification settings will live here." />
    </PageFrame>
);
