import type { HomeScreenProps } from "@/components/hourswise/home/home-screen";
import type { SettingsScreenData } from "@/components/hourswise/settings/settings-screen";
import { countryOptions } from "@/lib/countries";
import { WorkspaceConfig } from "@/server/domain/company";
import { checklistFor, greetingLine, startChips } from "@/server/domain/home";
import { INDUSTRIES, SIZE_BANDS } from "@/server/services/workspace-service";
import { type DevSamples, DevShell } from "./dev-shell";

/** Design review gallery (development only, blocked in production by the proxy). */
export default async function DevShellPage({ searchParams }: { searchParams: Promise<{ section?: string; collapsed?: string; tab?: string }> }) {
    const { section = "home", collapsed, tab } = await searchParams;
    const config = WorkspaceConfig.fromStored({ workingDays: ["mon", "tue", "wed", "thu", "fri"], checkInTime: "09:30", reportDay: "fri" });
    const settings: SettingsScreenData = {
        company: { name: "Invuric Technologies", website: "invuric.com", country: "IN", industry: INDUSTRIES[0], sizeBand: SIZE_BANDS[1], logoUrl: null },
        workTime: { workingDays: [...config.workTime.workingDays], workingHours: config.workTime.workingHours, timezone: "Asia/Kolkata" },
        holidays: [
            { id: "h1", day: "2027-01-26", name: "Republic Day" },
            { id: "h2", day: "2027-03-22", name: "Holi" },
            { id: "h3", day: "2027-08-15", name: "Independence Day" },
        ],
        checkIns: config.checkIns,
        governance: config.governance,
        projects: config.projects,
        members: [
            { userId: "u1", name: "Ankit Dev Dumra", role: "admin" },
            { userId: "u2", name: "Priya Shah", role: "member" },
            { userId: "u3", name: "Rahul Mehta", role: "member" },
        ],
        ai: {
            enabled: true,
            usedCredits: 12.5,
            limit: 100,
            topFeatures: [
                { feature: "project_extraction", credits: 9, runs: 3 },
                { feature: "plan_draft", credits: 3.5, runs: 2 },
            ],
        },
        plan: {
            planName: "Free",
            items: [
                { key: "active_projects", limit: 3, used: 1 },
                { key: "ai_credits_per_month", limit: 100, used: 12.5 },
                { key: "internal_seats", limit: 5, used: 3 },
                { key: "file_size_mb", limit: 25, used: 0 },
            ],
        },
        options: { countries: countryOptions(), industries: [...INDUSTRIES], sizeBands: [...SIZE_BANDS] },
    };
    const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
    const P = { flick: "11111111-1111-4111-8111-111111111111", lew: "22222222-2222-4222-8222-222222222222", ops: "33333333-3333-4333-8333-333333333333" };
    const samples: DevSamples = {
        home: {} as DevSamples["home"],
        people: {
            me: "u1",
            isAdmin: true,
            canInvite: true,
            members: [
                {
                    userId: "u1",
                    name: "Ankit Dev Dumra",
                    email: "ankit@invuric.com",
                    role: "admin",
                    status: "active",
                    lastActiveAt: day(0),
                    projects: [
                        { id: P.flick, name: "Flick Connect", role: "pm" },
                        { id: P.ops, name: "Ops refresh", role: "pm" },
                    ],
                },
                {
                    userId: "u2",
                    name: "Priya Shah",
                    email: "priya@invuric.com",
                    role: "member",
                    status: "active",
                    lastActiveAt: day(1),
                    projects: [
                        { id: P.lew, name: "Lew website", role: "pm" },
                        { id: P.flick, name: "Flick Connect", role: "member" },
                    ],
                },
                {
                    userId: "u3",
                    name: "Rahul Mehta",
                    email: "rahul@invuric.com",
                    role: "member",
                    status: "active",
                    lastActiveAt: day(3),
                    projects: [{ id: P.flick, name: "Flick Connect", role: "member" }],
                },
                { userId: "u4", name: "Meera Iyer", email: "meera@invuric.com", role: "leadership", status: "active", lastActiveAt: day(6), projects: [] },
                { userId: "u5", name: "Sam Roy", email: "sam@invuric.com", role: "member", status: "deactivated", lastActiveAt: day(40), projects: [] },
            ],
            invites: [
                {
                    id: "i1",
                    email: "neha@invuric.com",
                    name: null,
                    role: "member",
                    status: "sent",
                    expiresAt: new Date(Date.now() + 5 * 86400000).toISOString(),
                    invitedBy: "Ankit Dev Dumra",
                    mine: true,
                    projects: [{ id: P.lew, name: "Lew website", role: "member" }],
                },
                {
                    id: "i2",
                    email: "arjun@invuric.com",
                    name: null,
                    role: "member",
                    status: "expired",
                    expiresAt: day(2),
                    invitedBy: "Priya Shah",
                    mine: false,
                    projects: [],
                },
            ],
            requests: [
                {
                    id: "r1",
                    userId: "u9",
                    name: "Kiran Desai",
                    email: "kiran@invuric.com",
                    status: "pending",
                    createdAt: day(1),
                    decidedAt: null,
                    decidedBy: null,
                },
            ],
            projects: [
                { id: P.flick, name: "Flick Connect" },
                { id: P.lew, name: "Lew website" },
                { id: P.ops, name: "Ops refresh" },
            ],
            preview: true,
        },
        clients: [
            { id: "c1", name: "Flick Anticimex", logoUrl: null, website: "https://flick.io", archived: false, activeProjects: 1, projects: 2, people: 3 },
            { id: "c2", name: "Lew Foods", logoUrl: null, website: "https://lew.co", archived: false, activeProjects: 1, projects: 1, people: 0 },
            { id: "c3", name: "Old Partner", logoUrl: null, website: null, archived: true, activeProjects: 0, projects: 1, people: 1 },
        ],
        client: {
            client: {
                id: "c1",
                name: "Flick Anticimex",
                website: "https://flick.io",
                domain: "flick.io",
                logoUrl: null,
                internalNotes: "Decision maker is Paul. Prefers Tuesday calls.",
                holidays: [
                    { day: "2027-01-01", name: "New Year's Day" },
                    { day: "2027-06-24", name: "Midsummer" },
                ],
                archived: false,
                projects: [
                    { id: P.flick, name: "Flick Connect", status: "active" },
                    { id: "p9", name: "Flick pilot", status: "closed" },
                ],
            },
            people: [
                { membershipId: "m1", userId: "c-u1", name: "Paul Lindqvist", email: "paul@flick.io", role: "executive", approver: true, projects: [] },
                {
                    membershipId: "m2",
                    userId: "c-u2",
                    name: "Charito Reyes",
                    email: "charito@flick.io",
                    role: "project_member",
                    approver: false,
                    projects: [{ id: P.flick, name: "Flick Connect" }],
                },
            ],
            invites: [
                {
                    id: "ci1",
                    email: "jonas@flick.io",
                    name: "Jonas Berg",
                    role: "project_member",
                    approver: false,
                    status: "sent",
                    canManage: true,
                    projects: [{ id: P.flick, name: "Flick Connect" }],
                },
            ],
            canManagePeople: true,
            canEdit: true,
            myProjects: [{ id: P.flick, name: "Flick Connect" }],
            preview: true,
        },
        team: {
            me: "u1",
            project: { id: P.flick, name: "Flick Connect", kind: "client" },
            client: { id: "c1", name: "Flick Anticimex", domain: "flick.io", archived: false },
            canManage: true,
            isAdmin: true,
            members: [
                {
                    userId: "u1",
                    name: "Ankit Dev Dumra",
                    email: "ankit@invuric.com",
                    role: "pm",
                    clientRole: null,
                    approver: false,
                    membershipId: null,
                    active: true,
                    canEditPlan: false,
                },
                {
                    userId: "u3",
                    name: "Rahul Mehta",
                    email: "rahul@invuric.com",
                    role: "member",
                    clientRole: null,
                    approver: false,
                    membershipId: null,
                    active: true,
                    canEditPlan: false,
                },
                {
                    userId: "c-u2",
                    name: "Charito Reyes",
                    email: "charito@flick.io",
                    role: "client",
                    clientRole: "project_member",
                    approver: false,
                    membershipId: "m2",
                    active: true,
                    canEditPlan: false,
                },
            ],
            candidates: [
                { userId: "u2", name: "Priya Shah", email: "priya@invuric.com", kind: "internal", role: "member" },
                { userId: "u4", name: "Meera Iyer", email: "meera@invuric.com", kind: "internal", role: "leadership" },
                { userId: "c-u1", name: "Paul Lindqvist", email: "paul@flick.io", kind: "client", role: "executive", approver: true },
            ],
            suggestions: [{ name: "Jonas Berg", email: "jonas@flick.io", role: "IT lead" }],
            preview: true,
        },
    };
    const projects = [
        { id: P.flick, name: "Flick Connect" },
        { id: P.lew, name: "Lew website" },
        { id: P.ops, name: "Ops refresh" },
    ];
    const attention: HomeScreenProps["attention"] = [
        {
            key: `setup:${P.flick}`,
            type: "setup",
            title: "3 setup items left",
            detail: "Add client contacts, Set start and end dates, Create the project plan",
            projectId: P.flick,
            projectName: "Flick Connect",
            since: day(4),
            action: { label: "Complete", href: `/projects/${P.flick}` },
            level: 3,
        },
        {
            key: `setup:${P.ops}`,
            type: "setup",
            title: "Create the project plan",
            detail: "Draft phases, milestones and tasks, then approve it as the baseline.",
            projectId: P.ops,
            projectName: "Ops refresh",
            since: day(1),
            action: { label: "Complete", href: `/projects/${P.ops}` },
            level: 1,
        },
        {
            key: "join:r1",
            type: "join_request",
            title: "Kiran Desai asked to join",
            detail: "kiran@invuric.com",
            projectId: null,
            projectName: null,
            since: day(1),
            action: { label: "Review", href: "/people" },
            level: 1,
        },
        {
            key: "limit:active_projects",
            type: "plan_limit",
            title: "Close to your Free plan's projects limit",
            detail: "2 of 2 used.",
            projectId: null,
            projectName: null,
            since: day(0),
            action: { label: "View usage", href: "/settings?tab=plan" },
            level: 2,
        },
    ];
    const portfolio: HomeScreenProps["portfolio"] = [
        {
            id: P.flick,
            name: "Flick Connect",
            clientName: "Flick Anticimex",
            health: "no_data",
            pmNames: ["Ankit Dev Dumra"],
            nextMilestone: { title: "Design sign off", date: "2027-01-15" },
            redItems: 0,
            updatedAt: day(0),
            mine: true,
            status: "active",
        },
        {
            id: P.lew,
            name: "Lew website",
            clientName: "Lew Foods",
            health: "no_data",
            pmNames: ["Priya Shah"],
            nextMilestone: null,
            redItems: 0,
            updatedAt: day(2),
            mine: false,
            status: "planning",
        },
        {
            id: P.ops,
            name: "Ops refresh",
            clientName: null,
            health: "no_data",
            pmNames: ["Ankit Dev Dumra"],
            nextMilestone: null,
            redItems: 0,
            updatedAt: day(5),
            mine: true,
            status: "setup",
        },
    ];
    const start = (canCreate: boolean): HomeScreenProps["start"] => ({
        canCreate,
        projects,
        clients: [
            { id: "c1", name: "Flick Anticimex" },
            { id: "c2", name: "Lew Foods" },
        ],
        chips: startChips({ canCreate, canInvite: canCreate, projects: projects.map((p, i) => ({ ...p, isPm: i !== 1, hasBaseline: false })) }),
        summaries: {
            [P.flick]: {
                status: "active",
                dates: "2026-12-01 to 2027-03-31",
                nextMilestone: { title: "Design sign off", date: "2027-01-15" },
                setupLeft: 3,
                teamSize: 3,
                pmNames: ["Ankit Dev Dumra"],
            },
            [P.lew]: { status: "planning", dates: null, nextMilestone: null, setupLeft: 2, teamSize: 2, pmNames: ["Priya Shah"] },
            [P.ops]: { status: "setup", dates: null, nextMilestone: null, setupLeft: 4, teamSize: 1, pmNames: ["Ankit Dev Dumra"] },
        },
    });
    const facts = { hasProject: true, planApproved: false, teamInvited: true, clientInvited: false, checkInsOn: false, settingsReviewed: true };
    const base = { firstName: "Ankit", attentionShown: 7, aiAvailable: true, canCreate: true, preview: true };
    samples.home = {
        pm: {
            ...base,
            role: "pm",
            greeting: greetingLine(attention.slice(0, 2)),
            attention: attention.slice(0, 2),
            checklist: { items: checklistFor("pm", facts, P.flick)!, justCompleted: false },
            portfolio,
            start: start(true),
        },
        admin: {
            ...base,
            role: "admin",
            greeting: greetingLine(attention),
            attention,
            checklist: { items: checklistFor("admin", facts, P.flick)!, justCompleted: false },
            portfolio,
            start: start(true),
        },
        member: {
            ...base,
            firstName: "Rahul",
            role: "member",
            greeting: greetingLine([]),
            attention: [],
            checklist: null,
            portfolio: [],
            canCreate: false,
            start: start(false),
        },
        leadership: {
            ...base,
            firstName: "Meera",
            role: "leadership",
            greeting: greetingLine([]),
            attention: [],
            checklist: null,
            portfolio,
            canCreate: false,
            start: start(false),
        },
        empty: {
            ...base,
            role: "admin",
            greeting: greetingLine([]),
            attention: [],
            checklist: {
                items: checklistFor("admin", { ...facts, hasProject: false, teamInvited: false, settingsReviewed: false }, null)!,
                justCompleted: false,
            },
            portfolio: [],
            start: { ...start(true), projects: [], chips: startChips({ canCreate: true, canInvite: true, projects: [] }) },
        },
    };
    return <DevShell section={section} collapsed={collapsed === "1"} settings={settings} settingsTab={tab} samples={samples} />;
}
