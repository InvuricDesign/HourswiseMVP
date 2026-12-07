import type { Metadata } from "next";
import { PageFrame } from "@/components/hourswise/app-shell";
import { ManualProjectForm, NewProjectStart } from "@/components/hourswise/projects/new-project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "New project" };

type Search = { mode?: string; kind?: string; name?: string; brief?: string; resume?: string };

export default async function NewProjectPage({ searchParams }: { searchParams: Promise<Search> }) {
    const { mode, kind, name, brief, resume } = await searchParams;
    const { company, services } = await requireWorkspace();

    if (mode === "manual") {
        return (
            <PageFrame title="New project" description="Only the name is required now. Everything you skip shows up as a setup item on the project.">
                <ManualProjectForm
                    resume={resume === "1"}
                    initial={{
                        name: (name ?? "").slice(0, 160),
                        kind: kind === "internal" ? "internal" : "client",
                        description: brief && brief !== name ? brief.slice(0, 2000) : "",
                    }}
                />
            </PageFrame>
        );
    }

    return (
        <PageFrame title="New project" description="Start from your documents, or set it up by hand.">
            <NewProjectStart aiAvailable={await services.projects.aiAvailable(company.id)} />
        </PageFrame>
    );
}
