"use client";

import { type Key, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog, Modal, ModalOverlay } from "@/components/application/modals/modal";
import { Tabs } from "@/components/application/tabs/tabs";
import { Button } from "@/components/base/buttons/button";
import { PlanUsage } from "@/components/hourswise/plan/plan-usage";
import { IntegrationsTab } from "@/components/hourswise/settings/integrations-tab";
import {
    CompanyTab,
    type CompanyValues,
    type HolidayItem,
    WorkingTimeTab,
    type WorkingTimeValues,
} from "@/components/hourswise/settings/settings-company-time";
import {
    AiTab,
    type CheckInValues,
    CheckInsTab,
    DangerTab,
    GovernanceTab,
    type GovernanceValues,
    type ProjectPolicyValues,
    ProjectsTab,
} from "@/components/hourswise/settings/settings-defaults";
import { DirtyContext } from "@/components/hourswise/settings/settings-kit";
import type { PlanUsageView } from "@/server/services/billing-service";

/** Everything the Settings page needs, prepared on the server (WorkspaceAdminService.overview). */
export type SettingsScreenData = {
    company: CompanyValues & { logoUrl: string | null };
    workTime: WorkingTimeValues;
    holidays: HolidayItem[];
    checkIns: CheckInValues;
    governance: GovernanceValues;
    projects: ProjectPolicyValues;
    members: { userId: string; name: string; role: string }[];
    ai: { enabled: boolean; usedCredits: number; limit: number | null; topFeatures: { feature: string; credits: number; runs: number }[] };
    plan: PlanUsageView | null;
    options: { countries: { code: string; name: string }[]; industries: string[]; sizeBands: string[] };
};

const TABS = [
    { id: "company", label: "Company" },
    { id: "working-time", label: "Working time" },
    { id: "check-ins", label: "Check-ins" },
    { id: "governance", label: "Governance" },
    { id: "ai", label: "AI" },
    { id: "projects", label: "Projects" },
    { id: "integrations", label: "Integrations" },
    { id: "plan", label: "Plan and usage" },
    { id: "danger", label: "Danger zone" },
] as const;

/** Settings (Spec A, M02): one tab per area, each saved on its own. Leaving a tab or the page with unsaved changes asks first. */
export const SettingsScreen = ({ data, initialTab }: { data: SettingsScreenData; initialTab?: string }) => {
    const [tab, setTab] = useState<string>(TABS.some((t) => t.id === initialTab) ? (initialTab as string) : "company");
    const [pendingTab, setPendingTab] = useState<string | null>(null);
    const dirtyTabs = useRef(new Set<string>());
    const [anyDirty, setAnyDirty] = useState(false);

    const setDirty = useCallback((id: string, dirty: boolean) => {
        if (dirty) dirtyTabs.current.add(id);
        else dirtyTabs.current.delete(id);
        setAnyDirty(dirtyTabs.current.size > 0);
    }, []);
    const registry = useMemo(() => ({ setDirty }), [setDirty]);

    useEffect(() => {
        if (!anyDirty) return;
        const warn = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [anyDirty]);

    const go = (next: string) => {
        dirtyTabs.current.delete(tab);
        setAnyDirty(dirtyTabs.current.size > 0);
        setTab(next);
        setPendingTab(null);
        window.history.replaceState(null, "", `?tab=${next}`);
    };

    const select = (key: Key) => {
        const next = String(key);
        if (next === tab) return;
        if (dirtyTabs.current.has(tab)) setPendingTab(next);
        else go(next);
    };

    return (
        <DirtyContext.Provider value={registry}>
            <Tabs selectedKey={tab} onSelectionChange={select} className="hw-rise gap-6">
                <div className="-mx-1 overflow-x-auto px-1">
                    <Tabs.List type="underline" size="sm" items={TABS.map((t) => ({ id: t.id, label: t.label }))} aria-label="Settings areas">
                        {(item) => <Tabs.Item {...item} />}
                    </Tabs.List>
                </div>
                <div className="max-w-3xl">
                    <Tabs.Panel id="company">
                        <CompanyTab
                            initial={{
                                name: data.company.name,
                                website: data.company.website,
                                country: data.company.country,
                                industry: data.company.industry,
                                sizeBand: data.company.sizeBand,
                            }}
                            logoUrl={data.company.logoUrl}
                            countries={data.options.countries}
                            industries={data.options.industries}
                            sizeBands={data.options.sizeBands}
                        />
                    </Tabs.Panel>
                    <Tabs.Panel id="working-time">
                        <WorkingTimeTab initial={data.workTime} holidays={data.holidays} />
                    </Tabs.Panel>
                    <Tabs.Panel id="check-ins">
                        <CheckInsTab initial={data.checkIns} />
                    </Tabs.Panel>
                    <Tabs.Panel id="governance">
                        <GovernanceTab initial={data.governance} />
                    </Tabs.Panel>
                    <Tabs.Panel id="ai">
                        <AiTab {...data.ai} />
                    </Tabs.Panel>
                    <Tabs.Panel id="projects">
                        <ProjectsTab initial={data.projects} members={data.members} />
                    </Tabs.Panel>
                    <Tabs.Panel id="integrations">
                        <IntegrationsTab />
                    </Tabs.Panel>
                    <Tabs.Panel id="plan">
                        <PlanUsage view={data.plan} />
                    </Tabs.Panel>
                    <Tabs.Panel id="danger">
                        <DangerTab workspaceName={data.company.name} />
                    </Tabs.Panel>
                </div>
            </Tabs>

            <ModalOverlay isOpen={pendingTab !== null} onOpenChange={(open) => !open && setPendingTab(null)} isDismissable>
                <Modal className="max-w-md">
                    <Dialog>
                        <div className="flex w-full flex-col gap-4 rounded-xl bg-primary p-6">
                            <h2 className="font-display text-lg font-semibold text-primary">You have unsaved changes</h2>
                            <p className="text-sm text-tertiary">If you leave this tab, the changes you made here are lost.</p>
                            <div className="flex justify-end gap-3">
                                <Button color="secondary" onClick={() => setPendingTab(null)}>
                                    Stay and save
                                </Button>
                                <Button color="primary-destructive" onClick={() => pendingTab && go(pendingTab)}>
                                    Leave without saving
                                </Button>
                            </div>
                        </div>
                    </Dialog>
                </Modal>
            </ModalOverlay>
        </DirtyContext.Provider>
    );
};
