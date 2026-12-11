import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageFrame } from "@/components/hourswise/app-shell";
import { ProjectSetup } from "@/components/hourswise/projects/project-setup";
import { aiOffMessage } from "@/lib/ai-messages";
import { currencyForCountry } from "@/lib/currencies";
import { isSetupStep } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "New project" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ProjectSetupPage({
    params,
    searchParams,
}: {
    params: Promise<{ draftId: string }>;
    searchParams: Promise<{ step?: string; skipped?: string }>;
}) {
    const [{ draftId }, { step, skipped }] = await Promise.all([params, searchParams]);
    if (!UUID.test(draftId)) notFound();
    const { user, company, config, services } = await requireWorkspace();
    const [draft, people, clients, ai, rows, seesBudget] = await Promise.all([
        services.projects.draft(company.id, draftId),
        services.projects.setupPeople(company.id),
        services.clients.list(company.id),
        services.projects.aiStatus(company.id),
        services.projects.rows(company.id),
        services.projects.canSeeDraftBudget(company.id),
    ]);
    if (!draft) notFound();

    const values = { ...draft.values };
    if (!values.timezone) values.timezone = company.timezone ?? "";
    if (!values.budgetCurrency) values.budgetCurrency = currencyForCountry(company.country);

    return (
        <PageFrame title="New project" description="A few short steps. Skip what you don't know yet; it becomes a setup item on the project.">
            <ProjectSetup
                showBudget={seesBudget}
                draftId={draft.id}
                initialStep={isSetupStep(step) ? step : draft.step}
                initialValues={values}
                initialFill={draft.fill}
                initialFiles={draft.files.map((f) => ({ path: f.path, fileName: f.fileName, sizeBytes: f.sizeBytes }))}
                me={{ userId: user.id, name: user.fullName ?? null, email: user.email }}
                members={people?.members ?? []}
                clientPeople={people?.clients ?? []}
                clients={clients.filter((c) => !c.archivedAt).map((c) => ({ id: c.id, name: c.name }))}
                otherProjectNames={rows.filter((r) => !r.archivedAt && r.status !== "closed").map((r) => r.name)}
                ai={ai.available ? { available: true } : { available: false, note: aiOffMessage(ai.reason, company.role === "admin") }}
                workingHours={config.workTime.workingHours}
                defaultCurrency={currencyForCountry(company.country)}
                notice={skipped ? `Some files weren't uploaded: ${skipped}` : null}
            />
        </PageFrame>
    );
}
