"use client";

import { Archive } from "@untitledui/icons";
import { CheckInSettingsForm } from "@/components/hourswise/check-ins/check-in-settings-form";
import type { DetailsValues } from "@/components/hourswise/projects/details-fields";
import { BudgetAccessForm, ClientStatusForm, DangerZone, HealthSettingsForm, ProjectDetailsForm } from "@/components/hourswise/projects/project-details-form";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { EvidenceRuleForm } from "@/components/hourswise/quality/evidence-rule-form";
import type { HealthSettings } from "@/server/domain/health";
import type { BudgetVisibility } from "@/server/domain/project";
import type { EvidenceRule } from "@/server/domain/quality";
import type { CheckInSettingsView } from "@/server/services/check-in-service";

/** Project settings (M05.09, M05.10). An archived project shows only Restore and Delete: everything else is read only. */
export const ProjectSettingsScreen = (p: {
    projectId: string;
    projectName: string;
    kind: "client" | "internal";
    clientName: string | null;
    archivedAt: string | null;
    workingHours: { start: string; end: string };
    otherProjectNames: string[];
    clientPeople: { userId: string; name: string }[];
    health: HealthSettings;
    initial: DetailsValues;
    preview?: boolean;
    /** Budget visibility: the viewer sees and edits the budget only when allowed. */
    canSeeBudget: boolean;
    budgetVisibility: BudgetVisibility | null;
    workspaceBudgetRule: BudgetVisibility;
    /** Daily check-ins for this project (Spec C M08.02). */
    checkIns?: CheckInSettingsView | null;
    /** Spec D M14.02: the status is hidden from the client portal. */
    clientStatusHidden?: boolean;
    /** Spec D M16.02: evidence needed for Done. */
    evidenceRule?: EvidenceRule;
}) => (
    <>
        <ProjectHeader projectId={p.projectId} projectName={p.projectName} active="settings" assistant={!p.preview} />
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-10 pb-16 lg:px-8">
            <div className="hw-rise">
                <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Project settings</h1>
                <p className="text-md text-tertiary">Changes are kept in the project's change history.</p>
            </div>
            {p.archivedAt ? (
                <div className="flex hw-rise items-center gap-3 rounded-xl bg-secondary px-4 py-3 text-sm text-secondary ring-1 ring-secondary ring-inset">
                    <Archive className="size-5 text-fg-quaternary" /> This project is archived, so its details can't be changed. Restore it to edit.
                </div>
            ) : (
                <>
                    <section id="details" className="hw-rise rounded-xl border border-secondary p-5">
                        <h2 className="mb-4 font-display text-md font-semibold text-primary">Details</h2>
                        <ProjectDetailsForm
                            projectId={p.projectId}
                            kind={p.kind}
                            clientName={p.clientName}
                            initial={p.initial}
                            workingHours={p.workingHours}
                            otherProjectNames={p.otherProjectNames}
                            clientPeople={p.clientPeople}
                            preview={p.preview}
                            showBudget={p.canSeeBudget}
                        />
                    </section>
                    {p.canSeeBudget && (
                        <BudgetAccessForm projectId={p.projectId} value={p.budgetVisibility} workspaceDefault={p.workspaceBudgetRule} preview={p.preview} />
                    )}
                    {p.checkIns && <CheckInSettingsForm projectId={p.projectId} view={p.checkIns} preview={p.preview} />}
                    <HealthSettingsForm projectId={p.projectId} initial={p.health} preview={p.preview} />
                    <EvidenceRuleForm projectId={p.projectId} initial={p.evidenceRule ?? "deliverables"} preview={p.preview} />
                    {p.kind === "client" && <ClientStatusForm projectId={p.projectId} hidden={!!p.clientStatusHidden} preview={p.preview} />}
                    <section className="hw-rise rounded-xl border border-secondary p-5">
                        <h2 className="font-display text-md font-semibold text-primary">Changes to the agreed plan</h2>
                        <p className="text-sm text-tertiary">
                            How changes to an approved plan are handled on this project is set on the{" "}
                            <a href={`/projects/${p.projectId}/plan/baselines`} className="font-semibold text-brand-secondary hover:underline">
                                Baselines page
                            </a>
                            .
                        </p>
                    </section>
                </>
            )}
            <DangerZone projectId={p.projectId} projectName={p.projectName} archived={!!p.archivedAt} preview={p.preview} />
        </div>
    </>
);
