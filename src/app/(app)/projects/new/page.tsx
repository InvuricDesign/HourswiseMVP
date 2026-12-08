import { Lock01 } from "@untitledui/icons";
import type { Metadata } from "next";
import { Button } from "@/components/base/buttons/button";
import { PageFrame } from "@/components/hourswise/app-shell";
import { FormAlert } from "@/components/hourswise/forms";
import { AutoStartManual, NewProjectStart, ProjectLimitScreen } from "@/components/hourswise/projects/new-project";
import { aiOffMessage } from "@/lib/ai-messages";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "New project" };

type Search = { mode?: string; kind?: string; name?: string; client?: string; brief?: string; error?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function NewProjectPage({ searchParams }: { searchParams: Promise<Search> }) {
    const { mode, kind, name, client, brief, error } = await searchParams;
    const { company, canCreateProjects, isPm, services } = await requireWorkspace();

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

    // M05.01 step 1: the limit is checked before anything is typed.
    const room = await services.projects.roomForProject(company.id);
    if (!room.allowed) {
        const admins = company.role === "admin" ? [] : (await services.workspaces.memberNames(company.id)).filter((m) => m.role === "admin").map((m) => m.name);
        return (
            <PageFrame title="New project">
                <ProjectLimitScreen
                    message={room.message ?? "Your workspace has reached its active project limit."}
                    isAdmin={company.role === "admin"}
                    canRequest={company.role === "admin" || isPm}
                    admins={admins}
                />
            </PageFrame>
        );
    }

    // From the Home start box ("create a project for Flick website redesign") or a client page: straight into the steps, prefilled.
    if (mode === "manual" || client) {
        const clients = client ? await services.clients.list(company.id) : [];
        const org = client
            ? UUID.test(client)
                ? clients.find((c) => c.id === client)
                : clients.find((c) => c.name.toLowerCase() === client.trim().toLowerCase())
            : undefined;
        const typedClient = client && !org && !UUID.test(client) ? client.trim().slice(0, 160) : "";
        return (
            <PageFrame title="New project">
                <AutoStartManual
                    prefill={{
                        kind: kind === "internal" ? "internal" : org || typedClient ? "client" : null,
                        clientOrgId: org?.id ?? null,
                        newClient: typedClient ? { name: typedClient, website: "", confirmedNew: false } : null,
                        name: (name ?? "").slice(0, 160),
                        scopeSummary: brief && brief !== name ? brief.slice(0, 2000) : "",
                    }}
                />
            </PageFrame>
        );
    }

    const [ai, drafts] = await Promise.all([services.projects.aiStatus(company.id), services.projects.drafts(company.id)]);
    return (
        <PageFrame title="New project" description="Start from your documents, or set it up by hand. Either way it takes a few short steps.">
            {error && (
                <div className="mb-6">
                    <FormAlert>{error}</FormAlert>
                </div>
            )}
            <NewProjectStart
                aiAvailable={ai.available}
                aiOffNote={ai.available ? undefined : aiOffMessage(ai.reason, company.role === "admin")}
                drafts={drafts.map((d) => ({ id: d.id, title: d.title, updatedAt: d.updatedAt }))}
            />
        </PageFrame>
    );
}
