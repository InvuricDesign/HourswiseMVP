import { MemoryInsightRepository } from "../adapters/memory/insight-repository";
import type { CompanyRecord } from "../domain/company";
import { readingSchema } from "../domain/document-reading";
import type { Gap } from "../domain/documents";
import type { HealthView } from "../domain/health";
import { buildBrief, searchBrief, stepCandidates } from "../domain/insights";
import { normaliseItem } from "../domain/plan";
import { type InsightInput, ProjectInsightService, type Viewer } from "./project-insight-service";

const assert = (c: boolean, m: string) => {
    if (!c) {
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const reading = readingSchema.parse({
    isProjectDocument: true,
    scopeSummary: { value: "Build a class booking app for a gym chain", where: "page 1" },
    budgets: [{ amount: 48000, currency: "USD", asWritten: "$48,000", where: "page 4" }],
    requirements: [{ text: "Members can book a class from their phone", where: "page 2" }],
    exclusions: [{ text: "Payment processing", where: "section 6" }],
});

const health: HealthView = {
    level: "at_risk",
    reasons: [{ text: "Planned complete is 40%, actual is 20%", itemId: null, level: "at_risk" }],
    basedOnOutdated: false,
    startsIn: null,
    progress: { planned: 40, actual: 20, forecastEnd: "2027-03-05", baselineEnd: "2027-02-26", daysAhead: -5 },
    nextMilestones: [],
    computedAt: "2027-01-20T00:00:00Z",
} as unknown as HealthView;

const gap = (text: string, importance: Gap["importance"]): Gap =>
    ({
        id: text,
        type: "missing",
        text,
        sources: [],
        importance,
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
        createdAt: "",
    }) as Gap;

const input = (over: Partial<InsightInput> = {}): InsightInput => ({
    project: {
        id: "p1",
        name: "Gym booking",
        kind: "client",
        clientName: "FitCo",
        status: "active",
        startDate: "2027-01-04",
        endDate: "2027-02-26",
        budgetAmount: 48000,
        budgetCurrency: "USD",
        budgetNote: null,
    },
    canSeeBudget: true,
    health,
    healthNote: null,
    plan: [
        normaliseItem({ id: "ph", type: "phase", title: "Build", parentId: null, startDate: null, endDate: null }),
        normaliseItem({ id: "t1", type: "task", title: "Booking screen", parentId: "ph", startDate: "2027-01-11", endDate: "2027-01-22", ownerId: "u2" }),
        normaliseItem({ id: "m1", type: "milestone", title: "Beta launch", parentId: "ph", startDate: "2027-02-12", endDate: "2027-02-12" }),
    ],
    owners: new Map([["u2", "Priya"]]),
    outstanding: [],
    readings: [{ documentId: "d1", title: "SOW.pdf", reading }],
    gaps: [gap("Who hosts the app", "blocks_start")],
    setup: [],
    today: "2027-01-20",
    approved: true,
    flagged: [],
    ...over,
});

const company = { id: "c1", name: "Acme", timezone: "Asia/Kolkata", settings: {} } as unknown as CompanyRecord;
const pm: Viewer = { userId: "u1", company, role: "admin" };

function setup(opts: { aiOn?: boolean; answer?: unknown; text?: string; data?: InsightInput } = {}) {
    const calls = { json: [] as string[], text: [] as string[], features: [] as string[] };
    const ai = {
        status: async () =>
            opts.aiOn === false
                ? { available: false, reason: "disabled", message: "AI is switched off for this workspace. You can continue manually." }
                : { available: true },
        askText: async (ctx: { feature: string }, req: { prompt: string }) => {
            if (opts.aiOn === false) return { ok: false, reason: "disabled", message: "AI is switched off for this workspace. You can continue manually." };
            calls.features.push(ctx.feature);
            calls.text.push(req.prompt);
            return { ok: true, data: opts.text ?? "On track overall.\nNext: beta launch.", model: "m" };
        },
        askJSON: async (ctx: { feature: string }, req: { prompt: string }) => {
            if (opts.aiOn === false) return { ok: false, reason: "disabled", message: "AI is switched off for this workspace. You can continue manually." };
            calls.features.push(ctx.feature);
            calls.json.push(req.prompt);
            return { ok: true, data: opts.answer, model: "m" };
        },
    };
    let data = opts.data ?? input();
    const store = new MemoryInsightRepository();
    const service = new ProjectInsightService(ai as never, store, async (_p, v) => ({ ...data, canSeeBudget: v.role !== "member" }));
    return { service, store, calls, set: (d: InsightInput) => (data = d) };
}

(async () => {
    /* ----------------------------- The brief ----------------------------- */
    {
        const brief = buildBrief(input());
        const wider = buildBrief(
            input({
                register: [{ id: "r1", type: "blocker", title: "Waiting for assets", owner: "Priya", waitingOn: "client", targetDate: null }],
                actions: [{ id: "a1", title: "Send brand files", owner: "the client", dueDate: "2026-12-10", forClient: true, status: "open" }],
                decisions: [{ id: "d1", title: "Launch moves to February", occurredOn: "2026-12-05", decidedBy: "Paul" }],
            }),
        );
        assert(
            wider.facts.some((f) => f.kind === "register" && f.link?.includes("/risks?item=r1")) &&
                wider.facts.some((f) => f.kind === "action" && f.text.includes("client action")) &&
                wider.facts.some((f) => f.kind === "decision" && f.text.includes("Launch moves to February")),
            "C10 M05.06, M05.07: the brief includes the risk register, client and team actions, and the decision log, each with a link",
        );
        assert(
            brief.facts.some((f) => f.text.includes("Booking screen") && f.link === "/projects/p1/plan?item=t1"),
            "plan items are facts with a link to the item",
        );
        assert(
            brief.facts.some((f) => f.source === "SOW.pdf, page 2" && f.link === "/projects/p1/documents/d1"),
            "document facts keep the file, page and a link",
        );
        const hidden = buildBrief(input({ canSeeBudget: false }));
        assert(!hidden.facts.some((f) => /48000|48,000|budget/i.test(f.text)), "budget is left out of the brief for someone who can't see it");
        assert(
            buildBrief(input()).hash === brief.hash && buildBrief(input({ healthNote: "Client slow" })).hash !== brief.hash,
            "the brief's fingerprint changes only when the data changes",
        );
        assert(searchBrief(brief, "what is out of scope? payment?")[0]?.text.includes("Payment processing"), "search without AI finds the matching record");
    }

    /* ----------------------------- M05.06 AI summary ----------------------------- */
    {
        const { service, calls, set } = setup({ text: "- Status: at risk — behind plan\nNext: beta launch on 12 Feb" });
        const first = await service.summary("p1", pm);
        assert(first?.content === null && calls.features.length === 0, "the summary is not generated until asked (no AI on page load)");
        const made = await service.generateSummary("p1", pm);
        assert(
            made.ok && made.data.content === "Status: at risk, behind plan\nNext: beta launch on 12 Feb",
            "the summary is saved with bullets and dashes cleaned out",
        );
        assert(
            calls.text[0].includes("Booking screen") && calls.text[0].includes("SOW.pdf, page 2"),
            "the summary is written from the stored facts with their sources",
        );
        assert((await service.summary("p1", pm))?.outOfDate === false, "a fresh summary is current");
        set(input({ healthNote: "Client is slow to reply" }));
        assert((await service.summary("p1", pm))?.outOfDate === true, "after the project changes, the saved summary is marked out of date");
        await service.generateSummary("p1", pm);
        assert(calls.text[1].includes("Last summary"), "regenerating passes the last summary so it can say what moved");
        const member = setup();
        await member.service.generateSummary("p1", { ...pm, userId: "u3", role: "member" });
        assert(!member.calls.text[0].includes("48000") && !member.calls.text[0].includes("$48,000"), "a Team Member's summary is written without the budget");
        const off = setup({ aiOn: false });
        const none = await off.service.generateSummary("p1", pm);
        assert(
            !none.ok && none.error.message.includes("switched off") && (await off.service.summary("p1", pm))?.ai.available === false,
            "with AI off the summary says so and nothing is saved",
        );
    }

    /* ----------------------------- M05.07 Assistant ----------------------------- */
    {
        const brief = buildBrief(input());
        const req = brief.facts.find((f) => f.text.includes("book a class"))!;
        const { service, store } = setup({ answer: { answer: "Members book classes from their phone.", found: true, sources: [req.id] } });
        const r = await service.ask("p1", pm, "What can members do?");
        assert(
            r.ok && r.data.answer.sources[0]?.source === "SOW.pdf, page 2" && r.data.answer.sources[0]?.link === "/projects/p1/documents/d1",
            "an answer names its source with a link to it",
        );
        assert((await service.thread("p1", pm)).messages.length === 2, "the conversation is kept for the person");
        assert((await service.thread("p1", { ...pm, userId: "u9" })).messages.length === 0, "another person doesn't see it");

        const unsourced = setup({ answer: { answer: "Probably in March.", found: true, sources: [] } });
        const u = await unsourced.service.ask("p1", pm, "When does the gym open?");
        assert(
            u.ok && u.data.answer.content === "I couldn't find that in this project." && u.data.answer.sources.length === 0,
            "an answer without a project source is replaced by 'I couldn't find that in this project'",
        );

        const made = setup({ answer: { answer: "x", found: true, sources: ["S999"] } });
        const m = await made.service.ask("p1", pm, "Anything?");
        assert(m.ok && m.data.answer.sources.length === 0 && m.data.answer.content.startsWith("I couldn't"), "a made up source id is never shown");

        const off = setup({ aiOn: false });
        const s = await off.service.ask("p1", pm, "Is payment processing included?");
        assert(
            s.ok && s.data.answer.fallback && s.data.answer.content.includes("Payment processing") && s.data.answer.sources.length > 0,
            "with AI off the assistant searches the project and shows matching records",
        );
        await service.clear("p1", pm);
        assert((await store.messages("p1", "u1", "2000-01-01")).length === 0, "Clear empties the person's conversation");
        const empty = await service.ask("p1", pm, "   ");
        assert(!empty.ok, "an empty question isn't sent");
    }

    /* ----------------------------- M05.08 Next steps ----------------------------- */
    {
        const cands = stepCandidates(input({ approved: false, outstanding: [{ code: "no_owner", text: "1 task has no owner.", itemIds: ["m1"] }] }));
        assert(
            cands.some((c) => c.key === "gaps") && cands.some((c) => c.key === "owners") && cands.some((c) => c.key === "approve"),
            "rules find blocking gaps, unowned tasks and an unapproved plan",
        );

        const { service, calls } = setup({
            answer: {
                steps: [
                    { candidate: "C1", reason: "Hosting is undecided, so the build can't start." },
                    { candidate: "C7", reason: "made up" },
                ],
            },
        });
        const before = await service.nextSteps("p1", pm);
        assert(calls.features.length === 0 && before!.steps.length > 0 && !before!.byAi, "without a refresh, next steps come from the rules and no AI runs");
        const done = await service.refreshSteps("p1", pm);
        assert(
            done.ok &&
                done.data.byAi &&
                done.data.steps.length === 1 &&
                done.data.steps[0].reason.startsWith("Hosting") &&
                done.data.steps[0].href === "/projects/p1/documents?tab=gaps",
            "AI picks from the candidates only; an unknown pick is dropped; Do it links to the right screen",
        );
        await service.dismissStep("p1", pm, "gaps");
        assert(
            (await service.nextSteps("p1", pm))!.steps.every((s) => s.key !== "gaps"),
            "a dismissed step stays hidden while the situation is the same",
        );

        const off = setup({ aiOn: false });
        const r = await off.service.refreshSteps("p1", pm);
        const v = await off.service.nextSteps("p1", pm);
        assert(!r.ok && v!.steps.length > 0 && v!.ai.available === false, "with AI off, next steps still show from the rules and say AI is off");
    }
})();
