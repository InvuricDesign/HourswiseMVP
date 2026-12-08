/**
 * Spec D Part 4: reports (M15.01 to M15.04). The database side (frozen shared reports, drafts private to the PM,
 * the portal) is checked in supabase/checks/20261221090000_reports.sql.
 */
import {
    type ReportFacts,
    type ReportTemplate,
    buildSections,
    checkNarrative,
    defaultPeriod,
    normaliseSections,
    openProblems,
    shareBlock,
    verifyProblems,
} from "../domain/reports";
import type { ReportRecord, ReportRepository } from "../ports";
import { ok } from "../result";
import { reportPdf } from "./report-pdf";
import { ReportService } from "./report-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const period = { start: "2026-12-01", end: "2026-12-07" };
const facts: ReportFacts = {
    asOf: "2026-12-07T10:00:00Z",
    today: "2026-12-07",
    health: { level: "at_risk", reasons: ["Design is 3 days behind", "Budget is 80% used"], planned: 60, actual: 45, forecastEnd: "2027-02-10" },
    items: [
        { id: "m1", type: "milestone", title: "Design sign off", startDate: "2026-12-05", endDate: "2026-12-05", status: "done", clientVisible: true },
        { id: "m2", type: "milestone", title: "Beta", startDate: "2027-01-10", endDate: "2027-01-10", status: "not_started", clientVisible: true },
        { id: "d1", type: "deliverable", title: "Marketing website", startDate: "2026-11-20", endDate: "2026-12-06", status: "done", clientVisible: true },
        { id: "t1", type: "task", title: "Fix the login bug in staging", startDate: "2026-12-01", endDate: "2026-12-03", status: "done", clientVisible: false },
        {
            id: "d2",
            type: "deliverable",
            title: "Internal admin tool",
            startDate: "2026-12-08",
            endDate: "2026-12-20",
            status: "not_started",
            clientVisible: false,
        },
    ],
    doneInPeriod: ["m1", "d1", "t1"],
    risks: [
        {
            id: "r1",
            type: "risk",
            title: "Lead developer may resign",
            rating: "high",
            clientVisible: false,
            waitingOnClient: false,
            openedAt: "2026-12-02T00:00:00Z",
        },
        {
            id: "r2",
            type: "blocker",
            title: "Waiting for brand assets",
            rating: "medium",
            clientVisible: true,
            waitingOnClient: true,
            openedAt: "2026-12-03T00:00:00Z",
        },
    ],
    changes: [
        { number: 3, title: "Internal: rework the estimate", clientSummary: null, status: "assessed", sharedWithClient: false, at: "2026-12-04T00:00:00Z" },
        { number: 4, title: "Add Apple Pay", clientSummary: "Adds Apple Pay to checkout.", status: "sent", sharedWithClient: true, at: "2026-12-05T00:00:00Z" },
    ],
    clientActions: [{ title: "Send brand assets", owner: "Charito", dueDate: "2026-12-04", status: "open" }],
    decisions: [
        { title: "Use Stripe", occurredOn: "2026-12-02", clientVisible: true },
        { title: "Move Arjun to the app team", occurredOn: "2026-12-03", clientVisible: false },
    ],
    quality: [
        { itemId: "d1", title: "Marketing website", line: "18 of 20 passed, 2 defects open", blocking: 1 },
        { itemId: "d2", title: "Internal admin tool", line: "Not tested yet, 0 defects open", blocking: 0 },
    ],
    missedCheckIns: 2,
    staleItems: 1,
};
const all = normaliseSections([
    { key: "status" },
    { key: "progress" },
    { key: "milestones" },
    { key: "work" },
    { key: "risks" },
    { key: "changes" },
    { key: "client_actions" },
    { key: "decisions" },
    { key: "quality" },
]);
const text = (s: ReturnType<typeof buildSections>) => JSON.stringify(s);

/* ------------------------------ M15.01 ------------------------------ */

const client = buildSections(all, facts, "client", period);
const internal = buildSections(all, facts, "internal", period);
assert(
    !text(client).includes("Lead developer may resign") && text(internal).includes("Lead developer may resign"),
    "M15.01 AC: internal risks are absent from a client report",
);
assert(!/budget/i.test(text(client)), "M15.01 AC: budget is absent from a client report");
assert(
    !text(client).includes("Fix the login bug") && text(internal).includes("Fix the login bug"),
    "M15.01 AC: task level detail is absent from a client report",
);
assert(!text(client).includes("Internal admin tool"), "client reports use client visible plan items only");
assert(
    !text(client).includes("rework the estimate") && text(client).includes("Adds Apple Pay to checkout."),
    "client reports show changes shared with the client, in client words",
);
assert(!text(client).includes("Move Arjun") && text(client).includes("Use Stripe"), "client reports show client visible decisions only");
assert(text(client).includes("waiting on your team"), "a client sees blockers waiting on their team");
assert(
    client.every((s) => s.asOf === facts.asOf),
    "M15.01 rule: every section shows its as of time",
);
const progress = internal.find((s) => s.key === "progress")!;
assert(progress.chart?.planned === 60 && progress.chart?.actual === 45, "progress against plan carries the chart numbers");
assert(
    buildSections(
        normaliseSections([
            { key: "status", on: true },
            { key: "risks", on: false },
        ]),
        facts,
        "internal",
        period,
    )
        .map((s) => s.key)
        .join() === "status",
    "M15.02: sections switched off are left out",
);
assert(
    defaultPeriod("weekly_client", "2026-12-14", "2026-12-07").start === "2026-12-08",
    "M15.01: the default period starts after the last report of that template",
);
assert(defaultPeriod("monthly_steering", "2026-12-31", null).start === "2026-12-01", "a first monthly report covers the last 30 days");

/* ------------------------------ M15.03 ------------------------------ */

const withAi = { summaryAi: false, sections: client.map((s) => (s.key === "status" ? { ...s, narrative: "Going well.", narrativeAi: true } : s)) };
let problems = verifyProblems(withAi, client, facts);
assert(
    problems.some((p) => p.kind === "stale") && problems.some((p) => p.kind === "missed") && problems.some((p) => p.kind === "ai" && !p.acceptable),
    "M15.03: Verify lists stale data, missed check-ins and unreviewed AI text",
);
assert(!!shareBlock("client", "2026-12-07T11:00:00Z", openProblems(problems, [])), "M15.03 AC: an unreviewed AI paragraph in a client report blocks Share");
const changedFacts = { ...facts, risks: facts.risks.slice(1), clientActions: [] };
problems = verifyProblems({ summaryAi: false, sections: client }, buildSections(all, changedFacts, "client", period), facts);
assert(
    problems.some((p) => p.kind === "changed" && p.section === "client_actions"),
    "M15.03: items changed since generated are listed, with Refresh",
);
const accepted = problems.filter((p) => p.acceptable).map((p) => p.key);
assert(openProblems(problems, accepted).length === 0, "the PM accepts each acceptable problem, then may mark verified");
assert(!!shareBlock("client", null, []) && !shareBlock("internal", null, []), "M15.03 rule: client reports must be verified; internal ones can go unverified");

const n = checkNarrative(
    {
        summary: " Good week. ",
        sections: [
            { key: "status", text: "On track." },
            { key: "budget", text: "Money!" },
            { key: "status", text: "dup" },
        ],
    },
    ["status", "risks"],
);
assert(
    n.summary === "Good week." && n.sections.status === "On track." && Object.keys(n.sections).length === 1,
    "AI paragraphs are kept only for sections in the report",
);

/* ------------------------------ The service ------------------------------ */

class MemoryReports implements Partial<ReportRepository> {
    rows: ReportRecord[] = [];
    shares: string[] = [];
    template: ReportTemplate = {
        id: "tpl",
        projectId: null,
        key: "weekly_client",
        name: "Weekly client status",
        audience: "client",
        sections: all,
        intro: null,
        showLogo: true,
        sourceId: null,
    };
    async seedTemplates() {}
    async templates() {
        return [this.template];
    }
    async create(_c: string, userId: string, r: Parameters<ReportRepository["create"]>[2]) {
        const id = `rep${this.rows.length + 1}`;
        this.rows.push({
            ...r,
            id,
            status: "draft",
            accepted: [],
            verifiedAt: null,
            verifiedBy: null,
            sharedAt: null,
            sharedBy: null,
            recipients: [],
            createdBy: userId,
            createdAt: new Date().toISOString(),
            generatedAt: new Date().toISOString(),
        });
        return ok({ id });
    }
    async get(id: string) {
        return this.rows.find((r) => r.id === id) ?? null;
    }
    async list() {
        return this.rows;
    }
    async update(id: string, patch: Parameters<ReportRepository["update"]>[1]) {
        Object.assign(
            this.rows.find((r) => r.id === id)!,
            patch,
        );
        return ok(null);
    }
    async share(id: string, _p: string, _c: string, userId: string, recipients: ReportRecord["recipients"]) {
        Object.assign(
            this.rows.find((r) => r.id === id)!,
            { status: "shared", sharedAt: new Date().toISOString(), sharedBy: userId, recipients },
        );
        this.shares.push(...recipients.filter((r) => r.userId).map((r) => r.userId!));
        return ok(null);
    }
    async lastEnd() {
        return null;
    }
    async facts() {
        const { asOf: _a, today: _t, health: _h, quality: _q, staleItems: _s, ...raw } = facts;
        return raw;
    }
}

(async () => {
    const repo = new MemoryReports();
    const notified: string[][] = [];
    const mailed: { to: string; attachments?: { contentType: string }[] }[] = [];
    let aiOut: unknown = { summary: "A steady week.", sections: [{ key: "status", text: "At risk because of brand assets." }] };
    const service = new ReportService(
        repo as unknown as ReportRepository,
        { askJSON: async () => ({ ok: true, data: aiOut, model: "test" }), status: async () => ({ available: true }) } as never,
        { notify: async (_f, e) => void notified.push(e.recipients) },
        { kind: "log", send: async (e) => (mailed.push(e), ok({ providerId: null })) },
        { recordEvent: async () => undefined } as never,
        {
            project: async () => ({ id: "p1", name: "Flick Connect", archivedAt: null }),
            canManage: async () => true,
            liveFacts: async () => ({ health: facts.health, quality: facts.quality, staleItems: 0 }),
            people: async () => ({
                members: [{ userId: "u-arjun", name: "Arjun", email: "a@x" }],
                clients: [{ userId: "c-paul", name: "Paul", email: "p@x" }],
                externals: [{ id: "e1", name: "Board member", email: "b@x" }],
            }),
        },
    );
    const ctx = {
        user: { id: "u-pm", email: "pm@x", fullName: "Priya" },
        company: { id: "co", name: "Invuric", role: "admin", timezone: null, settings: {} },
    } as never;

    const created = await service.create(ctx, "p1", { templateId: "tpl", ...period });
    assert(
        created.ok && repo.rows[0].audience === "client" && !JSON.stringify(repo.rows[0].sections).includes("Lead developer"),
        "generate a Weekly client status from data",
    );
    const id = repo.rows[0].id;
    await service.draftNarrative(ctx, id);
    assert(repo.rows[0].summaryAi && repo.rows[0].sections[0].narrativeAi, "Draft narrative fills paragraphs, marked AI drafted");
    let shared = await service.share(ctx, id, { memberIds: ["u-arjun"], clientIds: ["c-paul"], externalIds: [] });
    assert(!shared.ok && shared.error.message.includes("AI drafted"), "M15.03 AC: sharing is blocked until AI text is reviewed");
    await service.keepAi(ctx, id, "summary");
    await service.editText(ctx, id, "status", "We are waiting on brand assets.");
    assert(!repo.rows[0].summaryAi && !repo.rows[0].sections[0].narrativeAi, "keeping or editing AI text counts as reviewed");
    shared = await service.share(ctx, id, { memberIds: ["u-arjun"], clientIds: ["c-paul"], externalIds: [] });
    assert(!shared.ok && shared.error.message.includes("verified"), "a client report must be marked verified before sharing");
    const notYet = await service.verify(ctx, id);
    assert(!notYet.ok && notYet.error.message.includes("missed"), "Mark verified waits until missed check-ins are accepted");
    const view = await service.view(ctx, id);
    for (const p of view!.problems.filter((x) => x.acceptable)) await service.accept(ctx, id, p.key);
    const v = await service.verify(ctx, id);
    assert(v.ok && !!repo.rows[0].verifiedAt, "Mark verified when nothing is open");
    shared = await service.share(ctx, id, { memberIds: ["u-arjun"], clientIds: ["c-paul"], externalIds: ["e1"] });
    assert(shared.ok && repo.rows[0].status === "shared" && repo.shares.includes("c-paul"), "M15.04 AC: Paul sees it in the portal");
    assert(notified.some((r) => r.includes("c-paul")) && notified.some((r) => r.includes("u-arjun")), "M15.04 AC: Paul and members get an email");
    assert(
        mailed.length === 1 && mailed[0].to === "b@x" && mailed[0].attachments?.[0].contentType === "application/pdf",
        "M15.04 AC: the external contact receives a PDF",
    );
    const edit = await service.editText(ctx, id, "summary", "changed");
    assert(!edit.ok, "M15.04: a shared report is frozen");
    const next = await service.newVersion(ctx, id);
    assert(next.ok && repo.rows[1].version === 2 && repo.rows[1].status === "draft" && repo.rows[1].parentId === id, "later edits make a new version");

    repo.template = { ...repo.template, id: "tpl2", key: "weekly_internal", name: "Weekly internal status", audience: "internal" };
    const internalReport = await service.create(ctx, "p1", { templateId: "tpl2", ...period });
    const toClient = await service.share(ctx, internalReport.ok ? internalReport.data.id : "", { memberIds: [], clientIds: ["c-paul"], externalIds: [] });
    assert(!toClient.ok, "internal reports go to project members only");
    const unverified = await service.share(ctx, internalReport.ok ? internalReport.data.id : "", { memberIds: ["u-arjun"], clientIds: [], externalIds: [] });
    assert(unverified.ok, "an internal report can be shared unverified");

    const draftId = repo.rows[1].id;
    await service.addInsight(ctx, draftId, { key: "scope_growth", title: "Scope growth", lines: [{ text: "Scope growth: 2 changes applied." }] });
    await service.addInsight(ctx, draftId, { key: "scope_growth", title: "Scope growth", lines: [{ text: "Scope growth: 3 changes applied." }] });
    let ins = repo.rows[1].sections.find((x) => x.key === "insights");
    assert(ins?.lines.length === 1 && ins.lines[0].text.includes("3 changes"), "M15.05: Add to report puts the insight in; adding it again updates it");
    await service.refresh(ctx, draftId);
    ins = repo.rows[1].sections.find((x) => x.key === "insights");
    assert(!!ins, "Refresh keeps the insights the PM added");
    aiOut = { sections: [] };
    repo.template = { ...repo.template, id: "tpl3" };
    const third = await service.create(ctx, "p1", { templateId: "tpl3", ...period });
    const empty = await service.draftNarrative(ctx, third.ok ? third.data.id : "");
    assert(!empty.ok && empty.error.message.includes("yourself"), "AI fallback: the PM writes their own paragraphs");

    const pdf = await reportPdf({
        workspace: "Invuric",
        project: "Flick Connect",
        title: "Weekly client status",
        periodStart: period.start,
        periodEnd: period.end,
        sharedAt: null,
        verified: true,
        audience: "client",
        intro: "Hello — “quoted”",
        summary: "A steady week.",
        sections: client,
    });
    assert(Buffer.from(pdf.slice(0, 5)).toString() === "%PDF-" && pdf.length > 1000, "the PDF builds, with unusual characters made safe");

    console.log(failed ? `${failed} report check(s) failed` : "all report checks passed");
})();
