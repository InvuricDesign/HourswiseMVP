"use client";

import { Button } from "@/components/base/buttons/button";
import { AppShell, PageFrame } from "@/components/hourswise/app-shell";
import { AvailabilityScreen } from "@/components/hourswise/availability/availability-screen";
import { ChangeCaptureForm } from "@/components/hourswise/changes/change-capture-form";
import { ChangeLogScreen } from "@/components/hourswise/changes/change-log-screen";
import { ChangeScreen } from "@/components/hourswise/changes/change-screen";
import { AppCheckIn, LinkCheckIn } from "@/components/hourswise/check-ins/check-in-screen";
import { ProgressScreen } from "@/components/hourswise/check-ins/progress-screen";
import { ClientPage, type ClientPageProps } from "@/components/hourswise/clients/client-page";
import { type ClientRow, ClientsScreen } from "@/components/hourswise/clients/clients-screen";
import { ClosureScreen } from "@/components/hourswise/closure/closure-screen";
import { ActionsScreen } from "@/components/hourswise/coordination/actions-screen";
import { BoardScreen } from "@/components/hourswise/coordination/board-screen";
import { GapsScreen } from "@/components/hourswise/coordination/gaps-screen";
import { LogScreen } from "@/components/hourswise/coordination/log-screen";
import { DocumentPage } from "@/components/hourswise/documents/document-page";
import { DocumentsScreen } from "@/components/hourswise/documents/documents-screen";
import { ClientsEmpty, MyWorkEmpty, PeopleEmpty, ProjectsEmpty } from "@/components/hourswise/empty-screens";
import { CommunicationTabs } from "@/components/hourswise/governance/communication-tabs";
import { GovernanceTab } from "@/components/hourswise/governance/governance-tab";
import { MessagesTab } from "@/components/hourswise/governance/messages-tab";
import { StakeholdersTab } from "@/components/hourswise/governance/stakeholders-tab";
import { HomeScreen, type HomeScreenProps } from "@/components/hourswise/home/home-screen";
import { MyWorkList } from "@/components/hourswise/my-work";
import { LeaveWorkspace } from "@/components/hourswise/people/leave-workspace";
import { PeopleScreen, type PeopleScreenProps } from "@/components/hourswise/people/people-screen";
import { BaselinesScreen } from "@/components/hourswise/plan/baselines-screen";
import { DecisionDialog } from "@/components/hourswise/plan/plan-dialogs";
import { PlanScreen } from "@/components/hourswise/plan/plan-screen";
import { NewProjectStart, ProjectLimitScreen } from "@/components/hourswise/projects/new-project";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { ProjectOverview } from "@/components/hourswise/projects/project-overview";
import { ProjectSettingsScreen } from "@/components/hourswise/projects/project-settings-screen";
import { ProjectSetup } from "@/components/hourswise/projects/project-setup";
import { ProjectUnavailable } from "@/components/hourswise/projects/project-unavailable";
import { ProjectsTable } from "@/components/hourswise/projects/projects-table";
import { TeamScreen, type TeamScreenProps } from "@/components/hourswise/projects/team-screen";
import { QualityScreen } from "@/components/hourswise/quality/quality-screen";
import { InsightsAcross } from "@/components/hourswise/reports/insights-panel";
import { ReportEditor } from "@/components/hourswise/reports/report-editor";
import { ReportsScreen } from "@/components/hourswise/reports/reports-screen";
import { WorkspaceReports } from "@/components/hourswise/reports/workspace-reports";
import { RegisterScreen } from "@/components/hourswise/risks/register-screen";
import { SettingsScreen, type SettingsScreenData } from "@/components/hourswise/settings/settings-screen";
import { AIUnavailableNotice, DataFreshness, ErrorState, PageLoading } from "@/components/hourswise/states";
import { TeamTabs } from "@/components/hourswise/workload/team-tabs";
import { WorkloadScreen } from "@/components/hourswise/workload/workload-screen";
import { changeDetailSample, changeLogSample, scanSample } from "./change-samples";
import { checkInSample, checkInSettingsSample, feedSample, responsesSample } from "./check-in-samples";
import { closureSample } from "./closure-samples";
import { actionsSample, boardSample, gapsSample, logChoices, logSample } from "./coordination-samples";
import { registerSample } from "./execution-samples";
import { governanceSample, messagesSample, stakeholdersSample, windowSample } from "./governance-samples";
import { baselinesSample, myWorkGroupsSample, myWorkSample, planApproved, planDraft, planEmpty, planLarge, planMember, planNew } from "./plan-samples";
import { P, documentPageSample, documentsSample, overviewExtras, projectDrafts, projectRows, sampleSetupItems, setupSample } from "./project-samples";
import { qualitySample } from "./quality-samples";
import { insightsAcrossSample, insightsSample, reportViewSample, reportsListSample, workspaceReportsSample, workspaceTemplatesSample } from "./report-samples";
import { varianceSample, workloadSample } from "./workload-samples";

export type DevSamples = {
    home: Record<"pm" | "admin" | "member" | "leadership" | "empty", HomeScreenProps>;
    people: PeopleScreenProps;
    clients: ClientRow[];
    client: ClientPageProps;
    team: TeamScreenProps;
};

const SECTIONS = [
    "home",
    "new-project",
    "my-work",
    "projects",
    "clients",
    "client",
    "people",
    "people-empty",
    "team",
    "leave",
    "reports",
    "settings",
    "integrations",
    "states",
];

/** Keeps every link inside the gallery so you can click around without logging in. */
const hrefFor = (href: string) => {
    const section = href.split("?")[0].split("/")[1];
    return SECTIONS.includes(section) ? `/dev/shell?section=${section}` : "/dev/shell?section=home";
};

export function DevShell({
    section,
    collapsed,
    settings,
    settingsTab,
    samples,
}: {
    section: string;
    collapsed: boolean;
    settings: SettingsScreenData;
    settingsTab?: string;
    samples: DevSamples;
}) {
    const screens: Record<string, React.ReactNode> = {
        home: <HomeScreen {...samples.home.pm} hrefFor={hrefFor} />,
        "home-admin": <HomeScreen {...samples.home.admin} hrefFor={hrefFor} />,
        "home-member": <HomeScreen {...samples.home.member} hrefFor={hrefFor} />,
        "home-leadership": <HomeScreen {...samples.home.leadership} hrefFor={hrefFor} />,
        "home-empty": <HomeScreen {...samples.home.empty} hrefFor={hrefFor} />,
        projects: (
            <ProjectsTable
                tab="active"
                projects={projectRows}
                drafts={projectDrafts}
                canCreate
                usage="2 of 2 active projects on the Free plan"
                hrefFor={hrefFor}
                preview
            />
        ),
        "projects-drafts": <ProjectsTable tab="drafts" projects={projectRows} drafts={projectDrafts} canCreate usage={null} hrefFor={hrefFor} preview />,
        "projects-archived": (
            <ProjectsTable
                tab="archived"
                projects={projectRows}
                drafts={projectDrafts}
                canCreate
                usage={null}
                hrefFor={hrefFor}
                preview
                deleted={[
                    {
                        id: P.ops,
                        name: "Ops dashboard",
                        clientName: null,
                        deletedAt: new Date(Date.now() - 4 * 86400000).toISOString(),
                        deletedByName: "Asha Rao",
                    },
                ]}
            />
        ),
        "project-settings": (
            <ProjectSettingsScreen
                preview
                projectId={P.lew}
                projectName="Lew website"
                kind="client"
                clientName="Lew & Co"
                archivedAt={null}
                workingHours={{ start: "09:00", end: "18:00" }}
                otherProjectNames={[]}
                clientPeople={[]}
                health={{ endSlipDays: 10, progressGapPoints: 10, stalePercent: 25, redBlockerDays: 2, staleDays: 3, notStartedDays: 1 }}
                canSeeBudget
                budgetVisibility={null}
                workspaceBudgetRule="admins"
                checkIns={checkInSettingsSample}
                initial={{
                    name: "Lew website",
                    scopeSummary: "",
                    startDate: "2027-01-04",
                    endDate: "2027-03-26",
                    timezone: "Asia/Kolkata",
                    clientTimezone: "",
                    budgetAmount: "12000",
                    budgetCurrency: "USD",
                    budgetNote: "",
                    deliverables: ["Sitemap"],
                }}
            />
        ),
        "project-unavailable": <ProjectUnavailable />,
        "projects-member": (
            <ProjectsTable tab="active" projects={projectRows.slice(0, 1)} drafts={[]} canCreate={false} usage={null} hrefFor={hrefFor} preview />
        ),
        "projects-empty": <ProjectsEmpty hrefFor={hrefFor} />,
        "new-project": (
            <PageFrame title="New project" description="Start from your documents, or set it up by hand. Either way it takes a few short steps.">
                <NewProjectStart aiAvailable drafts={projectDrafts.slice(0, 1)} preview />
            </PageFrame>
        ),
        "new-project-limit": (
            <PageFrame title="New project">
                <ProjectLimitScreen
                    message="You're using 2 of 2 active projects on the Free plan. Archive or close a project to make room, or request an upgrade."
                    isAdmin
                    admins={[]}
                    preview
                />
            </PageFrame>
        ),
        ...Object.fromEntries(
            (["client", "details", "documents", "people", "review"] as const).map((step) => [
                `setup-${step}`,
                <PageFrame
                    key={step}
                    title="New project"
                    description="A few short steps. Skip what you don't know yet; it becomes a setup item on the project."
                >
                    <ProjectSetup {...setupSample(step)} />
                </PageFrame>,
            ]),
        ),
        ...Object.fromEntries(
            (["files", "summary", "requirements", "gaps"] as const).map((t) => [
                t === "files" ? "documents" : `documents-${t}`,
                <>
                    <ProjectHeader key={t} projectId={P.flick} projectName="Flick Connect" active="documents" assistant={false} />
                    <DocumentsScreen data={documentsSample()} initialTab={t} hideHeader />
                </>,
            ]),
        ),
        "documents-empty": (
            <DocumentsScreen
                data={{
                    ...documentsSample(),
                    documents: [],
                    gaps: [],
                    requirements: [],
                    readChoices: [],
                    deleted: [],
                    summary: { ...documentsSample().summary, hasReading: false, readDocuments: [], outdated: [] },
                }}
                initialTab="files"
            />
        ),
        document: (
            <>
                <ProjectHeader projectId={P.flick} projectName="Flick Connect" active="documents" assistant={false} />
                <DocumentPage {...documentPageSample()} />
            </>
        ),
        project: overviewSample("new"),
        "project-running": overviewSample("running"),
        "project-archived": overviewSample("archived"),
        "my-work": (
            <MyWorkList
                groups={myWorkGroupsSample()}
                today="2026-12-08"
                preview
                stale={{ [myWorkSample[2].id]: "No update for 4 working days" }}
                checkIn={{ dayLabel: "Tuesday", missed: false }}
            />
        ),
        "check-in": (
            <PageFrame title="Check-in" hideHeading>
                <AppCheckIn view={checkInSample()} preview />
            </PageFrame>
        ),
        "check-in-submitted": (
            <PageFrame title="Check-in" hideHeading>
                <AppCheckIn view={checkInSample({ status: "submitted", submittedAt: new Date().toISOString() })} preview />
            </PageFrame>
        ),
        "check-in-empty": (
            <PageFrame title="Check-in" hideHeading>
                <AppCheckIn view={null} preview />
            </PageFrame>
        ),
        "check-in-link": <LinkCheckIn token="sample" view={checkInSample({ viaLink: true })} preview />,
        "check-in-closed": <LinkCheckIn token="sample" view={null} preview />,
        progress: (
            <ProgressScreen
                projectId={P.flick}
                projectName="Flick Connect"
                isPm
                data={{ tab: "feed", feed: feedSample(), filter: { personId: null, type: null } }}
                preview
            />
        ),
        "progress-empty": (
            <ProgressScreen
                projectId={P.flick}
                projectName="Flick Connect"
                isPm
                data={{ tab: "feed", feed: feedSample(true), filter: { personId: null, type: null } }}
                preview
            />
        ),
        "progress-check-ins": (
            <ProgressScreen projectId={P.flick} projectName="Flick Connect" isPm data={{ tab: "check-ins", responses: responsesSample() }} preview />
        ),
        "team-workload": (
            <>
                <ProjectHeader projectId={P.flick} projectName="Flick Connect" active="team" assistant={false} />
                <TeamTabs projectId={P.flick} active="workload" preview />
                <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-16 lg:px-8">
                    <WorkloadScreen view={workloadSample(4)} weekCount={4} projectId={P.flick} baseHref="#" preview />
                </div>
            </>
        ),
        "team-forecast": (
            <>
                <ProjectHeader projectId={P.flick} projectName="Flick Connect" active="team" assistant={false} />
                <TeamTabs projectId={P.flick} active="workload" preview />
                <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-16 lg:px-8">
                    <WorkloadScreen view={workloadSample(8)} weekCount={8} projectId={P.flick} baseHref="#" preview />
                </div>
            </>
        ),
        ...Object.fromEntries(
            (
                [
                    ["team-priorities", "priorities", <BoardScreen key="b" projectId={P.flick} view={boardSample()} preview />],
                    [
                        "team-actions",
                        "actions",
                        <ActionsScreen key="a" projectId={P.flick} view={actionsSample()} phases={[{ id: "ph", title: "Build" }]} preview />,
                    ],
                    ["team-actions-empty", "actions", <ActionsScreen key="ae" projectId={P.flick} view={actionsSample(true)} phases={[]} preview />],
                    [
                        "team-actions-escalate",
                        "actions",
                        <ActionsScreen key="ax" projectId={P.flick} view={actionsSample()} phases={[]} focus="a2" escalate preview />,
                    ],
                    [
                        "team-gaps",
                        "gaps",
                        <GapsScreen
                            key="g"
                            projectId={P.flick}
                            gaps={gapsSample()}
                            canManage
                            assignees={workloadSample(4).assignees}
                            titles={{ t2: { title: "Payment integration", ownerId: "u2" } }}
                            preview
                        />,
                    ],
                    [
                        "team-gaps-empty",
                        "gaps",
                        <GapsScreen key="ge" projectId={P.flick} gaps={gapsSample(true)} canManage assignees={[]} titles={{}} preview />,
                    ],
                ] as const
            ).map(([section, tab, body]) => [
                section,
                <>
                    <ProjectHeader projectId={P.flick} projectName="Flick Connect" active="team" assistant={false} />
                    <TeamTabs projectId={P.flick} active={tab} preview />
                    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-6 pb-16 lg:px-8">{body}</div>
                </>,
            ]),
        ),
        ...Object.fromEntries(
            (
                [
                    ["communication", false],
                    ["communication-empty", true],
                ] as const
            ).map(([section, empty]) => [
                section,
                <>
                    <ProjectHeader projectId={P.flick} projectName="Flick Connect" active="communication" assistant={false} />
                    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-8 pb-16 lg:px-8">
                        <LogScreen
                            projectId={P.flick}
                            view={logSample(empty)}
                            choices={logChoices}
                            filter={{ q: "", kind: "", person: "", from: "", to: "" }}
                            me="u1"
                            preview
                        />
                    </div>
                </>,
            ]),
        ),
        // Spec D Part 2: Communication tabs (M13.01, M13.04 to M13.07).
        ...Object.fromEntries(
            (
                [
                    [
                        "comm-messages",
                        "messages",
                        <MessagesTab
                            key="m"
                            projectId={P.flick}
                            messages={messagesSample()}
                            people={stakeholdersSample()}
                            canManage
                            aiAvailable
                            viewerZone="Asia/Kolkata"
                            preview
                        />,
                    ],
                    [
                        "comm-messages-empty",
                        "messages",
                        <MessagesTab
                            key="me"
                            projectId={P.flick}
                            messages={messagesSample(true)}
                            people={stakeholdersSample()}
                            canManage
                            aiAvailable={false}
                            viewerZone="Asia/Kolkata"
                            preview
                        />,
                    ],
                    [
                        "comm-stakeholders",
                        "stakeholders",
                        <StakeholdersTab key="s" projectId={P.flick} view={stakeholdersSample()} window={windowSample()} preview />,
                    ],
                    [
                        "comm-stakeholders-empty",
                        "stakeholders",
                        <StakeholdersTab key="se" projectId={P.flick} view={stakeholdersSample(true)} window={windowSample()} preview />,
                    ],
                    ["comm-governance", "governance", <GovernanceTab key="g" projectId={P.flick} view={governanceSample()} preview />],
                    ["comm-governance-member", "governance", <GovernanceTab key="gm" projectId={P.flick} view={governanceSample(false)} preview />],
                ] as const
            ).map(([section, tab, body]) => [
                section,
                <>
                    <ProjectHeader projectId={P.flick} projectName="Flick Connect" active="communication" assistant={false} />
                    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-8 pb-16 lg:px-8">
                        <h1 className="hw-rise font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Communication</h1>
                        <CommunicationTabs projectId={P.flick} active={tab} preview />
                        {body}
                    </div>
                </>,
            ]),
        ),
        "people-workload": (
            <PageFrame title="Workload" description="Everyone's booked hours per week across all projects.">
                <WorkloadScreen view={{ ...workloadSample(4), canReassign: false }} weekCount={4} baseHref="#" preview />
            </PageFrame>
        ),
        "people-workload-empty": (
            <PageFrame title="Workload">
                <WorkloadScreen view={workloadSample(4, true)} weekCount={4} baseHref="#" preview />
            </PageFrame>
        ),
        variance: <ProgressScreen projectId={P.flick} projectName="Flick Connect" isPm data={{ tab: "variance", variance: varianceSample() }} preview />,
        "variance-empty": (
            <ProgressScreen projectId={P.flick} projectName="Flick Connect" isPm data={{ tab: "variance", variance: varianceSample(true) }} preview />
        ),
        "progress-check-ins-empty": (
            <ProgressScreen projectId={P.flick} projectName="Flick Connect" isPm data={{ tab: "check-ins", responses: responsesSample(true) }} preview />
        ),
        risks: <RegisterScreen projectId={P.flick} projectName="Flick Connect" data={registerSample()} preview />,
        closure: <ClosureScreen projectId={P.flick} view={closureSample(P.flick, "open")} preview />,
        "closure-empty": <ClosureScreen projectId={P.flick} view={closureSample(P.flick, "none")} preview />,
        "closure-ready": <ClosureScreen projectId={P.flick} view={closureSample(P.flick, "ready")} preview />,
        "closure-closed": <ClosureScreen projectId={P.flick} view={closureSample(P.flick, "closed")} preview />,
        quality: <QualityScreen projectId={P.flick} projectName="Flick Connect" archived={false} view={qualitySample()} tab="defects" preview />,
        "quality-tests": <QualityScreen projectId={P.flick} projectName="Flick Connect" archived={false} view={qualitySample()} tab="tests" preview />,
        "quality-demos": <QualityScreen projectId={P.flick} projectName="Flick Connect" archived={false} view={qualitySample()} tab="demos" preview />,
        "quality-empty": <QualityScreen projectId={P.flick} projectName="Flick Connect" archived={false} view={qualitySample(true)} tab="defects" preview />,
        "quality-tests-empty": (
            <QualityScreen projectId={P.flick} projectName="Flick Connect" archived={false} view={qualitySample(true)} tab="tests" preview />
        ),
        "risks-scan": (
            <RegisterScreen projectId={P.flick} projectName="Flick Connect" data={registerSample()} preview scan={{ aiAvailable: true, latest: scanSample }} />
        ),
        ...Object.fromEntries(
            (
                [
                    ["changes", <ChangeLogScreen key="l" projectId={P.flick} view={changeLogSample()} filter={{ status: "", type: "" }} preview />, "Changes"],
                    [
                        "changes-empty",
                        <ChangeLogScreen key="le" projectId={P.flick} view={changeLogSample(true)} filter={{ status: "", type: "" }} preview />,
                        "Changes",
                    ],
                    [
                        "change-new",
                        <ChangeCaptureForm key="n" projectId={P.flick} people={changeDetailSample().team} today="2026-12-08" me="u1" prefill={null} preview />,
                        "New change request",
                    ],
                    ["change", <ChangeScreen key="c" view={changeDetailSample("assessed")} today="2026-12-08" preview />, null],
                    ["change-proceeding", <ChangeScreen key="cp" view={changeDetailSample("proceeding")} today="2026-12-08" preview />, null],
                    ["change-sent", <ChangeScreen key="cs" view={changeDetailSample("sent")} today="2026-12-08" preview />, null],
                    ["change-approved", <ChangeScreen key="ca" view={changeDetailSample("approved")} today="2026-12-08" preview />, null],
                    ["change-applied", <ChangeScreen key="cd" view={changeDetailSample("applied")} today="2026-12-08" preview />, null],
                ] as const
            ).map(([section, body, heading]) => [
                section,
                <>
                    <ProjectHeader projectId={P.flick} projectName="Flick Connect" active="changes" assistant={false} />
                    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-8 pb-16 lg:px-8">
                        {heading && <h1 className="hw-rise font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">{heading}</h1>}
                        {body}
                    </div>
                </>,
            ]),
        ),
        "risks-item": <RegisterScreen projectId={P.flick} projectName="Flick Connect" data={registerSample()} initialItem="r1" preview />,
        "risks-item-team": (
            <RegisterScreen
                projectId={P.flick}
                projectName="Flick Connect"
                data={{
                    ...registerSample(),
                    items: registerSample().items.map((i) => (i.id === "r1" ? { ...i, waitingOn: "teammate" as const, waitingOnText: null } : i)),
                }}
                initialItem="r1"
                preview
            />
        ),
        "risks-empty": <RegisterScreen projectId={P.flick} projectName="Flick Connect" data={registerSample(true)} preview />,
        availability: (
            <AvailabilityScreen
                preview
                person={{ userId: "u3", name: "Priya Nair", isMe: false }}
                people={[
                    { userId: "u1", name: "Asha Rao" },
                    { userId: "u3", name: "Priya Nair" },
                ]}
                availability={{ userId: "u3", workingDays: null, hoursPerDay: 8, timezone: null, roleTitle: "Designer" }}
                leave={[
                    {
                        id: "l1",
                        userId: "u3",
                        fromDate: "2027-01-12",
                        toDate: "2027-01-14",
                        halfDay: false,
                        kind: "leave",
                        note: "Family wedding",
                        createdBy: "u3",
                    },
                ]}
                workspace={{ workingDays: ["mon", "tue", "wed", "thu", "fri"], hours: { start: "09:00", end: "18:00" }, timezone: "Asia/Kolkata" }}
                canEditPattern
                today="2026-12-08"
            />
        ),
        "my-work-empty": <MyWorkEmpty hrefFor={hrefFor} />,
        plan: <PlanScreen data={planApproved()} preview />,
        "plan-300": <PlanScreen data={planLarge()} preview />,
        "plan-list": <PlanScreen data={planApproved()} preview initialView="list" />,
        "plan-new": <PlanScreen data={planNew()} preview />,
        "plan-draft": <PlanScreen data={planDraft()} preview />,
        "plan-empty": <PlanScreen data={planEmpty()} preview />,
        "plan-member": <PlanScreen data={planMember()} preview />,
        baselines: <BaselinesScreen {...baselinesSample()} />,
        "plan-apply-now": (
            <>
                <PlanScreen data={planApproved()} preview />
                <DecisionDialog
                    pending={{
                        changes: ["Milestone Go live: +5 working days", "Plan end: +5 working days"],
                        policy: "pm_decides",
                        retry: async () => "This is a preview. Nothing is saved.",
                    }}
                    clientPeople={[{ userId: "dddddddd-0000-4000-8000-000000000001", name: "Paul Andersson" }]}
                    projectKind="client"
                    onClose={() => undefined}
                />
            </>
        ),
        clients: <ClientsScreen clients={samples.clients} canAdd />,
        "clients-empty": <ClientsEmpty hrefFor={hrefFor} />,
        client: <ClientPage {...samples.client} />,
        people: <PeopleScreen {...samples.people} />,
        "people-empty": <PeopleEmpty hrefFor={hrefFor} />,
        team: (
            <>
                <ProjectHeader projectId={samples.team.project.id} projectName={samples.team.project.name} active="team" assistant={false} />
                <TeamScreen {...samples.team} />
            </>
        ),
        leave: (
            <PageFrame
                title="Leave Invuric Technologies"
                description="You'll lose access to this workspace. Your other workspaces are not affected, and everything you did keeps your name."
            >
                <LeaveWorkspace
                    workspaceName="Invuric Technologies"
                    lastAdmin={false}
                    footprint={[
                        { projectId: "p1", projectName: "Lew website", role: "pm", onlyPm: true },
                        { projectId: "p2", projectName: "Flick Connect", role: "member", onlyPm: false },
                    ]}
                    candidates={{ p1: [{ userId: "u3", name: "Rahul Mehta" }] }}
                />
            </PageFrame>
        ),
        reports: (
            <PageFrame title="Reports" hideHeading>
                <WorkspaceReports reports={workspaceReportsSample()} templates={workspaceTemplatesSample()} isAdmin tab="reports" preview />
            </PageFrame>
        ),
        "reports-empty": (
            <PageFrame title="Reports" hideHeading>
                <WorkspaceReports reports={[]} templates={workspaceTemplatesSample()} isAdmin tab="reports" preview />
            </PageFrame>
        ),
        "reports-templates": (
            <PageFrame title="Reports" hideHeading>
                <WorkspaceReports reports={[]} templates={workspaceTemplatesSample()} isAdmin tab="templates" preview />
            </PageFrame>
        ),
        "project-reports": (
            <ReportsScreen projectId={P.flick} projectName="Flick Connect" archived={false} data={reportsListSample()} insights={insightsSample()} preview />
        ),
        "project-insights": (
            <ReportsScreen
                projectId={P.flick}
                projectName="Flick Connect"
                archived={false}
                data={reportsListSample()}
                tab="insights"
                insights={insightsSample()}
                preview
            />
        ),
        "project-insights-early": (
            <ReportsScreen
                projectId={P.flick}
                projectName="Flick Connect"
                archived={false}
                data={reportsListSample()}
                tab="insights"
                insights={insightsSample(true)}
                preview
            />
        ),
        "reports-insights": (
            <PageFrame title="Reports" hideHeading>
                <WorkspaceReports
                    reports={[]}
                    templates={workspaceTemplatesSample()}
                    isAdmin
                    tab="insights"
                    preview
                    insights={<InsightsAcross rows={insightsAcrossSample()} preview />}
                />
            </PageFrame>
        ),
        "project-reports-empty": <ReportsScreen projectId={P.flick} projectName="Flick Connect" archived={false} data={reportsListSample(true)} preview />,
        report: <ReportEditor projectId={P.flick} view={reportViewSample()} preview />,
        "report-shared": <ReportEditor projectId={P.flick} view={reportViewSample(true)} preview />,
        integrations: (
            <PageFrame title="Settings" description="Workspace settings for Invuric Technologies. New projects start with these defaults.">
                <SettingsScreen data={settings} initialTab="integrations" />
            </PageFrame>
        ),
        settings: (
            <PageFrame title="Settings" description="Workspace settings for Invuric Technologies. New projects start with these defaults.">
                <SettingsScreen data={settings} initialTab={settingsTab} />
            </PageFrame>
        ),
        "settings-near": (
            <PageFrame title="Settings" description="Workspace settings for Invuric Technologies. New projects start with these defaults.">
                <SettingsScreen data={settings} initialTab="plan" />
            </PageFrame>
        ),
        states: (
            <PageFrame title="State patterns" description="Shared loading, error, AI unavailable and data freshness patterns.">
                <div className="flex flex-col gap-8">
                    <section className="rounded-xl border border-secondary p-5">
                        <PageLoading label="Loading project" />
                    </section>
                    <section className="rounded-xl border border-secondary">
                        <ErrorState message="We couldn't reach the server. Check your connection and try again." onRetry={() => {}} />
                    </section>
                    <AIUnavailableNotice
                        message="AI is unavailable right now. Everything else on this page is up to date."
                        onRetry={() => {}}
                        manualAction={
                            <Button size="sm" color="secondary">
                                Write it manually
                            </Button>
                        }
                    />
                    <div className="flex flex-col gap-2">
                        <DataFreshness source="Jira" lastUpdated={new Date(Date.now() - 1000 * 60 * 12)} isStale={false} />
                        <DataFreshness source="Jira" lastUpdated={new Date(Date.now() - 1000 * 60 * 60 * 30)} isStale />
                        <DataFreshness source="Daily check-ins" lastUpdated={null} isStale />
                    </div>
                </div>
            </PageFrame>
        ),
    };

    return (
        <AppShell
            user={{ fullName: "Ankit Dev Dumra", email: "ankit@invuric.co" }}
            company={{ name: "Invuric Technologies", role: "admin" }}
            activeUrl={`/${section}`}
            initialCollapsed={collapsed}
            hrefFor={hrefFor}
            onSignOut={async () => {}}
            notifications={[
                {
                    id: "n1",
                    title: "Charito approved the design sign off",
                    body: "Flick Connect: Design sign off",
                    link: "/projects",
                    readAt: null,
                    createdAt: new Date(Date.now() - 1000 * 60 * 8).toISOString(),
                },
                {
                    id: "n2",
                    title: "You own QA round 1",
                    body: "Assigned by Ankit in Flick Connect",
                    link: "/projects",
                    readAt: new Date().toISOString(),
                    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(),
                },
            ]}
            unreadNotifications={1}
            memberships={[
                { id: "a", name: "Invuric Technologies", kind: "internal", detail: "Workspace Admin", unread: 1, current: true },
                { id: "b", name: "Sins of Design", kind: "internal", detail: "Team Member", unread: 3, current: false },
                { id: "c", name: "Flick Anticimex", kind: "client", detail: "Client portal, Flick Connect", unread: 0, current: false },
            ]}
            onSwitchWorkspace={async () => {}}
            onMarkNotificationsRead={async () => {}}
        >
            {screens[section] ?? screens.home}
        </AppShell>
    );
}

function overviewSample(variant: "new" | "running" | "archived") {
    return (
        <ProjectOverview
            project={{
                id: P.lew,
                name: "Lew website",
                kind: "client",
                status: "active",
                description: null,
                clientName: "Lew & Co",
                startDate: null,
                endDate: null,
                timezone: "Asia/Kolkata",
                clientTimezone: null,
                scopeSummary: "## In scope\n- New marketing site\n- Blog migration",
                deliverables: ["Sitemap", "Designs", "Launch"],
                budgetAmount: 12000,
                budgetCurrency: "USD",
                budgetNote: null,
                source: "manual",
            }}
            setupItems={sampleSetupItems()}
            contacts={[]}
            documents={[]}
            banner={variant === "new" ? "created" : null}
            warning={null}
            plan={
                variant === "new"
                    ? { itemCount: 0, phases: [], start: null, end: null, criticalCount: 0, baseline: null, outstanding: [] }
                    : {
                          itemCount: 24,
                          phases: [
                              { id: "a", title: "Discovery", startDate: "2027-01-04", endDate: "2027-01-22" },
                              { id: "b", title: "Design", startDate: "2027-01-18", endDate: "2027-02-12" },
                              { id: "c", title: "Build", startDate: "2027-02-08", endDate: "2027-03-26" },
                          ],
                          start: "2027-01-04",
                          end: "2027-03-26",
                          criticalCount: 9,
                          baseline: { version: 2, approvedAt: "2027-01-02" },
                          outstanding: [],
                      }
            }
            extras={overviewExtras(variant)}
            preview
        />
    );
}
