import { type PatternFacts, patterns } from "@/server/domain/patterns";
import { WorkCalendar } from "@/server/domain/plan";
import { type ReportFacts, type ReportTemplate, buildSections, normaliseSections, openProblems, shareBlock, verifyProblems } from "@/server/domain/reports";
import type { PortalReport, ReportRecord } from "@/server/ports";
import type { ProjectInsights } from "@/server/services/pattern-service";
import type { ReportView } from "@/server/services/report-service";

/** Sample data for Reports (Spec D M15) in the design gallery. Nothing is sent. */
// A fixed base (midnight UTC today) so the server and the browser render the same sample times.
const BASE = Math.floor(Date.now() / 86400000) * 86400000;
const ago = (days: number) => new Date(BASE - days * 86400000).toISOString();
const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => ago(n).slice(0, 10);
const period = { start: daysAgo(6), end: today };

const facts: ReportFacts = {
    asOf: ago(0),
    today,
    health: {
        level: "at_risk",
        reasons: ["Design sign off is 3 working days late", "2 tasks have no update for 5 days"],
        planned: 62,
        actual: 48,
        forecastEnd: daysAgo(-60),
    },
    items: [
        { id: "m1", type: "milestone", title: "Design sign off", startDate: daysAgo(2), endDate: daysAgo(2), status: "done", clientVisible: true },
        { id: "m2", type: "milestone", title: "Beta release", startDate: daysAgo(-24), endDate: daysAgo(-24), status: "not_started", clientVisible: true },
        { id: "d1", type: "deliverable", title: "Marketing website", startDate: daysAgo(20), endDate: daysAgo(1), status: "done", clientVisible: true },
        { id: "d2", type: "deliverable", title: "Mobile app beta", startDate: daysAgo(5), endDate: daysAgo(-20), status: "in_progress", clientVisible: true },
        { id: "t1", type: "task", title: "Set up the payment sandbox", startDate: daysAgo(4), endDate: daysAgo(2), status: "done", clientVisible: false },
    ],
    doneInPeriod: ["m1", "d1", "t1"],
    risks: [
        {
            id: "r1",
            type: "risk",
            title: "App store review may take longer over the holidays",
            rating: "high",
            clientVisible: false,
            waitingOnClient: false,
            openedAt: ago(4),
        },
        {
            id: "r2",
            type: "blocker",
            title: "Waiting for the final brand colours",
            rating: "medium",
            clientVisible: true,
            waitingOnClient: true,
            openedAt: ago(3),
        },
    ],
    changes: [
        {
            number: 4,
            title: "Apple Pay at checkout",
            clientSummary: "Adds Apple Pay to checkout. Launch moves by one week.",
            status: "sent",
            sharedWithClient: true,
            at: ago(2),
        },
    ],
    clientActions: [{ title: "Send the final brand colours", owner: "Charito Reyes", dueDate: daysAgo(1), status: "open" }],
    decisions: [{ title: "Use Stripe for payments", occurredOn: daysAgo(3), clientVisible: true }],
    quality: [{ itemId: "d1", title: "Marketing website", line: "18 of 20 passed, 2 defects open", blocking: 1 }],
    missedCheckIns: 2,
    staleItems: 2,
};

const templates: ReportTemplate[] = [
    {
        id: "t-wc",
        projectId: null,
        key: "weekly_client",
        name: "Weekly client status",
        audience: "client",
        sections: normaliseSections(
            ["status", "progress", "milestones", "work", "risks", "changes", "client_actions", "decisions", "quality"].map((key) => ({ key })),
        ),
        intro: null,
        showLogo: true,
        sourceId: null,
    },
    {
        id: "t-wi",
        projectId: null,
        key: "weekly_internal",
        name: "Weekly internal status",
        audience: "internal",
        sections: normaliseSections(
            ["status", "progress", "milestones", "work", "risks", "changes", "client_actions", "decisions", "quality"].map((key) => ({ key })),
        ),
        intro: null,
        showLogo: true,
        sourceId: null,
    },
    {
        id: "t-ms",
        projectId: null,
        key: "monthly_steering",
        name: "Monthly steering",
        audience: "internal",
        sections: normaliseSections(["status", "progress", "milestones", "risks", "changes", "decisions", "quality"].map((key) => ({ key }))),
        intro: "For the steering group: where we stand and what needs a decision.",
        showLogo: true,
        sourceId: null,
    },
    {
        id: "t-mr",
        projectId: null,
        key: "milestone",
        name: "Milestone report",
        audience: "client",
        sections: normaliseSections(["status", "milestones", "work", "quality", "changes", "client_actions"].map((key) => ({ key }))),
        intro: null,
        showLogo: true,
        sourceId: null,
    },
];

const client = buildSections(templates[0].sections, facts, "client", period);
const base = (over: Partial<ReportRecord>): ReportRecord => ({
    id: "rep1",
    projectId: "p-flick",
    templateId: "t-wc",
    templateKey: "weekly_client",
    title: "Weekly client status",
    audience: "client",
    periodStart: period.start,
    periodEnd: period.end,
    status: "draft",
    version: 1,
    parentId: null,
    intro: null,
    showLogo: true,
    summary: "A good week: the website is done and design is signed off. We need the final brand colours to keep the app on track.",
    summaryAi: true,
    sections: client.map((s) =>
        s.key === "status" ? { ...s, narrative: "We are slightly behind because the brand colours haven't arrived yet.", narrativeAi: true } : s,
    ),
    accepted: [],
    generatedAt: ago(0),
    verifiedAt: null,
    verifiedBy: null,
    sharedAt: null,
    sharedBy: null,
    recipients: [],
    createdBy: "u-priya",
    createdAt: ago(0),
    ...over,
});

export const reportsListSample = (empty = false) => ({
    reports: empty
        ? []
        : [
              base({}),
              base({
                  id: "rep0",
                  periodStart: daysAgo(13),
                  periodEnd: daysAgo(7),
                  status: "shared",
                  summaryAi: false,
                  verifiedAt: ago(7),
                  sharedAt: ago(7),
                  recipients: [
                      { userId: "c1", name: "Charito Reyes", email: null, kind: "client" },
                      { userId: "c2", name: "Paul Grant", email: null, kind: "client" },
                  ],
              }),
              base({
                  id: "rep-int",
                  title: "Weekly internal status",
                  audience: "internal",
                  templateKey: "weekly_internal",
                  status: "shared",
                  sharedAt: ago(7),
                  summaryAi: false,
                  recipients: [{ userId: "u1", name: "Arjun Mehta", email: null, kind: "member" }],
              }),
          ],
    templates,
    canManage: true,
    periods: Object.fromEntries(templates.map((t) => [t.id, period])),
});

export const reportViewSample = (shared = false): ReportView => {
    const report = shared
        ? base({
              status: "shared",
              summaryAi: false,
              sections: client,
              verifiedAt: ago(1),
              sharedAt: ago(0),
              recipients: [
                  { userId: "c1", name: "Charito Reyes", email: null, kind: "client" },
                  { userId: null, name: "Board member", email: "b@example.com", kind: "external" },
              ],
          })
        : base({});
    const problems = shared ? [] : verifyProblems(report, buildSections(templates[0].sections, { ...facts, clientActions: [] }, "client", period), facts);
    const open = openProblems(problems, report.accepted);
    return {
        report,
        projectName: "Flick Connect",
        canManage: true,
        problems,
        open,
        shareBlock: shared ? null : shareBlock(report.audience, report.verifiedAt, open),
        aiAvailable: true,
        people: {
            members: [{ userId: "u1", name: "Arjun Mehta", email: "arjun@example.com" }],
            clients: [
                { userId: "c1", name: "Charito Reyes", email: "charito@example.com" },
                { userId: "c2", name: "Paul Grant", email: "paul@example.com" },
            ],
            externals: [{ id: "e1", name: "Board member", email: "board@example.com" }],
        },
        versions: shared ? [] : [],
    };
};

export const workspaceReportsSample = () => reportsListSample().reports.map((r) => ({ ...r, projectName: "Flick Connect" }));
export const workspaceTemplatesSample = () => templates;

export const portalReportsSample = (): PortalReport[] => [
    {
        id: "rep0",
        title: "Weekly client status",
        periodStart: period.start,
        periodEnd: period.end,
        version: 1,
        sharedAt: ago(0),
        intro: null,
        summary: "A good week: the website is done and design is signed off.",
        sections: client,
    },
];

/* ------------------------------ Insights (M15.05) ------------------------------ */

const insightFacts = (): PatternFacts => {
    const items: PatternFacts["items"] = [
        { id: "ph-d", parentId: null, type: "phase", title: "Design", status: "done" },
        { id: "ph-b", parentId: null, type: "phase", title: "Build", status: "in_progress" },
    ];
    const baseline: PatternFacts["baseline"] = {};
    const doneOn: Record<string, string> = {};
    const startedOn: Record<string, string> = {};
    const names = [
        "Home page layout",
        "Pricing page",
        "Checkout flow",
        "Account screens",
        "Onboarding",
        "Icons",
        "Email templates",
        "Empty states",
        "Error pages",
        "Style guide",
    ];
    names.forEach((title, i) => {
        items.push({ id: `d${i}`, parentId: "ph-d", type: "task", title, status: "done" });
        baseline[`d${i}`] = { startDate: daysAgo(40), endDate: daysAgo(36) };
        startedOn[`d${i}`] = daysAgo(40);
        doneOn[`d${i}`] = i < 6 ? daysAgo(30 - i) : daysAgo(36);
    });
    for (let i = 0; i < 14; i++) {
        items.push({ id: `b${i}`, parentId: "ph-b", type: "task", title: `Build step ${i + 1}`, status: "done" });
        baseline[`b${i}`] = { startDate: daysAgo(30), endDate: daysAgo(26) };
        startedOn[`b${i}`] = daysAgo(30);
        doneOn[`b${i}`] = daysAgo(i < 2 ? 22 : 26);
    }
    items.push(
        { id: "w1", parentId: "ph-b", type: "task", title: "Payments", status: "in_progress" },
        { id: "w2", parentId: "ph-b", type: "task", title: "Search", status: "in_progress" },
    );
    return {
        today,
        baselineAt: ago(45),
        baseline,
        items,
        startedOn,
        doneOn,
        changes: [
            { id: "cr2", number: 2, title: "Add Apple Pay", appliedAt: ago(20), endDays: 5, added: 3 },
            { id: "cr3", number: 3, title: "Careers page", appliedAt: ago(10), endDays: 2, added: 1 },
        ],
        clientAnswers: [
            { title: "Send brand assets", askedOn: daysAgo(30), doneOn: daysAgo(22) },
            { title: "Approve the design", askedOn: daysAgo(20), doneOn: daysAgo(17) },
            { title: "Answer 3 scope questions", askedOn: daysAgo(15), doneOn: daysAgo(8) },
        ],
        staleItems: 1,
        checkIns: { total: 48, missed: 11 },
    };
};

export const insightsSample = (early = false): ProjectInsights => {
    if (early)
        return {
            ready: false,
            missing: ["2 weeks since the baseline; insights need 4.", "8 completed tasks; insights need 20."],
            weeks: 2,
            completed: 8,
            worded: false,
        };
    const r = patterns(insightFacts(), new WorkCalendar(), "p-flick");
    return { ...r, worded: false };
};

export const insightsAcrossSample = () => [
    { project: { id: "p-flick", name: "Flick Connect" }, result: insightsSample() },
    { project: { id: "p-orbit", name: "Orbit rebrand" }, result: insightsSample(true) },
];
