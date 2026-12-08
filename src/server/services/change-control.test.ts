/**
 * Spec C Part 5: change control (M11) and the AI risk scan (M10.05). The database side is checked in
 * supabase/checks/20261217090000_change_control.sql.
 */
import { MemoryPlanRepository } from "../adapters/memory/plan-repository";
import {
    type ChangeOp,
    agreedText,
    approvalRule,
    changeLogCsv,
    crCode,
    draftClientSummary,
    nextSteps,
    personalChanges,
    personalLines,
    possibleDuplicate,
    previewChange,
    sendKinds,
} from "../domain/change";
import type { CompanyRecord } from "../domain/company";
import { WorkCalendar, normaliseItem } from "../domain/plan";
import type { ProjectRecord } from "../domain/project";
import { checkScan, enoughHistory, scanFacts, suggestionSignature } from "../domain/risk-scan";
import type { AuthUser } from "../domain/user";
import type { ChangeCost, ChangeRepository, ChangeRequestRecord, NewChangeRequest, RiskScanRecord, RiskScanRepository } from "../ports";
import { fail, ok } from "../result";
import { ChangeService } from "./change-service";
import { PlanService } from "./plan-service";
import { RiskScanService } from "./risk-scan-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const cal = new WorkCalendar();
const PM = "11111111-1111-4111-8111-111111111111";
const PRIYA = "22222222-2222-4222-8222-222222222222";
const PAUL = "33333333-3333-4333-8333-333333333333";
const ROHAN = "44444444-4444-4444-8444-444444444444";
const CHARITO = "55555555-5555-4555-8555-555555555555";
const PH = "aaaaaaaa-0000-4000-8000-000000000001";
const A = "aaaaaaaa-0000-4000-8000-000000000002";
const B = "aaaaaaaa-0000-4000-8000-000000000003";
const M = "aaaaaaaa-0000-4000-8000-000000000004";
const C = "aaaaaaaa-0000-4000-8000-000000000005";

const user: AuthUser = { id: PM, email: "pm@acme.test", fullName: "Ankit", emailVerified: true };
const company = { id: "c1", name: "Acme", role: "admin", settings: {}, timezone: "UTC" } as unknown as CompanyRecord;
const ctx = { user, company };

/** Design (Mon 4 Jan to Fri 8 Jan) then Build (11 to 15 Jan), both Priya's, then Go live on Mon 18 Jan. */
const basePlan = () => ({
    items: [
        normaliseItem({ id: PH, type: "phase", title: "Delivery" }),
        normaliseItem({ id: A, type: "task", title: "Design", parentId: PH, startDate: "2027-01-04", endDate: "2027-01-08", ownerId: PRIYA }),
        normaliseItem({ id: B, type: "task", title: "Build", parentId: PH, startDate: "2027-01-11", endDate: "2027-01-15", ownerId: PRIYA }),
        normaliseItem({ id: M, type: "milestone", title: "Go live", parentId: PH, startDate: "2027-01-18", endDate: "2027-01-18" }),
        normaliseItem({ id: C, type: "task", title: "Content", parentId: PH, startDate: "2027-01-04", endDate: "2027-01-06", ownerId: ROHAN }),
    ],
    dependencies: [
        { id: "d1", predecessorId: A, successorId: B, lagDays: 0 },
        { id: "d2", predecessorId: B, successorId: M, lagDays: 0 },
    ],
});
const insertTesting: ChangeOp = {
    op: "add",
    key: "testing",
    type: "task",
    parentId: PH,
    title: "Payment testing",
    startDate: "2027-01-11",
    endDate: "2027-01-15",
    ownerId: null,
    effortHours: 40,
    after: [A],
    before: [B],
    requirementIds: [],
};

/* ------------------------------------ Domain ------------------------------------ */

{
    const p = previewChange(basePlan(), [insertTesting], cal);
    assert(p.endDays === 5, "M11.02 AC: a preview adding 5 working days of tasks on the critical path reads +5 working days");
    assert(
        p.milestones.length === 1 && p.milestones[0].title === "Go live" && p.milestones[0].to === "2027-01-25",
        "the milestone effect is worked out from the preview: Go live moves to 25 Jan",
    );
    assert(
        p.knockOn.some((k) => k.id === B && k.startDate === "2027-01-18"),
        "work waiting on the new task is pushed later in the preview",
    );
    assert(p.lines.includes("New task: Payment testing") && p.lines.includes("Plan end: +5 working days"), "the preview says what changes in plain words");
    const live = basePlan();
    previewChange(live, [insertTesting, { op: "remove", itemId: C }], cal);
    assert(live.items.length === 5 && live.items.find((i) => i.id === B)!.startDate === "2027-01-11", "the preview never touches the plan it was given");
    const stale = previewChange(
        basePlan(),
        [{ op: "move", itemId: "aaaaaaaa-0000-4000-8000-0000000000ff", startDate: "2027-02-01", endDate: "2027-02-02" }],
        cal,
    );
    assert(stale.problems.length === 1, "a change naming an item that is gone is flagged before it can be applied");
    const removed = previewChange(basePlan(), [{ op: "remove", itemId: PH }], cal);
    assert(
        removed.removed.length === 5 && removed.lines.length === 1 && removed.lines[0] === "Removed phase: Delivery",
        "removing a phase takes its items and is said once",
    );
}
{
    assert(
        approvalRule("change_request") === "required" && approvalRule("pm_decides") === "offered" && approvalRule("inform_only") === "acknowledge",
        "Ankit 8 Dec: Always through a change request requires approval, PM decides offers it, Inform only acknowledges",
    );
    assert(
        sendKinds("required").join() === "approve" && sendKinds("acknowledge").join() === "acknowledge" && sendKinds("offered").length === 2,
        "the send step offers what the rule allows",
    );
    const ackRequired = nextSteps({ status: "acknowledged", ready: true }, "required");
    assert(
        !ackRequired.apply && ackRequired.applyNow,
        "where approval is required, an acknowledgement isn't enough to apply (Apply now still records an agreement made elsewhere)",
    );
    assert(nextSteps({ status: "acknowledged", ready: true }, "offered").apply, "where approval is offered, an acknowledged change can be applied");
    const refused = nextSteps({ status: "client_rejected", ready: true }, "offered");
    assert(!refused.apply && !refused.applyNow && refused.revise, "M11.05: a change the client rejected can't be applied until it is revised");
    assert(nextSteps({ status: "captured", ready: true }, "required").applyNow, "M11.05: Apply now is available on any captured request");
}
{
    const others = [
        { id: "x", number: 4, status: "assessed" as const, affected: [B] },
        { id: "y", number: 2, status: "applied" as const, affected: [A] },
    ];
    assert(possibleDuplicate("me", [B, M], others) === 4, 'M11.01: a request touching the same items as an open one shows "This may duplicate CR-04"');
    assert(possibleDuplicate("me", [A], others) === null, "an applied request is not a duplicate");
    assert(crCode(4) === "CR-04" && crCode(12) === "CR-12", "requests are numbered CR-01, CR-02");
}
{
    const p = previewChange(basePlan(), [insertTesting], cal);
    const withCost = draftClientSummary({
        title: "Add payment testing",
        description: null,
        reason: "PCI review",
        preview: p,
        cost: { amount: 1200, currency: "USD" },
    });
    const without = draftClientSummary({ title: "Add payment testing", description: null, reason: "PCI review", preview: p, cost: null });
    assert(
        withCost.includes("Go live: 25 Jan (was 18 Jan)") && withCost.includes("+USD 1,200"),
        "the client summary gives the new dates, and the cost when the PM shows it",
    );
    assert(!without.includes("Cost"), "the cost is left out unless the PM chooses to show it (M11.04)");
}
{
    assert(
        agreedText({ mode: "outside", by: null, byName: "Paul", how: "call", on: "2026-12-08", attachmentPath: null, attachmentName: null }) ===
            "Agreed outside Hourswise: call, 8 Dec, with Paul",
        'M11.05 AC: Apply now with a call on 8 December reads "Agreed outside Hourswise: call, 8 Dec, with Paul"',
    );
    assert(
        agreedText({ mode: "approved", by: PAUL, byName: null, on: "2026-12-08", version: 2 }, new Map([[PAUL, "Paul"]])) ===
            "Approved by Paul, 8 Dec (version 2)",
        'M11.04 AC: an approval reads "Approved by Paul" with the date and the exact version he saw',
    );
}
{
    const before = basePlan();
    const after = previewChange(
        before,
        [
            { op: "move", itemId: A, startDate: "2027-01-11", endDate: "2027-01-15" },
            { op: "move", itemId: B, startDate: "2027-01-18", endDate: "2027-01-22" },
        ],
        cal,
    ).proposed;
    const mine = personalChanges(before, after, []);
    const lines = personalLines(mine.get(PRIYA) ?? []);
    assert(
        lines.length === 2 && lines[0] === "Design: 4 Jan to 8 Jan is now 11 Jan to 15 Jan" && lines[1] === "Build: 11 Jan to 15 Jan is now 18 Jan to 22 Jan",
        "M11.06 AC: a change moving two of Priya's tasks lists those two tasks with old and new dates",
    );
    assert(!mine.has(ROHAN), "people whose work didn't change get no personal lines");
}
{
    const rows = [1, 2, 3].map((n) => ({
        code: crCode(n),
        title: n === 2 ? "=HYPERLINK(bad)" : `Change ${n}`,
        requestedBy: "Paul",
        requestedOn: "2026-12-0" + n,
        status: "applied" as const,
        types: ["schedule" as const],
        agreed: n === 1 ? "Agreed outside Hourswise: call, 8 Dec, with Paul" : `Approved by Paul, 8 Dec (version ${n})`,
        endEffect: n,
        cost: "+USD 500",
        baselineVersion: n + 1,
    }));
    const budget = changeLogCsv(rows, true).split("\r\n");
    const team = changeLogCsv(rows, false);
    assert(
        budget.length === 4 && budget.slice(1).every((l) => l.includes("Agreed") || l.includes("Approved")) && budget[1].includes("+1 working day"),
        "M11.07 AC: three applied changes each show how they were agreed and their effect on the end date",
    );
    assert(
        budget[0].includes("Cost change") && !team.includes("Cost change") && !team.includes("USD"),
        "the cost column is there only for budget holders (Ankit, 8 Dec)",
    );
    assert(budget[2].includes("'=HYPERLINK"), "a title that looks like a formula can't run in a spreadsheet");
}

/* --------------------------------- Change service --------------------------------- */

class MemoryChanges implements ChangeRepository {
    rows: ChangeRequestRecord[] = [];
    costRows = new Map<string, ChangeCost>();
    budget = true;
    async list(projectId: string) {
        return this.rows.filter((r) => r.projectId === projectId).sort((a, b) => b.number - a.number);
    }
    async get(id: string) {
        return this.rows.find((r) => r.id === id) ?? null;
    }
    async create(companyId: string, userId: string, input: NewChangeRequest) {
        const number = this.rows.length + 1;
        const rec: ChangeRequestRecord = {
            ...input,
            id: `cr${number}`,
            companyId,
            number,
            status: "captured",
            decidedBy: null,
            decidedAt: null,
            decisionReason: null,
            deferUntil: null,
            version: 1,
            sendKind: null,
            sentVersion: null,
            sentAt: null,
            sentBy: null,
            recipients: [],
            dueOn: null,
            showCost: false,
            clientSummary: null,
            response: null,
            responseBy: null,
            responseVersion: null,
            responseAt: null,
            responseReason: null,
            appliedAt: null,
            appliedBy: null,
            baselineVersion: null,
            agreed: null,
            createdItemIds: [],
            broadcastAt: null,
            attachments: [],
            createdBy: userId,
            createdAt: new Date().toISOString(),
        };
        this.rows.push(rec);
        return ok({ id: rec.id, number });
    }
    async update(id: string, patch: Partial<ChangeRequestRecord>) {
        const i = this.rows.findIndex((r) => r.id === id);
        if (i < 0) return fail("not_found", "gone");
        this.rows[i] = { ...this.rows[i], ...patch };
        return ok(null);
    }
    async remove(id: string) {
        this.rows = this.rows.filter((r) => r.id !== id);
        return ok(null);
    }
    async costs() {
        return this.budget ? new Map(this.costRows) : new Map<string, ChangeCost>();
    }
    async setCost(_p: string, _c: string, id: string, _u: string, cost: ChangeCost | null) {
        if (cost) this.costRows.set(id, cost);
        else this.costRows.delete(id);
        return ok(null);
    }
    async deferredDue(projectIds: string[], today: string) {
        return this.rows
            .filter((r) => projectIds.includes(r.projectId) && r.status === "deferred" && r.deferUntil! <= today)
            .map((r) => ({ id: r.id, projectId: r.projectId, number: r.number, title: r.title, deferUntil: r.deferUntil! }));
    }
}

async function changeSetup(policy: ProjectRecord["planChanges"] = "pm_decides", canSeeBudget = true) {
    const plans = new MemoryPlanRepository();
    const base = basePlan();
    plans.items = base.items;
    plans.deps = base.dependencies;
    plans.owners = [
        { userId: PM, name: "Ankit", email: "pm@acme.test", role: "pm" },
        { userId: PRIYA, name: "Priya", email: "priya@acme.test", role: "member" },
        { userId: ROHAN, name: "Rohan", email: "rohan@acme.test", role: "member" },
    ];
    await plans.saveBaseline("p1", "approval", await plans.load());
    const project = {
        id: "p1",
        companyId: "c1",
        name: "Flick",
        kind: "client",
        planChanges: policy,
        canSeeBudget,
        budgetCurrency: "USD",
        archivedAt: null,
    } as unknown as ProjectRecord;
    const projects = { findById: async () => project, setStatus: async () => ok(null) };
    const notified: { type: string; recipients: string[]; body?: string | null }[] = [];
    const notifications = { notify: async (_s: unknown, e: { type: string; recipients: string[]; body?: string | null }) => notified.push(e) };
    const decisions: string[] = [];
    const recorder = {
        recordAppliedChange: async (_c: unknown, _p: string, d: { changeRequest?: { code: string; agreed: string } }) =>
            void decisions.push(`${d.changeRequest?.code}: ${d.changeRequest?.agreed}`),
    };
    const history = { recordEvent: async () => undefined, recordPatch: async () => undefined };
    const planService = new PlanService(
        plans,
        projects as never,
        { summaryFor: async () => ({ parts: [], documents: [], chosenNotProject: false, readings: [] }) } as never,
        { status: async () => ({ available: true }) } as never,
        history as never,
        notifications,
        { audience: async () => [PAUL] },
    );
    const repo = new MemoryChanges();
    repo.budget = canSeeBudget;
    const members = [
        { userId: PM, name: "Ankit", email: "pm@acme.test", role: "pm" as const, active: true },
        { userId: PRIYA, name: "Priya", email: "priya@acme.test", role: "member" as const, active: true },
        { userId: ROHAN, name: "Rohan", email: "rohan@acme.test", role: "member" as const, active: true },
        { userId: PAUL, name: "Paul", email: "paul@flick.test", role: "client" as const, active: true, approver: true },
        { userId: CHARITO, name: "Charito", email: "charito@flick.test", role: "client" as const, active: true, approver: false },
    ];
    const added: string[] = [];
    const service = new ChangeService(
        repo,
        plans,
        planService,
        projects,
        { team: async () => ({ members }) },
        { names: async (ids: string[]) => new Map(ids.map((i) => [i, members.find((m) => m.userId === i)?.name ?? "Someone"])) },
        { summaryFor: async () => ({ parts: [] }) },
        { addRequirements: async (_p: string, _c: string, _u: string, reqs: { statement: string }[]) => (added.push(...reqs.map((r) => r.statement)), ok([])) },
        recorder,
        { upload: async () => fail("x", "no"), signedUrl: async () => fail("x", "no") },
        { status: async () => ({ available: true }) } as never,
        notifications as never,
        history,
    );
    return { plans, repo, service, notified, decisions, added };
}

const capture = (service: ChangeService, ops: ChangeOp[]) =>
    service.capture(
        ctx,
        "p1",
        {
            title: "Add payment testing",
            description: "The client wants PCI testing before go live.",
            requestedByUser: PAUL,
            requestedByName: null,
            requestedOn: "2026-12-08",
            reason: "PCI review",
            types: ["scope", "schedule"],
            source: "manual",
            sourceDocumentId: null,
            sourceLogEntryId: null,
            itemIds: [],
            requirementIds: [],
        },
        ops,
    );

async function main() {
    {
        const { plans, repo, service, decisions, added } = await changeSetup();
        const c = await capture(service, [insertTesting]);
        assert(c.ok && c.data.number === 1 && repo.rows[0].endEffectDays === 5, "a captured request stores its effect on the end date (+5)");
        const id = c.ok ? c.data.id : "";
        await service.saveImpact(ctx, id, { ...repo.rows[0].impact, newRequirements: [{ statement: "Card payments pass PCI testing", priority: "must" }] });
        assert(repo.rows[0].status === "assessed", "saving the impact of a complete request moves it to Assessed");
        const early = await service.apply(ctx, id);
        assert(!early.ok, "a change can't be applied before it is agreed");
        assert((await service.decide(ctx, id, { decision: "proceed" })).ok && repo.rows[0].status === "proceeding", "Proceed moves it on");
        const wrongKind = await service.send(ctx, id, { kind: "approve", recipients: [PRIYA], dueOn: null, showCost: false, summary: "x" });
        assert(!wrongKind.ok, "a request is sent only to client users on the project");
        const notApprover = await service.send(ctx, id, { kind: "approve", recipients: [CHARITO], dueOn: null, showCost: false, summary: "x" });
        assert(!notApprover.ok && notApprover.error.code === "not_approver", "M03.05.S1: a client user without Approver can't be asked to approve");
        assert(
            (await service.send(ctx, id, { kind: "approve", recipients: [PAUL], dueOn: "2026-12-15", showCost: false, summary: "Please approve" })).ok,
            "Send to client records version 1",
        );
        // The portal answer (Spec D) writes these through respond_change_request.
        await repo.update(id, { status: "approved", response: "approved", responseBy: PAUL, responseVersion: 1, responseAt: "2026-12-08T10:00:00Z" });
        const applied = await service.apply(ctx, id);
        const cr = repo.rows[0];
        assert(
            applied.ok && applied.data.version === 2 && plans.saved.length === 2 && plans.saved[0].version === 1 && plans.saved[1].kind === "change_request",
            "M11.05 AC: an approved change, when applied, makes baseline v2 and keeps v1",
        );
        assert(
            (plans.saved[1].record as { changeRequestId?: string }).changeRequestId === id && cr.status === "applied" && cr.baselineVersion === 2,
            "baseline v2 is linked to the change request",
        );
        assert(
            plans.items.some((i) => i.title === "Payment testing") && plans.items.find((i) => i.id === B)!.startDate === "2027-01-18",
            "the previewed changes are made, with the work waiting on them moved",
        );
        assert(decisions[0] === "CR-01: Approved by Paul, 8 Dec (version 1)", "a Decision entry is logged saying how it was agreed");
        assert(added[0] === "Card payments pass PCI testing", "the requirements list is updated");
        assert(cr.createdItemIds.length === 1, "the request remembers its new tasks for progress");
        const again = await service.apply(ctx, id);
        assert(!again.ok, "an applied change can't be applied twice");
    }
    {
        const { repo, service, notified } = await changeSetup();
        const c = await capture(service, [
            { op: "move", itemId: A, startDate: "2027-01-11", endDate: "2027-01-15" },
            { op: "move", itemId: B, startDate: "2027-01-18", endDate: "2027-01-22" },
        ]);
        const id = c.ok ? c.data.id : "";
        const r = await service.applyNow(ctx, id, { agreedByUser: null, agreedByName: "Paul", agreedHow: "call", agreedOn: "2026-12-08" }, null);
        assert(r.ok, "Apply now applies a captured request with who, how and when");
        const log = await service.log(company, "p1");
        assert(
            log?.rows[0].agreed === "Agreed outside Hourswise: call, 8 Dec, with Paul",
            "M11.05 AC: the Change Log shows how it was agreed outside Hourswise",
        );
        const draft = await service.broadcastDraft(ctx, id);
        assert(draft.ok && draft.data.recipients.find((p) => p.userId === PRIYA)!.selected, "Broadcast preselects the owners of affected work");
        const sent = await service.broadcast(ctx, id, { recipients: [PRIYA, ROHAN], message: "The plan moved." });
        const priya = notified.find((n) => n.type === "change_broadcast" && n.recipients[0] === PRIYA);
        const rohan = notified.find((n) => n.type === "change_broadcast" && n.recipients[0] === ROHAN);
        assert(
            sent.ok &&
                !!priya?.body?.includes("Design: 4 Jan to 8 Jan is now 11 Jan to 15 Jan") &&
                !!priya?.body?.includes("Build: 11 Jan to 15 Jan is now 18 Jan to 22 Jan"),
            "M11.06 AC: Priya's broadcast lists her two moved tasks with old and new dates",
        );
        assert(!!rohan && !rohan.body?.includes("Your work"), "someone with no affected work gets the message without a personal list");
        assert(repo.rows[0].broadcastAt !== null, "the request records that it was broadcast");
    }
    {
        const { repo, service } = await changeSetup("change_request");
        const c = await capture(service, [insertTesting]);
        const id = c.ok ? c.data.id : "";
        await service.decide(ctx, id, { decision: "proceed" });
        const ack = await service.send(ctx, id, { kind: "acknowledge", recipients: [PAUL], dueOn: null, showCost: false, summary: "FYI" });
        assert(!ack.ok, "where approval is required, the client can't just acknowledge");
        await repo.update(id, { status: "client_rejected", response: "rejected", responseBy: PAUL, responseVersion: 1, responseReason: "Too late" });
        assert(
            !(await service.applyNow(ctx, id, { agreedByUser: PAUL, agreedByName: null, agreedHow: "email", agreedOn: "2026-12-08" }, null)).ok,
            "a change the client rejected can't be applied now",
        );
        assert(
            (await service.revise(ctx, id)).ok && repo.rows[0].version === 2 && repo.rows[0].status === "assessed",
            "Revise makes version 2 and sends it back to assessment",
        );
        const second = await capture(service, [{ op: "move", itemId: B, startDate: "2027-01-25", endDate: "2027-01-29" }]);
        assert(second.ok && second.data.duplicateOf === 1, 'a second request touching the same work says "This may duplicate CR-01"');
        assert((await service.decide(ctx, second.ok ? second.data.id : "", { decision: "defer", until: "2026-12-01", reason: null })).ok, "Defer needs a date");
        const due = await service.deferredDue(["p1"], "2026-12-08");
        assert(due.length === 1 && due[0].number === 2, "a deferred request comes back in Needs your attention on its date");
        const reject = await service.decide(ctx, id, { decision: "reject", reason: "" } as never);
        assert(!reject.ok && repo.rows[0].status === "assessed", "Reject needs a reason");
    }
    {
        const { repo, service } = await changeSetup("pm_decides", false);
        await capture(service, [insertTesting]);
        repo.costRows.set("cr1", { amount: 900, currency: "USD", note: null });
        const csv = await service.csv(company, "p1");
        assert(
            !!csv && !csv.includes("Cost change") && !csv.includes("900"),
            "someone who can't see the budget never gets the cost change in the log or its export",
        );
        assert(!(await service.setCost(ctx, "cr1", { amount: 1, currency: null, note: null })).ok, "and can't set it");
    }

    /* --------------------------------- Risk scan --------------------------------- */

    {
        const facts = scanFacts({
            projectId: "p1",
            today: "2027-01-14",
            cal,
            hasBaseline: true,
            startedOn: "2027-01-04",
            health: null,
            plan: basePlan().items.map((i) => (i.id === A ? { ...i, status: "in_progress" as const } : i)),
            critical: new Set([A, B, M]),
            stale: [{ itemId: A, kind: "stale", days: 4 }],
            register: [],
            gaps: [],
            changes: [],
            clientActions: [{ title: "Send brand assets", dueDate: "2027-01-08", overdue: true, owner: "Paul" }],
            summary: { assumptions: [], exclusions: [], openGaps: [] },
        });
        assert(
            facts.some((f) => f.text.startsWith("In Delivery, 1 of the 4 items have had no update for 4 or more working days")),
            "facts sum up stale work per phase",
        );
        assert(
            facts.some((f) => f.text.includes('"Design" is on the critical path')),
            "late critical path work is named",
        );
        assert(
            facts.some((f) => f.text.includes("Client action for Paul: Send brand assets, due 2027-01-08, overdue")),
            "overdue client actions are facts",
        );
        assert(!enoughHistory({ hasBaseline: false, startedOn: "2027-01-04", today: "2027-01-14", cal }), "no baseline: not enough history to scan");
        assert(!enoughHistory({ hasBaseline: true, startedOn: "2027-01-11", today: "2027-01-14", cal }), "a project a few days old: not enough history");
        const out = {
            risks: [
                { title: "Go live slips", reason: "Design is stale", factIds: ["F1", "F2"], likelihood: "high" as const, impact: "high" as const },
                { title: "Invented risk", reason: "x", factIds: ["F99"], likelihood: "low" as const, impact: "low" as const },
                ...Array.from({ length: 8 }, (_, n) => ({
                    title: `Risk ${n}`,
                    reason: "r",
                    factIds: [`F${(n % facts.length) + 1}`],
                    likelihood: "low" as const,
                    impact: "low" as const,
                })),
            ],
        };
        const kept = checkScan(out, facts, [{ title: "Go live slips", status: "closed" }], new Set());
        assert(kept.length <= 7 && !kept.some((k) => k.title === "Invented risk"), "at most 7 suggestions, and only ones that cite real facts");
        const sig = suggestionSignature([facts[0].text, facts[1].text]);
        assert(!checkScan(out, facts, [], new Set([sig])).some((k) => k.title === "Go live slips"), "a suggestion dismissed on the same facts is left out");
        assert(
            !checkScan(out, facts, [{ title: "Go live slips!", status: "open" }], new Set()).some((k) => k.title === "Go live slips"),
            "a risk already open in the register is not suggested",
        );
    }
    {
        const scans = new (class implements RiskScanRepository {
            rows: RiskScanRecord[] = [];
            gone = new Set<string>();
            async latest() {
                return this.rows.at(-1) ?? null;
            }
            async save(_c: string, _u: string, _p: string, s: Omit<RiskScanRecord, "id" | "createdAt">) {
                this.rows.push({ ...s, id: `s${this.rows.length + 1}`, createdAt: new Date().toISOString() });
                return ok({ id: `s${this.rows.length}` });
            }
            async updateSuggestions(id: string, suggestions: RiskScanRecord["suggestions"]) {
                this.rows = this.rows.map((r) => (r.id === id ? { ...r, suggestions } : r));
                return ok(null);
            }
            async dismissed() {
                return new Set(this.gone);
            }
            async dismiss(_p: string, _c: string, _u: string, d: { signature: string }) {
                this.gone.add(d.signature);
                return ok(null);
            }
        })();
        const plan = {
            items: [
                normaliseItem({ id: PH, type: "phase", title: "Design" }),
                normaliseItem({
                    id: A,
                    type: "task",
                    title: "Wireframes",
                    parentId: PH,
                    startDate: "2026-11-02",
                    endDate: "2026-11-13",
                    status: "in_progress",
                }),
            ],
            dependencies: [],
        };
        let aiCalls = 0;
        const raised: string[] = [];
        const service = new RiskScanService(
            scans,
            { load: async () => plan, canApprove: async () => true, baselines: async () => [{ version: 1, approvedAt: "2026-11-01T00:00:00Z" }] as never },
            { findById: async () => ({ id: "p1", startDate: "2026-11-02", healthSettings: null }) as unknown as ProjectRecord },
            {
                forProject: async () =>
                    ({ level: "at_risk", reasons: [], progress: { planned: 60, actual: 20, forecastEnd: null, baselineEnd: null, daysAhead: null } }) as never,
            },
            { activity: async () => new Map(), names: async () => new Map() },
            { list: async () => [] },
            { raise: async (_c: unknown, _p: string, r: { title: string }) => (raised.push(r.title), ok({ id: "r1" })) } as never,
            {
                gaps: async () => ({ gaps: [] }),
                actions: async () => ({ items: [], people: [] }),
                changes: async () => [],
                summary: async () => ({ parts: [] }),
            },
            { gaps: async () => [] },
            {
                askJSON: (async () => {
                    aiCalls++;
                    return {
                        ok: true,
                        data: {
                            risks: [
                                { title: "Design runs late", reason: "Wireframes are past due", factIds: ["F2"], likelihood: "high", impact: "medium" },
                                { title: "Progress falls behind", reason: "20% against 60%", factIds: ["F1", "F2"], likelihood: "medium", impact: "high" },
                            ],
                        },
                        model: "m",
                    };
                }) as never,
            },
        );
        const first = await service.scan(ctx, "p1");
        assert(
            first.ok && first.data.suggestions.length === 2 && first.data.suggestions[0].evidence.length === 1,
            "Scan for risks returns suggestions, each with the facts it rests on",
        );
        const key = first.ok ? first.data.suggestions[0].key : "";
        assert((await service.dismiss(ctx, "p1", key, "We know")).ok, "a suggestion can be dismissed with a reason");
        const second = await service.scan(ctx, "p1");
        assert(
            second.ok && second.data.reused && aiCalls === 1 && !second.data.suggestions.some((s) => s.title === "Design runs late"),
            "M10.05 AC: with nothing changed, a dismissed suggestion is not suggested again (and no AI is used)",
        );
        const keepKey = second.ok ? second.data.suggestions[0].key : "";
        assert((await service.keep(ctx, "p1", keepKey)).ok && raised[0] === "Progress falls behind", "Keep puts the suggestion in the register as Open");
    }
}

main().then(() => {
    if (failed) console.error(`${failed} change control check(s) failed`);
    else console.log("all change control checks passed");
});
