/**
 * Spec D Part 3: quality and testing (M16). The database side (Done waits for evidence, who may verify,
 * client defects arriving as New, the portal) is checked in supabase/checks/20261220090000_quality.sql.
 */
import type { PlanItem } from "../domain/plan";
import {
    CLIENT_DEFECT_WORDS,
    type DefectRecord,
    type EvidenceRecord,
    type SignOffRecord,
    type TestCase,
    type TestRun,
    checkDraftCases,
    defectCounts,
    defectFromFailure,
    defectMoves,
    evidenceState,
    isBlockingDefect,
    needsEvidence,
    runLine,
    signOffSummary,
} from "../domain/quality";
import type { QualityRepository } from "../ports";
import { fail, ok } from "../result";
import { QualityService } from "./quality-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const defect = (over: Partial<DefectRecord>): DefectRecord => ({
    id: "d1",
    projectId: "p1",
    number: 1,
    title: "Logo is blurry",
    steps: null,
    expected: null,
    actual: null,
    severity: "medium",
    status: "open",
    statusReason: null,
    planItemId: "del1",
    requirementId: null,
    ownerId: null,
    reportedBy: "u-reporter",
    fromClient: false,
    origin: "team",
    demoId: null,
    signOffId: null,
    testResultId: null,
    attachments: [],
    closedAt: null,
    createdAt: "2026-12-01T10:00:00Z",
    ...over,
});
const item = (id: string, type: PlanItem["type"], title = id): PlanItem =>
    ({
        id,
        type,
        title,
        parentId: null,
        ownerId: null,
        status: "in_progress",
        review: null,
        requirementIds: [],
        startDate: null,
        endDate: null,
        sortOrder: 0,
    }) as unknown as PlanItem;

/* ------------------------------ M16.01 Defects ------------------------------ */

const pm = { userId: "u-pm", isPm: true };
const member = { userId: "u-member", isPm: false };
const reporter = { userId: "u-reporter", isPm: false };

assert(
    defectMoves(defect({ status: "new", fromClient: true }), pm).join() === "open,declined" && defectMoves(defect({ status: "new" }), member).length === 0,
    "M16.01: a client defect arrives as New; only the PM accepts (Open) or declines it",
);
assert(
    defectMoves(defect({ status: "fixed" }), reporter).includes("verified") &&
        defectMoves(defect({ status: "fixed" }), pm).includes("verified") &&
        !defectMoves(defect({ status: "fixed" }), member).includes("verified"),
    "M16.01: only the reporter or the PM marks Verified",
);
assert(
    !defectMoves(defect({ status: "open" }), member).includes("wont_fix") && defectMoves(defect({ status: "open" }), pm).includes("wont_fix"),
    "M16.01: Won't fix is the PM's call",
);
assert(CLIENT_DEFECT_WORDS.new === "Received", "M16.01 AC: the client sees their defect as Received");
const counts = defectCounts([
    defect({ severity: "critical" }),
    defect({ severity: "high", status: "fixed" }),
    defect({ severity: "low", status: "closed" }),
    defect({ severity: "medium", status: "new" }),
]);
assert(
    counts.open === 3 && counts.bySeverity.critical === 1 && counts.bySeverity.low === 0 && counts.byStatus.closed === 1,
    "M16.01: counts by severity (open only) and by status",
);
assert(
    isBlockingDefect(defect({ severity: "high", status: "in_progress" })) && !isBlockingDefect(defect({ severity: "high", status: "verified" })),
    "M16.01: open Critical and High defects count toward readiness",
);

/* ------------------------------ M16.02 Evidence ------------------------------ */

assert(
    needsEvidence("deliverables", "deliverable") &&
        !needsEvidence("deliverables", "task") &&
        needsEvidence("all", "task") &&
        !needsEvidence("off", "deliverable"),
    "M16.02: the project rule decides what needs evidence",
);
const ev = (status: EvidenceRecord["status"]) => ({ status });
assert(evidenceState("deliverables", "deliverable", []) === "waiting", "M16.02 AC: a deliverable without evidence waits for evidence under Deliverables only");
assert(evidenceState("deliverables", "deliverable", [ev("sent_back")]) === "waiting", "M16.02: evidence sent back doesn't count");
assert(
    evidenceState("deliverables", "deliverable", [ev("submitted")]) === "submitted" && evidenceState("off", "task", [ev("verified")]) === "verified",
    "M16.02: evidence shows its review state",
);

/* ------------------------------ M16.04 Test plans ------------------------------ */

assert(runLine({ passed: 18, failed: 2, blocked: 0 }, 2) === "18 of 20 passed, 2 defects open", "M16.04: the deliverable shows its latest run like the spec");
assert(runLine(null, 1) === "Not tested yet, 1 defect open", "M16.04: no run yet says so");
const pre = defectFromFailure({ title: "Login works", steps: "1. Open", expected: "Signed in", requirementId: "r1" }, "del1", "Error 500");
assert(
    pre.title === "Failed: Login works" && pre.actual === "Error 500" && pre.expected === "Signed in" && pre.requirementId === "r1",
    "M16.04: a Fail offers Create defect, prefilled",
);
const drafted = checkDraftCases(
    {
        cases: [
            { title: "Checks login", requirement: "R-003" },
            { title: "Invented", requirement: "R-099" },
            { title: "", requirement: 3 },
            { title: "By number", requirement: 3, expected: "OK" },
        ],
    },
    [{ id: "r3", code: "R-003" }],
);
assert(drafted.length === 2 && drafted.every((c) => c.requirementId === "r3"), "M16.04 AI: each case must name a linked requirement; others are dropped");

/* ------------------------------ M16.05 Sign off ------------------------------ */

const summary = signOffSummary([
    { title: "Website", run: { passed: 9, failed: 1, blocked: 0 }, openDefects: [{ number: 4, title: "Menu overlaps", severity: "critical" }] },
]);
assert(
    summary.includes("Website: 9 of 10 passed, 1 defect open.") && summary.includes("D-004 Critical: Menu overlaps"),
    "M16.05: the client sees the latest test summary and open defects",
);

/* ------------------------------ The service ------------------------------ */

class MemoryQuality implements QualityRepository {
    rule: "off" | "deliverables" | "all" = "deliverables";
    defectsList: DefectRecord[] = [];
    casesList: TestCase[] = [];
    runsList: TestRun[] = [];
    evidenceList: EvidenceRecord[] = [];
    signOffList: SignOffRecord[] = [];
    async evidenceRule() {
        return this.rule;
    }
    async setEvidenceRule(_p: string, r: "off" | "deliverables" | "all") {
        this.rule = r;
        return ok(null);
    }
    async defects() {
        return this.defectsList;
    }
    async defect(id: string) {
        return this.defectsList.find((d) => d.id === id) ?? null;
    }
    async addDefect(_c: string, userId: string, projectId: string, d: Parameters<QualityRepository["addDefect"]>[3]) {
        const number = this.defectsList.length + 1;
        this.defectsList.push(defect({ ...d, id: `d${number}`, number, projectId, reportedBy: userId, status: "open" }));
        return ok({ id: `d${number}`, number });
    }
    async updateDefect(id: string, patch: Parameters<QualityRepository["updateDefect"]>[1]) {
        const d = this.defectsList.find((x) => x.id === id);
        if (!d) return fail("not_found", "x");
        Object.assign(d, patch);
        return ok(null);
    }
    async evidence() {
        return this.evidenceList;
    }
    async addEvidence() {
        return ok({ id: "e1" });
    }
    async reviewEvidence() {
        return ok(null);
    }
    async removeEvidence() {
        return ok(null);
    }
    async cases() {
        return this.casesList;
    }
    async addCases(_c: string, _u: string, _p: string, cases: Parameters<QualityRepository["addCases"]>[3]) {
        for (const c of cases) this.casesList.push({ ...c, id: `c${this.casesList.length + 1}`, sortOrder: this.casesList.length });
        return ok(null);
    }
    async updateCase() {
        return ok(null);
    }
    async removeCase() {
        return ok(null);
    }
    async runs() {
        return this.runsList;
    }
    async recordRun(planItemId: string, results: { caseId: string; result: "pass" | "fail" | "blocked"; note: string | null }[]) {
        const run: TestRun = {
            id: `run${this.runsList.length + 1}`,
            planItemId,
            runBy: "u-pm",
            passed: results.filter((r) => r.result === "pass").length,
            failed: results.filter((r) => r.result === "fail").length,
            blocked: results.filter((r) => r.result === "blocked").length,
            createdAt: new Date().toISOString(),
            results: results.map((r, i) => ({
                id: `res${i}`,
                caseId: r.caseId,
                title: this.casesList.find((c) => c.id === r.caseId)!.title,
                result: r.result,
                note: r.note,
                defectId: null,
            })),
        };
        this.runsList.push(run);
        return ok({ id: run.id });
    }
    async linkResultDefect(resultId: string, defectId: string) {
        for (const r of this.runsList) for (const x of r.results) if (x.id === resultId) x.defectId = defectId;
        return ok(null);
    }
    async demos() {
        return [];
    }
    async feedback() {
        return [];
    }
    async addDemo() {
        return ok({ id: "demo1" });
    }
    async shareDemo() {
        return ok(null);
    }
    async removeDemo() {
        return ok(null);
    }
    async setFeedbackOutcome() {
        return ok(null);
    }
    async signOffs() {
        return this.signOffList;
    }
    async addSignOff(_c: string, _u: string, projectId: string, s: Parameters<QualityRepository["addSignOff"]>[3]) {
        this.signOffList.push({
            ...s,
            id: "so1",
            projectId,
            version: 1,
            status: "sent",
            responseBy: null,
            responseAt: null,
            responseReason: null,
            sentBy: "u-pm",
            sentAt: new Date().toISOString(),
        });
        return ok({ id: "so1", version: 1 });
    }
}

(async () => {
    const repo = new MemoryQuality();
    const plan = { items: [item("del1", "deliverable", "Website"), item("t1", "task", "Copy")], dependencies: [] };
    const requests: { title: string; summary: string; recipients: string[] }[] = [];
    const notes: string[] = [];
    const service = new QualityService(
        repo,
        {
            load: async () => plan,
            ownerChoices: async () => [{ userId: "u-pm", name: "Priya", email: "p@x", role: "pm" as const }],
            canApprove: async () => true,
            requirements: async () => [],
        },
        { findById: async () => ({ id: "p1", name: "Flick", archivedAt: null }) },
        {
            upload: async () => fail("x", "x"),
            download: async () => fail("x", "x"),
            list: async () => [],
            remove: async () => ok(null),
            signedUrl: async () => ok("u"),
        },
        { askJSON: async () => ({ ok: false, reason: "disabled", message: "AI is off." }), status: async () => ({ available: false }) } as never,
        { notify: async (_f, e) => void notes.push(e.type) },
        { recordEvent: async () => undefined } as never,
        {
            clientUsers: async () => [
                { userId: "c-saurav", name: "Saurav", approver: true },
                { userId: "c-paul", name: "Paul", approver: false },
            ],
            requestSignOff: async (_ctx, _p, i) => (requests.push(i), ok({ sent: i.recipients.length })),
            captureChange: async () => ok({ id: "cr1", number: 1 }),
        },
    );
    const ctx = { user: { id: "u-pm", email: "p@x", fullName: "Priya" }, company: { id: "co", name: "Hourswise", role: "admin", timezone: null } } as never;

    const bad = await service.reportDefect(ctx, "p1", { title: " ", severity: "high" });
    assert(!bad.ok, "M16.01: a defect needs a title");
    const owner = await service.reportDefect(ctx, "p1", { title: "Broken link", severity: "high", ownerId: "someone-else" });
    assert(!owner.ok && owner.error.message.includes("project team"), "M16.01: the owner must be on the project team");

    repo.casesList.push({
        id: "c1",
        planItemId: "del1",
        title: "Home loads",
        steps: null,
        expected: "Fast",
        requirementId: null,
        origin: "manual",
        sortOrder: 0,
    });
    repo.casesList.push({
        id: "c2",
        planItemId: "del1",
        title: "Menu opens",
        steps: null,
        expected: null,
        requirementId: null,
        origin: "manual",
        sortOrder: 1,
    });
    const partial = await service.recordRun(ctx, "p1", "del1", [{ caseId: "c1", result: "pass", note: null }]);
    assert(!partial.ok, "M16.04: every case must be marked before a run is recorded");
    await service.recordRun(ctx, "p1", "del1", [
        { caseId: "c1", result: "pass", note: null },
        { caseId: "c2", result: "fail", note: "Nothing happens" },
    ]);
    const fromFail = await service.defectFromResult(ctx, "p1", "res1");
    assert(
        fromFail.ok && repo.defectsList.at(-1)!.title === "Failed: Menu opens" && repo.defectsList.at(-1)!.origin === "test_run",
        "M16.04: Create defect from a Fail",
    );
    const twice = await service.defectFromResult(ctx, "p1", "res1");
    assert(!twice.ok, "M16.04: one defect per failed result");

    const rows = QualityService.deliverables(plan.items, "deliverables", repo.defectsList, repo.casesList, repo.runsList, [], []);
    assert(
        rows.length === 1 && rows[0].line === "1 of 2 passed, 1 defect open" && rows[0].evidence === "waiting",
        "M16.04 and M16.02: the deliverable shows its run, defects and Waiting for evidence",
    );

    const noAi = await service.draftCases(ctx, "p1", "del1");
    assert(!noAi.ok && noAi.error.message.includes("yourself"), "M16.04 AI fallback: without linked requirements or AI, cases are written by hand");

    repo.defectsList.push(defect({ id: "dc", number: 9, severity: "critical", planItemId: "del1" }));
    const preview = await service.signOffPreview("p1", ["del1"]);
    assert(preview.ok && preview.data.criticalOpen === 1, "M16.05: open Critical defects show a warning before sending");
    const notApprover = await service.sendSignOff(ctx, "p1", { itemIds: ["del1"], recipients: ["c-paul"], dueDate: null });
    assert(!notApprover.ok, "M16.05: sign off goes to a client Approver only");
    const sent = await service.sendSignOff(ctx, "p1", { itemIds: ["del1"], recipients: ["c-saurav"], dueDate: null });
    assert(
        sent.ok && requests.length === 1 && requests[0].summary.includes("D-009 Critical"),
        "M16.05: the PM can still send; the request carries the test summary",
    );

    repo.signOffList[0].status = "rejected";
    repo.signOffList[0].responseReason = "Checkout fails on mobile";
    const fromRejection = await service.defectFromRejection(ctx, "p1", "so1");
    assert(fromRejection.ok && repo.defectsList.at(-1)!.actual === "Checkout fails on mobile", "M16.05: a rejection can be turned into a defect");

    const d = repo.defectsList[0];
    const decline = await service.moveDefect(ctx, d.id, "wont_fix", null);
    assert(!decline.ok, "M16.01: Won't fix needs a reason");
    const wont = await service.moveDefect(ctx, d.id, "wont_fix", "Out of scope");
    assert(wont.ok && d.status === "wont_fix" && d.statusReason === "Out of scope", "M16.01: Won't fix with a reason");

    console.log(failed ? `${failed} quality check(s) failed` : "all quality checks passed");
})();
