import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ProjectSettingsScreen } from "@/components/hourswise/projects/project-settings-screen";
import { readHealthSettings } from "@/server/domain/health";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Project settings" };

/** Project settings (Spec B M05.09, M05.10): details, health rules, archive and delete. PMs and Admins only. */
export default async function ProjectSettingsPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { company, config, user, services } = await requireWorkspace();
    const [overview, rows, team] = await Promise.all([services.projects.overview(id), services.projects.rows(company.id), services.people.team(id)]);
    if (!overview) notFound();
    const p = overview.project;
    const leads = (team?.members ?? []).some((m) => m.userId === user.id && m.role === "pm");
    if (company.role !== "admin" && !leads) redirect(`/projects/${id}`);
    const [checkIns, evidenceRule] = await Promise.all([services.checkIns.settingsView(company, id, !p.archivedAt), services.quality.rule(id)]);

    return (
        <ProjectSettingsScreen
            projectId={p.id}
            projectName={p.name}
            kind={p.kind}
            clientName={p.clientName}
            archivedAt={p.archivedAt}
            workingHours={config.workTime.workingHours}
            otherProjectNames={rows.filter((r) => r.id !== p.id && !r.archivedAt).map((r) => r.name)}
            clientPeople={(team?.members ?? []).filter((m) => m.role === "client" && m.active).map((m) => ({ userId: m.userId, name: m.name ?? m.email }))}
            health={readHealthSettings(p.healthSettings)}
            canSeeBudget={p.canSeeBudget}
            budgetVisibility={p.budgetVisibility}
            workspaceBudgetRule={config.governance.budgetVisibility}
            checkIns={checkIns}
            clientStatusHidden={p.clientStatusHidden}
            evidenceRule={evidenceRule}
            initial={{
                name: p.name,
                scopeSummary: p.scopeSummary ?? "",
                startDate: p.startDate ?? "",
                endDate: p.endDate ?? "",
                timezone: p.timezone ?? company.timezone ?? "",
                clientTimezone: p.clientTimezone ?? "",
                budgetAmount: p.budgetAmount === null ? "" : String(p.budgetAmount),
                budgetCurrency: p.budgetCurrency ?? "",
                budgetNote: p.budgetNote ?? "",
                deliverables: p.deliverables,
            }}
        />
    );
}
