/**
 * Spec B, M05.00 to M05.04: step rules, setup items, Fill details from documents and Create,
 * checked without a network. The database side is checked in supabase/checks/20261209090000_project_setup_steps.sql.
 */
import { parseMarkdown } from "../../components/hourswise/markdown";
import { workingOverlap } from "../../lib/time-zones";
import {
    type FillResult,
    type Reading,
    type StoredReading,
    applyFill,
    fillFromReadings,
    normaliseDate,
    readingSchema,
    suggestDocType,
} from "../domain/document-reading";
import { emptySetupValues, laterItems, readSetupValues, setupItems, setupProblems, toCreateInput } from "../domain/project";
import type { StoredFile } from "../ports";
import { fail, ok } from "../result";
import { ProjectService } from "./project-service";
import { ReadingService } from "./reading-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const ORG = "aaaaaaaa-1111-4111-8111-111111111111";
const U2 = "bbbbbbbb-2222-4222-8222-222222222222";

/* ------------------------------ Step rules (M05.01) ------------------------------ */

const v = (over: Partial<ReturnType<typeof emptySetupValues>> = {}) => ({ ...emptySetupValues(), timezone: "Asia/Kolkata", ...over });

assert(
    setupProblems(v({ kind: "internal", name: "Ops handbook" })).length === 0,
    "only the name and type are required for an internal project; everything else can be skipped",
);
assert(
    setupProblems(v({ kind: "client", name: "Flick" })).some((p) => p.step === "client" && p.field === "client"),
    "a client project needs a client organisation",
);
assert(setupProblems(v({ kind: "client", name: "Flick", clientOrgId: ORG })).length === 0, "a chosen organisation is enough");
assert(
    setupProblems(v({ kind: "client", name: "Flick", newClient: { name: "Flick", website: "", confirmedNew: false } })).length === 0,
    "or a new client typed inline",
);
assert(
    setupProblems(v({ kind: "internal", name: "A" })).some((p) => p.field === "name"),
    "names are 2 to 160 characters",
);
const endBefore = setupProblems(v({ kind: "internal", name: "Ops", startDate: "2027-03-01", endDate: "2027-02-01" }));
assert(
    endBefore.some((p) => p.field === "endDate" && p.message === "The end date is before the start date."),
    "end before start: blocked with a clear message",
);
assert(
    setupProblems(v({ kind: "internal", name: "Ops", budgetAmount: "48k" })).some((p) => p.field === "budgetAmount"),
    "a budget amount must be a number",
);
assert(
    setupProblems(v({ kind: "internal", name: "Ops", budgetAmount: "48,000", budgetCurrency: "" })).some((p) => p.field === "budgetCurrency") &&
        setupProblems(v({ kind: "internal", name: "Ops", budgetAmount: "48,000", budgetCurrency: "EUR" })).length === 0,
    "an amount needs a currency; 48,000 reads as a number",
);
assert(
    setupProblems(v({ kind: "internal", name: "Ops", teamInvites: [{ email: "not an email", role: "member" }] })).some((p) => p.step === "people"),
    "invites need valid emails",
);

const internal = toCreateInput(
    v({ kind: "internal", name: " Ops ", clientOrgId: ORG, clientTimezone: "Europe/Stockholm", budgetAmount: "1,200.50", budgetCurrency: "USD" }),
);
assert(
    internal.ok &&
        internal.input.clientOrgId === null &&
        internal.input.clientTimezone === null &&
        internal.input.name === "Ops" &&
        internal.input.budgetAmount === 1200.5,
    "Create input: an internal project drops client fields; the name is trimmed; the amount is parsed",
);
assert(
    laterItems(v({ kind: "client", name: "Flick", clientOrgId: ORG }), 0).join(",") === "Project dates,Documents,Team,Client people,Plan,Check-ins",
    "Review lists what will be added to setup items",
);
const garbled = readSetupValues({ name: "Kept", team: "not a list", kind: "weird" });
assert(
    garbled.name === "Kept" && Array.isArray(garbled.team) && garbled.kind === null,
    "a damaged draft is read tolerantly: good fields kept, bad ones emptied",
);

/* ------------------------------ Setup items (M05.03) ------------------------------ */

const bare = { hasStart: false, documents: 0, team: 1, clientPeople: 0, hasBaseline: false, marks: {} };
const clientItems = setupItems("p1", "client", bare);
assert(clientItems.length === 6 && clientItems.every((i) => !i.done), "a client project created with only a name: all six items Pending");
assert(
    clientItems.every((i) => i.action || i.markLabel),
    "each item has its one button",
);
assert(setupItems("p1", "internal", bare).length === 5, "internal projects have no Client people item");
const progressed = setupItems("p1", "client", {
    hasStart: true,
    documents: 0,
    team: 2,
    clientPeople: 1,
    hasBaseline: true,
    marks: { no_documents: true, no_checkins: true },
});
assert(
    progressed.every((i) => i.done),
    "items tick themselves: dates, team besides the PM, client people, baseline, and the two marks",
);
assert(!setupItems("p1", "client", { ...bare, team: 1 }).find((i) => i.key === "team")!.done, "the PM alone is not a team");

/* ------------------------------ Reading (M05.01.S2, M06.04) ------------------------------ */

const reading = (over: Partial<Reading> = {}): Reading => readingSchema.parse({ isProjectDocument: true, documentKind: "sow", ...over });
const stored = (fileName: string, r: Reading | null, outcome: StoredReading["outcome"] = "read"): StoredReading => ({
    id: fileName,
    fileName,
    outcome,
    reading: r,
});

const tolerant = readingSchema.parse({
    isProjectDocument: true,
    documentKind: "sow",
    startDates: [
        { value: "2027-01-04", where: "page 2" },
        { value: "early January", where: "page 3" },
    ],
    budgets: [{ amount: "lots", asWritten: "TBD" }],
    requirements: "not a list",
    projectName: { value: "", where: null },
});
assert(
    tolerant.startDates.length === 1 && tolerant.budgets[0].amount === null && tolerant.requirements.length === 0 && tolerant.projectName === null,
    "AI output is checked, not trusted: a vague date is dropped, an odd amount becomes null, bad parts empty instead of failing the read",
);

// Live AI check, 8 Dec 2026: the long messy SOW came back with each requirement twice, word for word.
const twice = readingSchema.parse({
    isProjectDocument: true,
    requirements: [{ text: "Agents can renew motor policies." }, { text: "Agents can renew motor policies" }, { text: "Customers track claims." }],
    assumptions: [{ text: "Client supplies data." }, { text: "client supplies data" }],
});
assert(twice.requirements.length === 2 && twice.assumptions.length === 1, "a statement AI repeats word for word is kept once");

// Real AI check, 8 Dec 2026: dates written as words and answers in a slightly different shape were dropped silently.
assert(
    normaliseDate("5 January 2027") === "2027-01-05" &&
        normaliseDate("January 5, 2027") === "2027-01-05" &&
        normaliseDate("5th Jan, 2027") === "2027-01-05" &&
        normaliseDate("2027-04-30T00:00:00Z") === "2027-04-30" &&
        normaliseDate("05/01/2027") === null &&
        normaliseDate("31 February 2027") === null &&
        normaliseDate("early January") === null,
    "dates written as words become YYYY-MM-DD; numeric day/month forms and impossible dates are refused",
);
const shapes = readingSchema.parse({
    isProjectDocument: true,
    documentKind: "sow",
    projectName: "Patient Booking Web App",
    startDates: [{ value: "5 January 2027", where: "section 6" }, "30 April 2027"],
    endDates: [{ date: "2027-04-30", where: "section 6" }],
    milestones: [{ title: "Go live", date: "30 April 2027", where: null }],
    gaps: [
        { type: "Conflicting", description: "Ends before it starts.", where: "Timeline" },
        { type: "missing", text: "No acceptance owner.", where: ["section 9"] },
    ],
});
assert(
    shapes.projectName?.value === "Patient Booking Web App" &&
        shapes.startDates.map((d) => d.value).join() === "2027-01-05,2027-04-30" &&
        shapes.endDates[0]?.value === "2027-04-30" &&
        shapes.milestones[0]?.date === "2027-04-30" &&
        shapes.gaps.length === 2 &&
        shapes.gaps[0].type === "conflicting" &&
        shapes.gaps[0].text === "Ends before it starts." &&
        shapes.gaps[0].where.join() === "Timeline",
    "common answer variations are understood instead of dropped: bare values, 'date' or 'description' keys, one place instead of a list",
);

const repeated = fillFromReadings(
    [
        stored(
            "08.docx",
            reading({
                startDates: [{ value: "2027-03-15", where: "Timeline", confidence: "high" }],
                endDates: [{ value: "2027-02-28", where: "Timeline", confidence: "high" }],
                budgets: [
                    { amount: 2400000, currency: "INR", asWritten: "INR 24,00,000", where: "Summary", confidence: "high" },
                    { amount: 3150000, currency: "INR", asWritten: "INR 31,50,000 plus GST", where: "Fees", confidence: "high" },
                ],
                gaps: [
                    {
                        type: "conflicting",
                        text: "The project ends on 2027-02-28, before it starts on 2027-03-15.",
                        where: ["Timeline"],
                        importance: "blocks_start",
                    },
                    {
                        type: "conflicting",
                        text: "The total fee is INR 24,00,000 in one place and INR 31,50,000 plus GST in another.",
                        where: ["Fees"],
                        importance: "important",
                    },
                    { type: "conflicting", text: "Tally integration is in scope and out of scope.", where: ["Out of scope"], importance: "important" },
                ],
            }),
        ),
    ],
    [],
);
assert(
    repeated.gaps.filter((g) => g.type === "conflicting").length === 3 && repeated.gaps.some((g) => g.text.startsWith("Tally")),
    "a contradiction found by both the code and AI is listed once; AI's other contradictions stay",
);

const clients = [{ id: ORG, name: "Flick Anticimex" }];
const clean = fillFromReadings(
    [
        stored(
            "SOW.pdf",
            reading({
                projectName: { value: "Flick Connect", where: "page 1", confidence: "high" },
                clientName: { value: "Flick Anticimex AB", where: "page 1", confidence: "high" },
                startDates: [{ value: "2027-01-04", where: "page 5", confidence: "high" }],
                endDates: [{ value: "2027-04-30", where: "page 5", confidence: "high" }],
                budgets: [{ amount: 48000, currency: "eur", asWritten: "EUR 48,000", where: "page 7", confidence: "high" }],
                deliverables: [
                    { text: "Field app", where: null },
                    { text: "field app", where: null },
                    { text: "Admin portal", where: null },
                ],
                people: [{ name: "Charito Lind", email: "charito@flick.se", role: "Product owner", side: "client", where: "page 1" }],
            }),
        ),
    ],
    clients,
);
assert(
    clean.suggestions.name?.value === "Flick Connect" && clean.suggestions.name.source === "SOW.pdf, page 1",
    "a clean SOW: name suggested with its source (document and page)",
);
assert(clean.suggestions.startDate?.value === "2027-01-04" && clean.suggestions.endDate?.value === "2027-04-30", "dates suggested");
assert(clean.suggestions.budgetAmount?.value === "48000" && clean.suggestions.budgetCurrency?.value === "EUR", "budget amount and currency suggested");
assert(clean.client !== null && "orgId" in clean.client && clean.client.orgId === ORG, "the client is matched to an existing organisation (near name)");
assert(clean.suggestions.deliverables?.value.length === 2, "deliverables kept for planning, duplicates removed");
assert(clean.contacts.length === 1 && clean.contacts[0].email === "charito@flick.se", "client people become suggested contacts");

const contradictory = fillFromReadings(
    [
        stored(
            "08-contradictory-sow.docx",
            reading({
                startDates: [{ value: "2027-05-01", where: "section 2", confidence: "high" }],
                endDates: [{ value: "2027-03-31", where: "section 2", confidence: "high" }],
                budgets: [
                    { amount: 52000, currency: "USD", asWritten: "$52,000", where: "section 5", confidence: "high" },
                    { amount: 48500, currency: "USD", asWritten: "$48,500", where: "section 9", confidence: "high" },
                ],
                gaps: [
                    { type: "conflicting", text: "Tally integration is both in and out of scope.", where: ["section 3", "section 4"], importance: "important" },
                    { type: "conflicting", text: "4 deliverables in the summary, 5 in detail.", where: ["section 1", "section 6"], importance: "important" },
                ],
            }),
        ),
    ],
    [],
);
assert(!contradictory.suggestions.startDate && !contradictory.suggestions.endDate, "end before start in the document: neither date is filled");
assert(contradictory.problems.includes("The SOW gives an end date before the start date."), "and it is flagged in plain words");
assert(
    !contradictory.suggestions.budgetAmount && contradictory.budgetChoices.length === 2,
    "two different budgets: budget left empty, both offered with sources",
);
assert(
    contradictory.gaps.filter((g) => g.type === "conflicting").length >= 4,
    "every contradiction becomes a Conflicting gap (dates, budget, Tally, deliverables)",
);

const twoDocs = fillFromReadings(
    [
        stored("SOW.pdf", reading({ startDates: [{ value: "2027-01-04", where: "page 2", confidence: "high" }] })),
        stored("Proposal.pdf", reading({ documentKind: "proposal", startDates: [{ value: "2027-02-01", where: "page 1", confidence: "high" }] })),
    ],
    [],
);
assert(
    !twoDocs.suggestions.startDate && twoDocs.problems.some((p) => p.includes("different start dates")),
    "two documents disagree on the start date: nothing filled, both listed",
);

const minutes = fillFromReadings(
    [stored("Minutes.docx", reading({ isProjectDocument: false, notProjectReason: "Society meeting minutes" }), "not_project")],
    [],
);
assert(minutes.notProject && Object.keys(minutes.suggestions).length === 0, "meeting minutes: nothing is filled and it says so");

const newClient = fillFromReadings([stored("SOW.pdf", reading({ clientName: { value: "Northwind", where: "page 1", confidence: "high" } }))], clients);
assert(newClient.client !== null && "newName" in newClient.client, "a client matching no organisation is only suggested, never created");
const internalDoc = fillFromReadings(
    [
        stored(
            "brief.txt",
            reading({
                projectKind: { value: "internal", where: null, confidence: "high" },
                budgets: [{ amount: null, currency: null, asWritten: "TBD", where: null, confidence: "medium" }],
            }),
        ),
    ],
    [],
);
assert(internalDoc.suggestions.kind?.value === "internal" && internalDoc.client === null, "an internal brief: internal, no client");
assert(internalDoc.suggestions.budgetNote?.value === "TBD" && !internalDoc.suggestions.budgetAmount, "a budget that isn't an amount is kept as written");

const typed = v({ name: "My own name", touched: ["name"] });
const applied = applyFill(typed, clean);
assert(applied.values.name === "My own name" && !applied.filled.includes("name"), "fields the PM typed are never overwritten");
assert(
    applied.values.startDate === "2027-01-04" && applied.values.clientOrgId === ORG && applied.filled.includes("client"),
    "untouched fields are filled, including a matched client",
);
assert(applyFill(v({ kind: "client" }), newClient).values.clientOrgId === null, "a suggested new client is not picked automatically");

assert(
    suggestDocType("Flick_SOW_v2.pdf") === "sow" &&
        suggestDocType("PRD - mobile.docx") === "prd" &&
        suggestDocType("Kickoff meeting notes.docx") === "meeting_notes",
    "document type suggested from the file name",
);

/* ------------------------------ Rich text and time zones ------------------------------ */

const md = parseMarkdown("## In scope\n- App\n- Portal\n\nPlain **bold** text\n1. First");
assert(
    md.length === 4 && md[0].kind === "h" && md[1].kind === "ul" && md[2].kind === "p" && md[3].kind === "ol",
    "scope Markdown: heading, bullets, paragraph, numbered list",
);
const overlap = workingOverlap("Asia/Kolkata", "Europe/Stockholm", { start: "09:00", end: "18:00" }, new Date("2027-01-15T12:00:00Z"));
assert(
    overlap !== null && overlap.minutes === 270 && overlap.from === "13:30",
    "client time zone shows the working hours overlap (Kolkata and Stockholm in winter: 4h 30m from 13:30)",
);

/* ------------------------------ ProjectService (Create, Fill) ------------------------------ */

(async () => {
    const user = { id: "u1", email: "ankit@invuric.com", emailVerified: true, fullName: "Ankit" } as never;
    const company = { id: "c1", name: "Invuric", role: "admin", timezone: "Asia/Kolkata" } as never;
    const files: StoredFile[] = [{ path: "c1/drafts/d1/x-SOW.pdf", fileName: "SOW.pdf", mimeType: "application/pdf", sizeBytes: 10 }];

    const make = (opts: { room?: boolean; values?: object; nearMatch?: boolean; aiOk?: boolean; seesBudget?: boolean; budget?: object } = {}) => {
        const calls = {
            ai: 0,
            created: 0,
            addToProject: [] as string[],
            invites: [] as string[],
            clientInvites: [] as string[],
            draftDeleted: false,
            linked: false,
            budget: null as object | null,
            adopted: false,
        };
        const readings: (StoredReading & { storagePath: string })[] = [];
        let draftValues: object = opts.values ?? {};
        const repo = {
            findDraft: async () => ({
                id: "d1",
                companyId: "c1",
                step: "review",
                route: "documents",
                title: null,
                values: draftValues,
                fill: null,
                createdAt: "",
                updatedAt: "",
            }),
            saveDraft: async (_: string, patch: { values?: object }) => {
                if (patch.values) draftValues = patch.values;
                return ok(null);
            },
            deleteDraft: async () => {
                calls.draftDeleted = true;
                return ok(null);
            },
            readingsForDraft: async () => readings,
            saveReading: async (r: { fileName: string; storagePath: string; outcome: StoredReading["outcome"]; reading: Reading | null }) => {
                readings.push({ id: `r${readings.length}`, fileName: r.fileName, storagePath: r.storagePath, outcome: r.outcome, reading: r.reading });
                return ok({ id: `r${readings.length}` });
            },
            create: async () => {
                calls.created++;
                return ok({ id: "p-new" });
            },
            findById: async () => ({ id: "p-new", clientOrgId: ORG }),
            saveBudget: async (_p: string, _c: string, b: object) => {
                calls.budget = b;
                return ok(null);
            },
            adoptReadingBudget: async () => {
                calls.adopted = true;
            },
            canSeeDraftBudget: async () => opts.seesBudget ?? true,
            attachDocuments: async () => ok(files.map((f) => ({ path: f.path, id: "doc1" }))),
            linkReadings: async () => {
                calls.linked = true;
                return ok(null);
            },
        };
        const storage = { list: async () => files, remove: async () => ok(null) };
        const ai = {
            status: async () => (opts.aiOk === false ? { available: false, reason: "disabled", message: "AI is off." } : { available: true }),
            askJSON: async () => {
                calls.ai++;
                return {
                    ok: true,
                    data: reading({
                        projectName: { value: "Flick Connect", where: "page 1", confidence: "high" },
                        ...(opts.budget
                            ? {
                                  budgets: [{ amount: 48000, currency: "USD", asWritten: "$48,000", where: "page 4", confidence: "high" }],
                                  gaps: [{ type: "unclear", text: "Payment milestones are not stated", where: ["page 4"], importance: "important" }],
                              }
                            : {}),
                    }),
                    model: "m",
                };
            },
        };
        const reader = { load: async (f: StoredFile) => ({ ok: true, doc: { name: f.fileName, kind: "text", text: "SOW text" } }) };
        const readingsRepo = {
            readingsForDraft: async () => readings,
            readingByPath: async () => null,
            linkReadings: async () => {
                calls.linked = true;
                return ok(null);
            },
            saveReading: repo.saveReading,
        };
        const readingService = new ReadingService(readingsRepo as never, reader as never, ai as never);
        const history = { recordEvent: async () => undefined, recordPatch: async () => undefined };
        const limits = {
            check: async () =>
                opts.room === false ? { allowed: false, message: "You're using 2 of 2 active projects on the Free plan." } : { allowed: true, message: null },
        };
        const people = {
            addToProject: async (_u: unknown, _c: unknown, _p: unknown, id: string, role: string) => {
                calls.addToProject.push(`${id}:${role}`);
                return ok(null);
            },
            inviteInternal: async (_u: unknown, _c: unknown, input: { emails: string; projectRoles: Record<string, string> }) => {
                calls.invites.push(`${input.emails}:${Object.values(input.projectRoles)[0]}`);
                return ok([]);
            },
            inviteClient: async (_u: unknown, _c: unknown, input: { email: string; projectIds: string[] }) => {
                calls.clientInvites.push(`${input.email}:${input.projectIds.join(",")}`);
                return ok({ email: input.email, status: "invited", message: "Invited." });
            },
        };
        const clientsSvc = {
            list: async () => clients,
            create: async () => (opts.nearMatch ? fail("near_match", "Did you mean Flick Anticimex?", { name: ORG }) : ok({ id: "org-new" })),
        };
        const svc = new ProjectService(
            repo as never,
            storage as never,
            ai as never,
            readingService,
            history as never,
            limits as never,
            people as never,
            clientsSvc as never,
        );
        return { svc, calls, readings };
    };

    const full = {
        kind: "client",
        clientOrgId: ORG,
        name: "Flick Connect",
        timezone: "Asia/Kolkata",
        team: [{ userId: U2, role: "member" }],
        teamInvites: [{ email: "new@invuric.com", role: "member" }],
        clientUsers: [{ userId: "cccccccc-3333-4333-8333-333333333333" }],
        clientInvites: [{ name: "Charito", email: "charito@flick.se", approver: true }],
    };

    const atLimit = make({ room: false, values: full });
    const blocked = await atLimit.svc.create(user, company, "d1");
    assert(
        !blocked.ok && blocked.error.code === "limit" && atLimit.calls.created === 0 && !atLimit.calls.draftDeleted,
        "limit reached while setting up: Create shows the limit message and the draft is kept",
    );

    const good = make({ values: full });
    const created = await good.svc.create(user, company, "d1");
    assert(created.ok && good.calls.created === 1, "Create makes the project");
    assert(
        good.calls.addToProject.includes(`${U2}:member`) && good.calls.addToProject.some((a) => a.endsWith(":client")),
        "team members and client users are added",
    );
    assert(good.calls.invites[0] === "new@invuric.com:member" && good.calls.clientInvites[0] === "charito@flick.se:p-new", "invites are sent for this project");
    assert(good.calls.linked && good.calls.draftDeleted, "documents and their reading move to the project; the draft is removed");

    const onlyName = make({ values: { kind: "internal", name: "Ops", timezone: "Asia/Kolkata" } });
    const minimal = await onlyName.svc.create(user, company, "d1");
    assert(minimal.ok && onlyName.calls.addToProject.length === 0 && onlyName.calls.invites.length === 0, "only a name and type: created, nothing else needed");

    const near = make({
        nearMatch: true,
        values: { kind: "client", name: "Flick", timezone: "Asia/Kolkata", newClient: { name: "Flik", website: "", confirmedNew: false } },
    });
    const asked = await near.svc.create(user, company, "d1");
    assert(
        !asked.ok && asked.error.code === "near_match" && near.calls.created === 0,
        'a near duplicate client asks "Did you mean Flick?" before anything is created',
    );

    const missing = make({ values: { kind: "client", name: "Flick", timezone: "Asia/Kolkata" } });
    const noClient = await missing.svc.create(user, company, "d1");
    assert(!noClient.ok && noClient.error.fieldErrors?.step === "client", "Create without a client points back to the Client step");

    const fillOnce = make({ values: { name: "" } });
    const first = await fillOnce.svc.fillFromDocuments(user, company, "d1");
    const second = await fillOnce.svc.fillFromDocuments(user, company, "d1");
    assert(first.ok && second.ok && fillOnce.calls.ai === 1, "each document is read once: Read again reuses the reading, no new AI run");
    assert(first.ok && first.data.values.name === "Flick Connect", "Fill puts the suggestions into the steps");

    const off = make({ aiOk: false });
    const offResult = await off.svc.fillFromDocuments(user, company, "d1");
    assert(!offResult.ok && offResult.error.message === "AI is off." && off.calls.ai === 0, "AI off: a plain message; documents are kept for the manual route");

    const keepSuggestion: FillResult | null = first.ok ? first.data.fill : null;
    assert(keepSuggestion !== null && keepSuggestion.suggestions.name?.source === "SOW.pdf, page 1", "the fill keeps where each suggestion came from");

    /* --------------------------- Budget visibility (8 Dec 2026) --------------------------- */
    const holder = make({ values: { name: "" }, budget: {} });
    const seen = await holder.svc.fillFromDocuments(user, company, "d1");
    assert(seen.ok && seen.data.values.budgetAmount === "48000", "someone who may see budgets gets the budget filled from the SOW");
    const hidden = make({ values: { name: "" }, budget: {}, seesBudget: false });
    const notSeen = await hidden.svc.fillFromDocuments(user, company, "d1");
    assert(
        notSeen.ok &&
            notSeen.data.values.budgetAmount === "" &&
            notSeen.data.fill.budgetChoices.length === 0 &&
            !JSON.stringify(notSeen.data.fill).includes("48"),
        "someone who may not see budgets never gets the budget or money gaps from the SOW, not even in the fill",
    );
    await hidden.svc.saveDraft("d1", "details", { ...(notSeen.ok ? notSeen.data.values : ({} as never)), budgetAmount: "99", budgetNote: "x" }, "c1");
    const kept = await hidden.svc.draft("c1", "d1");
    assert(kept?.values.budgetAmount === "" && kept?.values.budgetNote === "", "a budget typed by someone who may not see it is not kept in the draft");
    const withDocs = make({ values: { ...full, budgetAmount: "48000", budgetCurrency: "USD" } });
    await withDocs.svc.create(user, company, "d1");
    assert(
        JSON.stringify(withDocs.calls.budget) === JSON.stringify({ amount: 48000, currency: "USD", note: null }) && withDocs.calls.adopted,
        "Create saves the budget apart from the project and keeps a single SOW budget for budget holders",
    );

    console.log(failed ? `\n${failed} project checks failed` : "\nall project checks passed");
})();
