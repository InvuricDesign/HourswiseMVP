import type { DraftRowView, ProjectRowView } from "@/components/hourswise/projects/projects-table";
import type { FillResult } from "@/server/domain/document-reading";
import { type SetupItem, type SetupStep, type SetupValues, emptySetupValues, setupItems } from "@/server/domain/project";

/** Sample data for the Spec B screens in the design gallery. Invented names; nothing is sent. */

const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
const ahead = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

export const P = { flick: "11111111-1111-4111-8111-111111111111", lew: "22222222-2222-4222-8222-222222222222", ops: "33333333-3333-4333-8333-333333333333" };
const ORG = { flick: "aaaaaaaa-1111-4111-8111-111111111111", lew: "aaaaaaaa-2222-4222-8222-222222222222" };

export const projectRows: ProjectRowView[] = [
    {
        id: P.flick,
        name: "Flick Connect",
        kind: "client",
        status: "active",
        clientName: "Flick Anticimex",
        pmIds: ["u1"],
        pmNames: ["Ankit Dev Dumra"],
        hasBaseline: true,
        nextMilestone: { title: "Design sign off", date: ahead(4) },
        updatedAt: day(0),
        archivedAt: null,
    },
    {
        id: P.lew,
        name: "Lew website",
        kind: "client",
        status: "active",
        clientName: "Lew & Co",
        pmIds: ["u2"],
        pmNames: ["Priya Shah"],
        hasBaseline: false,
        nextMilestone: null,
        updatedAt: day(2),
        archivedAt: null,
    },
    {
        id: P.ops,
        name: "Ops handbook",
        kind: "internal",
        status: "active",
        clientName: null,
        pmIds: ["u1"],
        pmNames: ["Ankit Dev Dumra"],
        hasBaseline: false,
        nextMilestone: null,
        updatedAt: day(9),
        archivedAt: null,
    },
];

export const projectDrafts: DraftRowView[] = [
    { id: "dddddddd-1111-4111-8111-111111111111", title: "Lew mobile app", step: "details", updatedAt: day(1) },
    { id: "dddddddd-2222-4222-8222-222222222222", title: null, step: "client", updatedAt: day(6) },
];

export const sampleSetupItems = (): SetupItem[] =>
    setupItems(P.lew, "client", { hasStart: false, documents: 0, team: 1, clientPeople: 0, hasBaseline: false, marks: {} });

export const setupSample = (step: SetupStep) => {
    const values: SetupValues = {
        ...emptySetupValues(),
        kind: "client",
        clientOrgId: ORG.flick,
        name: "Flick Connect app",
        scopeSummary: "## In scope\n- iOS and Android apps for field technicians\n- Admin web portal\n\n**Out of scope:** payments.",
        startDate: ahead(20),
        endDate: ahead(140),
        timezone: "Asia/Kolkata",
        clientTimezone: "Europe/Stockholm",
        budgetAmount: "",
        budgetCurrency: "EUR",
        deliverables: ["Field app", "Admin portal", "Training sessions"],
        team: [{ userId: "u2", role: "member" }],
        clientInvites: [{ name: "Charito Lind", email: "charito@flick.se", approver: true }],
        touched: ["name"],
    };
    const fill: FillResult = {
        notProject: false,
        notProjectFiles: [],
        unreadableFiles: [],
        suggestions: {
            scopeSummary: { value: values.scopeSummary, source: "Flick SOW.pdf, page 2", confidence: "high" },
            startDate: { value: values.startDate, source: "Flick SOW.pdf, page 5", confidence: "high" },
            endDate: { value: values.endDate, source: "Flick SOW.pdf, page 5", confidence: "high" },
            clientTimezone: { value: "Europe/Stockholm", source: "Flick SOW.pdf, page 1", confidence: "medium" },
            deliverables: { value: values.deliverables, source: "Flick SOW.pdf", confidence: "high" },
        },
        client: { orgId: ORG.flick, name: "Flick Anticimex", source: "Flick SOW.pdf, page 1" },
        budgetChoices: [
            { amount: 48000, currency: "EUR", asWritten: "EUR 48,000", source: "Flick SOW.pdf, page 7" },
            { amount: 52000, currency: "EUR", asWritten: "EUR 52,000", source: "Flick SOW.pdf, page 9" },
        ],
        contacts: [{ name: "Charito Lind", email: "charito@flick.se", role: "Product owner", source: "Flick SOW.pdf, page 1" }],
        gaps: [
            {
                type: "conflicting",
                text: "Different budgets: EUR 48,000 and EUR 52,000.",
                sources: ["Flick SOW.pdf, page 7", "Flick SOW.pdf, page 9"],
                importance: "important",
            },
            { type: "missing", text: "No acceptance criteria for the admin portal.", sources: ["Flick SOW.pdf"], importance: "important" },
        ],
        problems: ["The documents give 2 different budgets. Choose the right one."],
        unreadParts: [],
    };
    return {
        draftId: "dddddddd-1111-4111-8111-111111111111",
        initialStep: step,
        initialValues: values,
        initialFill: fill,
        initialFiles: [{ path: "x/drafts/d/Flick SOW.pdf", fileName: "Flick SOW.pdf", sizeBytes: 840_000 }],
        me: { userId: "u1", name: "Ankit Dev Dumra", email: "ankit@invuric.com" },
        members: [
            { userId: "u1", name: "Ankit Dev Dumra", email: "ankit@invuric.com", role: "admin" },
            { userId: "u2", name: "Priya Shah", email: "priya@invuric.com", role: "member" },
            { userId: "u3", name: "Rahul Mehta", email: "rahul@invuric.com", role: "member" },
        ],
        clientPeople: [{ orgId: ORG.flick, userId: "c1", name: "Jonas Berg", email: "jonas@flick.se", role: "project_member" }],
        clients: [
            { id: ORG.flick, name: "Flick Anticimex" },
            { id: ORG.lew, name: "Lew & Co" },
        ],
        otherProjectNames: ["Flick Connect", "Lew website"],
        ai: { available: true },
        workingHours: { start: "09:00", end: "18:00" },
        defaultCurrency: "INR",
        preview: true,
    };
};

/* ------------------------------ Spec B part 2: Documents ------------------------------ */

const v = (id: string, version: number, fileName: string, daysAgo: number, note: string | null = null) => ({
    id,
    version,
    fileName,
    mimeType: "application/pdf",
    sizeBytes: 840_000,
    storagePath: `x/${id}`,
    note,
    uploadedBy: "u1",
    uploadedByName: "Ankit Dev Dumra",
    createdAt: day(daysAgo),
});

export const documentsSample = (): import("@/components/hourswise/documents/documents-kit").DocumentsData => ({
    projectId: P.flick,
    projectName: "Flick Connect",
    isPm: true,
    canUpload: true,
    canWork: true,
    ai: { available: true },
    documents: [
        {
            id: "doc1",
            title: "Flick SOW.pdf",
            docType: "sow",
            visibility: "internal",
            fromClient: false,
            version: 2,
            versionId: "v2",
            fileName: "Flick SOW v2.pdf",
            sizeBytes: 840_000,
            uploadedByName: "Ankit Dev Dumra",
            updatedAt: day(1),
            readState: "outdated",
            readReason: null,
            mine: true,
        },
        {
            id: "doc2",
            title: "Flick PRD.docx",
            docType: "prd",
            visibility: "client",
            fromClient: false,
            version: 1,
            versionId: "v3",
            fileName: "Flick PRD.docx",
            sizeBytes: 220_000,
            uploadedByName: "Priya Shah",
            updatedAt: day(4),
            readState: "read",
            readReason: null,
            mine: false,
        },
        {
            id: "doc3",
            title: "Budget.xlsx",
            docType: "other",
            visibility: "internal",
            fromClient: false,
            version: 1,
            versionId: "v4",
            fileName: "Budget.xlsx",
            sizeBytes: 32_000,
            uploadedByName: "Ankit Dev Dumra",
            updatedAt: day(5),
            readState: "unreadable",
            readReason: "Spreadsheets can't be read by AI yet. Save it as PDF to use Read with AI.",
            mine: true,
        },
    ],
    deleted: [{ id: "doc9", title: "Old kickoff notes.docx", deletedAt: day(3) }],
    uploaders: "pms_and_members",
    uploadersOverridden: false,
    summary: {
        parts: [
            {
                part: "scope",
                value: { kind: "text", text: "- iOS and Android apps for field technicians\n- Admin web portal", source: "Flick SOW.pdf, page 2" },
                checkedByPm: false,
                conflict: null,
            },
            {
                part: "deliverables",
                value: {
                    kind: "list",
                    items: [
                        { text: "Field app", source: "Flick SOW.pdf, page 3" },
                        { text: "Admin portal", source: "Flick SOW.pdf, page 3" },
                    ],
                },
                checkedByPm: false,
                conflict: null,
            },
            {
                part: "milestones",
                value: { kind: "list", items: [{ text: "Design sign off: 2027-01-15", source: "Flick SOW.pdf, page 5" }] },
                checkedByPm: false,
                conflict: null,
            },
            {
                part: "dates",
                value: {
                    kind: "list",
                    items: [
                        { text: "Start 2027-01-04", source: "Flick SOW.pdf, page 5" },
                        { text: "End 2027-04-30", source: "Flick SOW.pdf, page 5" },
                    ],
                },
                checkedByPm: false,
                conflict: null,
            },
            {
                part: "budget",
                value: { kind: "list", items: [{ text: "EUR 50,000", source: "Checked by PM" }] },
                checkedByPm: true,
                conflict: {
                    pm: { kind: "list", items: [{ text: "EUR 50,000", source: "Checked by PM" }] },
                    ai: { kind: "list", items: [{ text: "EUR 52,000", source: "Flick SOW.pdf, page 7" }] },
                },
            },
            {
                part: "people",
                value: { kind: "list", items: [{ text: "Charito Lind, Product owner, client", source: "Flick SOW.pdf, page 1" }] },
                checkedByPm: false,
                conflict: null,
            },
            {
                part: "assumptions",
                value: { kind: "list", items: [{ text: "The client provides brand assets by week 2.", source: "Flick SOW.pdf, page 8" }] },
                checkedByPm: true,
                conflict: null,
            },
            { part: "exclusions", value: null, checkedByPm: false, conflict: null },
        ],
        readDocuments: [
            { documentId: "doc1", title: "Flick SOW.pdf", fileName: "Flick SOW v2.pdf", state: "outdated" },
            { documentId: "doc2", title: "Flick PRD.docx", fileName: "Flick PRD.docx", state: "read" },
        ],
        outdated: [{ documentId: "doc1", title: "Flick SOW.pdf" }],
        notProject: [],
        unreadable: [],
        unreadParts: [],
        hasReading: true,
    },
    readChoices: [
        { id: "doc1", title: "Flick SOW.pdf", docType: "sow", state: "outdated", preselected: true },
        { id: "doc2", title: "Flick PRD.docx", docType: "prd", state: "read", preselected: true },
        { id: "doc3", title: "Budget.xlsx", docType: "other", state: "unreadable", preselected: false },
    ],
    gaps: [
        {
            id: "g1",
            type: "conflicting",
            text: "The SOW gives two fees: EUR 48,000 and EUR 52,000.",
            sources: ["Flick SOW.pdf, page 7", "Flick SOW.pdf, page 9"],
            importance: "important",
            status: "open",
            origin: "ai",
            question: null,
            askedAt: null,
            askedHow: null,
            clientAnswer: null,
            answer: null,
            resolvedField: null,
            requirementId: null,
            dismissReason: null,
            createdAt: day(2),
        },
        {
            id: "g2",
            type: "missing",
            text: "Nobody is named to host the app.",
            sources: ["Flick SOW.pdf"],
            importance: "blocks_start",
            status: "suggested",
            origin: "ai",
            question: null,
            askedAt: null,
            askedHow: null,
            clientAnswer: null,
            answer: null,
            resolvedField: null,
            requirementId: null,
            dismissReason: null,
            createdAt: day(2),
        },
        {
            id: "g3",
            type: "unclear",
            text: "Launch date says early May.",
            sources: ["Flick PRD.docx, section 2"],
            importance: "important",
            status: "resolved",
            origin: "ai",
            question: null,
            askedAt: day(1),
            askedHow: "copied",
            clientAnswer: null,
            answer: "14 May, agreed on a call",
            resolvedField: "end_date",
            requirementId: null,
            dismissReason: null,
            createdAt: day(3),
        },
    ],
    requirements: [
        {
            id: "r1",
            number: 1,
            statement: "Technicians can work offline for a full shift.",
            source: "Flick SOW.pdf, section B.1",
            priority: "must",
            status: "open",
            suggested: false,
            origin: "ai",
            resolvedFromGap: null,
            taskIds: ["t1"],
            createdAt: day(2),
        },
        {
            id: "r2",
            number: 2,
            statement: "Admins export jobs to CSV.",
            source: "Flick PRD.docx, section 4",
            priority: "should",
            status: "open",
            suggested: false,
            origin: "ai",
            resolvedFromGap: null,
            taskIds: [],
            createdAt: day(2),
        },
        {
            id: "r3",
            number: 3,
            statement: "Push notifications for new jobs.",
            source: "Flick PRD.docx, section 5",
            priority: "could",
            status: "open",
            suggested: true,
            origin: "ai",
            resolvedFromGap: null,
            taskIds: [],
            createdAt: day(2),
        },
    ],
    planItems: [
        { id: "t1", title: "Offline sync", type: "task" },
        { id: "t2", title: "CSV export", type: "task" },
    ],
    preview: true,
});

export const documentPageSample = () => ({
    projectId: P.flick,
    projectName: "Flick Connect",
    doc: { id: "doc1", title: "Flick SOW.pdf", docType: "sow" as const, visibility: "internal" as const, fromClient: false, mine: true },
    versions: [v("v2", 2, "Flick SOW v2.pdf", 1, "Client feedback round 2"), v("v1", 1, "Flick SOW.pdf", 9)],
    read: { state: "outdated" as const, reason: null },
    canWork: true,
    isPm: true,
    canUpload: true,
    ai: { available: true },
    preview: {
        kind: "text" as const,
        url: null,
        text: "Statement of Work\n\n1. Scope\nThe supplier will build iOS and Android apps for field technicians and an admin web portal.\n\n2. Timeline\nWork starts 4 January 2027 and ends 14 May 2027.",
    },
    gallery: true,
});

/** Overview extras for the gallery (M05.05 to M05.08): an at risk project with a note, a summary and steps. */
export const overviewExtras = (variant: "new" | "running" | "archived"): import("@/components/hourswise/projects/project-overview").OverviewExtras => {
    const running = variant !== "new";
    return {
        health: running
            ? {
                  level: "at_risk",
                  reasons: [
                      { text: "Planned complete is 46%, actual is 31%", itemId: null, level: "at_risk" },
                      { text: "Design sign off milestone is 2 working days late", itemId: "m-design", level: "off_track" },
                  ],
                  basedOnOutdated: false,
                  startsIn: null,
                  progress: { planned: 46, actual: 31, forecastEnd: ahead(40), baselineEnd: ahead(35), daysAhead: -3 },
                  nextMilestones: [
                      { id: "m-design", title: "Design sign off", date: ahead(-2), ownerId: "u1", state: "late", baselineDate: ahead(-2) },
                      { id: "m-beta", title: "Beta release", date: ahead(12), ownerId: "u2", state: "at_risk", baselineDate: ahead(10) },
                      { id: "m-live", title: "Go live", date: ahead(40), ownerId: null, state: "on_time", baselineDate: ahead(35) },
                  ],
                  computedAt: new Date().toISOString(),
              }
            : {
                  level: "no_data",
                  reasons: [],
                  basedOnOutdated: false,
                  startsIn: null,
                  progress: { planned: null, actual: null, forecastEnd: null, baselineEnd: null, daysAhead: null },
                  nextMilestones: [],
                  computedAt: new Date().toISOString(),
              },
        healthNote: running ? { text: "Client agreed on a call to take design sign off on Monday.", byName: "Asha Rao", at: day(1) } : null,
        pmNames: ["Asha Rao"],
        owners: { u1: "Asha Rao", u2: "Dev Mehta" },
        summary: running
            ? {
                  content:
                      "At risk: build is about 3 working days behind the agreed plan.\nSince last week the booking screen moved to in progress and two requirements gained tasks.\nDesign sign off is 2 days late, waiting on the client.\nHosting is still undecided and blocks the start of the release phase.\nNext: beta release on the agreed date if design is signed off Monday.\nYou need to confirm hosting with the client this week.",
                  createdAt: day(0.2),
                  outOfDate: true,
                  ai: { available: true, message: null },
              }
            : { content: null, createdAt: null, outOfDate: false, ai: { available: true, message: null } },
        steps: {
            steps: running
                ? [
                      {
                          key: "gaps",
                          title: "Resolve the gaps that block the start",
                          reason: "Hosting is undecided, so the release phase can't start.",
                          source: "Requirement gaps",
                          action: { kind: "gaps" },
                          href: "#",
                      },
                      {
                          key: "reason:m-design",
                          title: "Look at Design sign off",
                          reason: "It is 2 working days late and Beta release waits on it.",
                          source: "Project health",
                          action: { kind: "plan_item", itemId: "m-design" },
                          href: "#",
                      },
                  ]
                : [{ key: "plan", title: "Build the plan", reason: "The project has no plan yet", source: "Plan", action: { kind: "plan" }, href: "#" }],
            byAi: running,
            outOfDate: false,
            createdAt: day(0.1),
            ai: { available: true, message: null },
        },
        attention: [],
        canManage: true,
        canSeeBudget: true,
        archivedAt: variant === "archived" ? day(3) : null,
    };
};
