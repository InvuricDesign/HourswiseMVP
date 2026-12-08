import type { ProjectRowView, DraftRowView } from "@/components/hourswise/projects/projects-table";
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
            { type: "conflicting", text: "Different budgets: EUR 48,000 and EUR 52,000.", sources: ["Flick SOW.pdf, page 7", "Flick SOW.pdf, page 9"], importance: "important" },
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
