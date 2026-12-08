/** Spec D Part 4: insights (M15.05). Calculated in code, worded by AI only when every number survives. */
import { type PatternFacts, checkWording, historyGate, insightLines, patterns } from "../domain/patterns";
import { WorkCalendar } from "../domain/plan";
import { ok } from "../result";
import { PatternService } from "./pattern-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};
const cal = new WorkCalendar();

// A project 6 weeks after its baseline: Design (10 tasks, 6 late), Build (12 tasks, 2 late).
const facts = (over: Partial<PatternFacts> = {}): PatternFacts => {
    const items: PatternFacts["items"] = [
        { id: "ph-d", parentId: null, type: "phase", title: "Design", status: "in_progress" },
        { id: "ph-b", parentId: null, type: "phase", title: "Build", status: "in_progress" },
    ];
    const baseline: PatternFacts["baseline"] = {};
    const doneOn: Record<string, string> = {};
    const startedOn: Record<string, string> = {};
    for (let i = 0; i < 10; i++) {
        items.push({ id: `d${i}`, parentId: "ph-d", type: "task", title: `Design task ${i}`, status: "done" });
        baseline[`d${i}`] = { startDate: "2026-11-02", endDate: "2026-11-06" };
        startedOn[`d${i}`] = "2026-11-02";
        doneOn[`d${i}`] = i < 6 ? "2026-11-11" : "2026-11-06";
    }
    for (let i = 0; i < 12; i++) {
        items.push({ id: `b${i}`, parentId: "ph-b", type: "task", title: `Build task ${i}`, status: "done" });
        baseline[`b${i}`] = { startDate: "2026-11-09", endDate: "2026-11-13" };
        startedOn[`b${i}`] = "2026-11-09";
        doneOn[`b${i}`] = i < 2 ? "2026-11-16" : "2026-11-13";
    }
    items.push({ id: "w1", parentId: "ph-b", type: "task", title: "Payments", status: "in_progress" });
    return {
        today: "2026-12-14",
        baselineAt: "2026-11-01T10:00:00Z",
        baseline,
        items,
        startedOn,
        doneOn,
        changes: [{ id: "cr1", number: 2, title: "Add Apple Pay", appliedAt: "2026-11-20T00:00:00Z", endDays: 5, added: 3 }],
        clientAnswers: [
            { title: "Send brand assets", askedOn: "2026-11-02", doneOn: "2026-11-09" },
            { title: "Approve design", askedOn: "2026-11-10", doneOn: "2026-11-11" },
        ],
        staleItems: 1,
        checkIns: { total: 40, missed: 3 },
        ...over,
    };
};

const early = historyGate({ today: "2026-12-14", baselineAt: "2026-11-30T00:00:00Z", items: facts().items });
assert(!early.ready && early.missing[0].includes("2 weeks"), "M15.05 AC: 2 weeks after baseline shows the not enough history message");
const few = patterns(facts({ items: facts().items.slice(0, 10) }), cal, "p1");
assert(!few.ready && few.missing.some((m) => m.includes("completed task")), "insights also need 20 completed tasks");
assert(!patterns(facts({ baselineAt: null }), cal, "p1").ready, "no approved baseline, no insights");

const r = patterns(facts(), cal, "p1");
assert(r.ready && r.insights.length === 5, "five insights once there is enough history");
if (r.ready) {
    const delays = r.insights.find((i) => i.key === "recurring_delays")!;
    assert(
        delays.headline.includes("Design: 6 of 10 finished late (60%)") && !delays.headline.includes("Build"),
        "M15.05 AC: 60% of design tasks late names Design",
    );
    assert(
        delays.evidence.length === 6 && delays.evidence.every((e) => e.text.startsWith("Design: Design task") && e.href?.includes("/plan?item=")),
        "with the tasks behind it, linked",
    );
    const est = r.insights.find((i) => i.key === "estimate_accuracy")!;
    assert(/times as long as planned \(22 tasks\)/.test(est.headline), "estimate accuracy compares actual and planned working days");
    assert(
        r.insights.find((i) => i.key === "scope_growth")!.headline ===
            "1 change applied since the first baseline: 3 items added, the end moved 5 working days.",
        "scope growth counts applied changes, items added and end moved",
    );
    assert(
        r.insights.find((i) => i.key === "client_responsiveness")!.headline.includes("3 working days on average"),
        "client responsiveness averages working days to answer",
    );
    assert(
        r.insights.find((i) => i.key === "update_health")!.headline.startsWith("100% of tasks in progress have no recent update (1 of 1); 3 of 40"),
        "update health is stale share and missed check-ins",
    );
    assert(!JSON.stringify(r.insights).match(/owner|assignee/i), "M15.05 decision: no insight names an individual person");
    const worded = checkWording(
        {
            insights: [
                { key: "recurring_delays", text: "Design keeps slipping: 6 of 10 tasks finished late (60%)." },
                { key: "scope_growth", text: "Scope grew a lot." },
            ],
        },
        r.insights,
    );
    assert(!!worded.recurring_delays && !worded.scope_growth, "AI wording is kept only when every number survives");
    const clientLines = insightLines(delays, "client");
    assert(clientLines.length === 1 && insightLines(delays, "internal").length > 1, "a client report gets the headline only, never the task list");
    assert(
        patterns(facts(), cal, "p1").ready && (patterns(facts(), cal, "p1") as { signature: string }).signature === r.signature,
        "the same facts give the same signature, so AI words them once",
    );
}

(async () => {
    let asked = 0;
    const saved: Record<string, string>[] = [];
    const service = new PatternService(
        {
            patternFacts: async () => {
                const { today: _t, staleItems: _s, ...raw } = facts();
                return raw;
            },
            wording: async () => (saved.length ? saved[0] : null),
            saveWording: async (_p, _c, _s, w) => void saved.push(w),
        },
        {
            askJSON: async () => (
                asked++,
                {
                    ok: true,
                    data: { insights: [{ key: "scope_growth", text: "1 change since the first baseline added 3 items and moved the end 5 working days." }] },
                    model: "t",
                }
            ),
            status: async () => ({ available: true }),
        } as never,
        { staleItems: async () => 1, canManage: async () => true },
    );
    const ctx = { user: { id: "u", email: "u@x", fullName: "U" }, company: { id: "co", name: "Co", role: "admin", timezone: null, settings: {} } } as never;
    const first = await service.forProject(ctx, "p1");
    const second = await service.forProject(ctx, "p1");
    assert(first.ready && first.worded && asked === 1 && second.ready && second.worded, "AI words the insights once per set of facts; the wording is reused");
    const forReport = await service.forReport(ctx, "p1", "scope_growth", "internal");
    assert(forReport.ok && forReport.data.lines[0].text.startsWith("Scope growth:"), "Add to report carries the insight's lines");
    void ok;
    console.log(failed ? `${failed} insight check(s) failed` : "all insight checks passed");
})();
