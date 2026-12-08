import { type ReportFacts, type ReportTemplate, buildSections, normaliseSections, openProblems, shareBlock, verifyProblems } from "@/server/domain/reports";
import type { PortalReport, ReportRecord } from "@/server/ports";
import type { ReportView } from "@/server/services/report-service";

/** Sample data for Reports (Spec D M15) in the design gallery. Nothing is sent. */
const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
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
