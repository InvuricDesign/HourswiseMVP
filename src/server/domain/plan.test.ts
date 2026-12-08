import { PlanGraph, type PlanItem, WorkCalendar, baselineChanges, comparePlans, inPlan, normaliseItem, samePlan, toDay as td } from "./plan";

const item = (
    id: string,
    s: string | null,
    e: string | null,
    type: PlanItem["type"] = "task",
    parentId: string | null = "p",
    extra: Partial<PlanItem> = {},
): PlanItem => normaliseItem({ id, parentId, type, title: id, startDate: s, endDate: e, ...extra });
const assert = (c: boolean, m: string) => {
    if (!c) {
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const items = [
    item("p", null, null, "phase", null),
    item("a", "2027-01-04", "2027-01-08"),
    item("b", "2027-01-11", "2027-01-15"),
    item("c", "2027-01-11", "2027-01-12"),
    item("d", "2027-01-18", "2027-01-20"),
];
const deps = [
    { id: "1", predecessorId: "a", successorId: "b" },
    { id: "2", predecessorId: "a", successorId: "c" },
    { id: "3", predecessorId: "b", successorId: "d" },
    { id: "4", predecessorId: "c", successorId: "d" },
];
const g = new PlanGraph(items, deps);
assert(g.wouldCreateCycle("d", "a"), "cycle d->a detected");
assert(!g.wouldCreateCycle("a", "d"), "no cycle a->d");
assert(g.topologicalOrder()!.indexOf("a") < g.topologicalOrder()!.indexOf("d"), "topo order");
const an = g.analyse();
assert(an.critical.has("a") && an.critical.has("b") && an.critical.has("d") && !an.critical.has("c"), `critical path a b d, not c: ${[...an.critical]}`);
assert(an.slack.get("c") === 3, `c slack 3: ${an.slack.get("c")}`);
assert(an.violations.length === 0, "no violations");
assert(JSON.stringify(g.phaseSpan("p")) === JSON.stringify({ startDate: "2027-01-04", endDate: "2027-01-20" }), "phase span");

// M07.02 acceptance: A before B; A's end moves past B's start: B is flagged (not moved), and
// Shift dependents moves B and its own dependents by the same working days.
const moved = new PlanGraph(
    items.map((i) => (i.id === "a" ? { ...i, startDate: "2027-01-11", endDate: "2027-01-15" } : i)),
    deps,
);
assert(moved.flagged().sort().join() === "b,c", `b and c flagged, nothing moved yet: ${moved.flagged()}`);
const ch = moved.shiftDependents("a");
const byId = Object.fromEntries(ch.map((c) => [c.id, c]));
assert(byId.b?.startDate === "2027-01-18" && byId.b?.endDate === "2027-01-22", `b shifted 5 working days, keeps duration ${JSON.stringify(byId.b)}`);
assert(byId.c?.startDate === "2027-01-18", "c shifted");
assert(
    byId.d?.startDate === "2027-01-25" && byId.d?.endDate === "2027-01-27",
    `d (b's dependent) shifted by the same 5 working days ${JSON.stringify(byId.d)}`,
);
assert(moved.shiftDependents().length === 3, "Shift dependents without a starting item fixes every flagged item");

// Lag: B may start 2 working days after A ends.
const lagged = new PlanGraph(
    [item("p", null, null, "phase", null), item("a", "2027-01-04", "2027-01-08"), item("b", "2027-01-11", "2027-01-12")],
    [{ id: "1", predecessorId: "a", successorId: "b", lagDays: 2 }],
);
assert(lagged.flagged().join() === "b", "a lag of 2 working days flags a successor starting the next day");
assert(lagged.shiftDependents()[0]?.startDate === "2027-01-13", `with a lag of 2, b starts Wednesday: ${lagged.shiftDependents()[0]?.startDate}`);

// Loops
assert(g.loopMessage("d") === "This would make d wait for itself.", "loop message names the item");
const loopy = new PlanGraph(
    [item("p", null, null, "phase", null), item("Design", "2027-01-04", "2027-01-05"), item("Build", "2027-01-06", "2027-01-07")],
    [
        { id: "1", predecessorId: "Design", successorId: "Build" },
        { id: "2", predecessorId: "Build", successorId: "Design" },
    ],
);
const loopCheck = loopy.approvalCheck({ startDate: null, endDate: null });
assert(
    loopCheck.mustFix.some((m) => m.code === "loop" && m.text.includes("Design") && m.text.includes("Build")),
    `a loop blocks approval and is named: ${loopCheck.mustFix.map((m) => m.text)}`,
);

// M07.07 acceptance: 5 tasks without owners still approve; they are outstanding.
const unowned = new PlanGraph([item("p", null, null, "phase", null), ...[1, 2, 3, 4, 5].map((n) => item(`t${n}`, "2027-01-04", "2027-01-05"))], []);
const check = unowned.approvalCheck({ startDate: "2027-01-04", endDate: "2027-03-31" }, [{ id: "r1", code: "R01" }]);
assert(check.mustFix.length === 0, "5 tasks without owners: nothing blocks approval");
assert(
    check.outstanding.some((o) => o.code === "no_owner" && o.itemIds.length === 5),
    "the 5 are outstanding planning items",
);
assert(
    check.outstanding.some((o) => o.code === "requirements" && o.text.includes("R01")),
    "a requirement no item delivers is outstanding",
);
const empty = new PlanGraph([item("p", null, null, "phase", null), item("q", null, null, "phase", null), item("x", "2027-01-04", "2027-01-05")], []);
assert(
    empty.approvalCheck({ startDate: null, endDate: null }).mustFix.some((m) => m.code === "empty_phase"),
    "a phase with no items blocks approval",
);
const outside = new PlanGraph([item("p", null, null, "phase", null), item("x", "2027-01-04", "2027-05-05", "task", "p", { ownerId: "u" })], []);
assert(
    outside.approvalCheck({ startDate: "2027-01-04", endDate: "2027-03-31" }).outstanding.some((o) => o.code === "outside_dates"),
    "an item past the project end is outstanding, not blocking",
);

// Draft items are beside the plan, not in it.
const withDraft = {
    items: [...items, item("s", "2027-01-04", "2027-01-05", "task", "p", { review: "pending" })],
    dependencies: [...deps, { id: "9", predecessorId: "a", successorId: "s" }],
};
assert(
    inPlan(withDraft).items.length === items.length && inPlan(withDraft).dependencies.length === deps.length,
    "draft items and their links are left out of the plan",
);

// M07.08 acceptance: v1 and v2 where one milestone moved 5 days.
const v1 = {
    items: [item("p", null, null, "phase", null), item("m", "2027-01-15", "2027-01-15", "milestone"), item("t", "2027-01-04", "2027-01-08")],
    dependencies: [],
};
const v2 = { items: v1.items.map((i) => (i.id === "m" ? { ...i, startDate: "2027-01-22", endDate: "2027-01-22" } : i)), dependencies: [] };
const cmp = comparePlans(v1, v2);
assert(
    cmp.moved.length === 1 && cmp.moved[0].id === "m" && cmp.moved[0].endDays === 5,
    `exactly that milestone, +5 working days: ${JSON.stringify(cmp.moved)}`,
);
assert(cmp.endDays === 5 && cmp.endTo === "2027-01-22", "the end date effect: +5 working days");
assert(cmp.added.length === 0 && cmp.removed.length === 0, "nothing added or removed");

// M07.07.S2: what needs Apply now or a change request.
const taskOnly = { items: v1.items.map((i) => (i.id === "t" ? { ...i, startDate: "2027-01-05", endDate: "2027-01-11" } : i)), dependencies: [] };
assert(baselineChanges(v1, taskOnly).length === 0, "moving a task without moving a milestone or the end is a free edit");
assert(
    baselineChanges(v1, v2).some((c) => c === "Milestone m: +5 working days"),
    `moving a milestone changes the agreed plan: ${baselineChanges(v1, v2)}`,
);
const plusDeliverable = { items: [...v1.items, item("dl", "2027-01-04", "2027-01-06", "deliverable")], dependencies: [] };
assert(
    baselineChanges(v1, plusDeliverable).some((c) => c.startsWith("New deliverable")),
    "adding a deliverable changes the agreed plan",
);
const lateTask = { items: v1.items.map((i) => (i.id === "t" ? { ...i, endDate: "2027-01-29" } : i)), dependencies: [] };
assert(
    baselineChanges(v1, lateTask).some((c) => c.startsWith("Plan end")),
    "a task that pushes the plan's end changes the agreed plan",
);

// Calendar
const cal = new WorkCalendar();
assert(cal.index(td("2027-01-11")) - cal.index(td("2027-01-04")) === 5, "one week = 5 working days");
assert(cal.index(td("2027-01-09")) === cal.index(td("2027-01-11")), "weekend maps to monday index");
const sunThu = new WorkCalendar([6, 0, 1, 2, 3]);
assert(sunThu.isWorkingDay(td("2027-01-10")) && !sunThu.isWorkingDay(td("2027-01-08")), "sun-thu calendar");

assert(samePlan({ items, dependencies: deps }, { items: [...items].reverse(), dependencies: [...deps].reverse() }), "same plan ignores order");
assert(
    !samePlan({ items, dependencies: deps }, { items: items.map((i) => (i.id === "a" ? { ...i, endDate: "2027-02-26" } : i)), dependencies: deps }),
    "date change detected",
);
assert(!samePlan({ items, dependencies: deps }, { items, dependencies: deps.map((d, n) => (n ? d : { ...d, lagDays: 2 })) }), "a lag change is a change");
