import { Lock01 } from "@untitledui/icons";
import type { Metadata } from "next";
import { Button } from "@/components/base/buttons/button";
import { PageFrame } from "@/components/hourswise/app-shell";
import { ManualProjectForm, NewProjectStart } from "@/components/hourswise/projects/new-project";
import { aiOffMessage } from "@/lib/ai-messages";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "New project" };

type Search = { mode?: string; kind?: string; name?: string; client?: string; brief?: string; resume?: string };

export default async function NewProjectPage({ searchParams }: { searchParams: Promise<Search> }) {
    const { mode, kind, name, client, brief, resume } = await searchParams;
    const { company, canCreateProjects, services } = await requireWorkspace();

    // M02.06: a direct link explains who can create projects.
    if (!canCreateProjects) {
        const admins = (await services.workspaces.memberNames(company.id)).filter((m) => m.role === "admin").map((m) => m.name);
        return (
            <PageFrame title="New project">
                <div className="mx-auto flex max-w-md hw-rise flex-col items-center gap-4 py-16 text-center">
                    <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-fg-brand-primary shadow-md ring-1 ring-secondary">
                        <Lock01 className="size-6" />
                    </span>
                    <h2 className="font-display text-xl font-semibold text-primary">You can't create projects here</h2>
                    <p className="text-md text-tertiary">
                        {company.role === "leadership"
                            ? "Internal Leadership sees every project but doesn't create them."
                            : `In ${company.name}, only Admins and people they choose create projects.`}{" "}
                        {admins.length ? `Ask ${admins.slice(0, 3).join(", ")} to create one or to add you.` : "Ask your Admin."}
                    </p>
                    <Button href="/projects" color="secondary">
                        Back to projects
                    </Button>
                </div>
            </PageFrame>
        );
    }

    if (mode === "manual") {
        return (
            <PageFrame title="New project" description="Only the name is required now. Everything you skip shows up as a setup item on the project.">
                <ManualProjectForm
                    resume={resume === "1"}
                    initial={{
                        name: (name ?? "").slice(0, 160),
                        kind: kind === "internal" ? "internal" : "client",
                        // From the Home start box (M04.01): "create a project for Flick website redesign".
                        clientName: (client ?? "").slice(0, 160),
                        description: brief && brief !== name ? brief.slice(0, 2000) : "",
                    }}
                />
            </PageFrame>
        );
    }

    const ai = await services.projects.aiStatus(company.id);
    return (
        <PageFrame title="New project" description="Start from your documents, or set it up by hand.">
            <NewProjectStart aiAvailable={ai.available} aiOffNote={ai.available ? undefined : aiOffMessage(ai.reason, company.role === "admin")} />
        </PageFrame>
    );
}
