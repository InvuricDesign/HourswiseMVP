import { PlanGraph, type PlanItem } from "./plan";
const item = (id: string, s: string | null, e: string | null, type: PlanItem["type"] = "task", parentId: string | null = "p"): PlanItem => ({ id, parentId, type, title: id, description: null, ownerName: null, sourceRequirement: null, startDate: s, endDate: e, sortOrder: 0, createdByAi: false });
const items = [item("p", null, null, "phase", null), item("a", "2027-01-04", "2027-01-08"), item("b", "2027-01-11", "2027-01-15"), item("c", "2027-01-11", "2027-01-12"), item("d", "2027-01-18", "2027-01-20")];
const deps = [{ id: "1", predecessorId: "a", successorId: "b" }, { id: "2", predecessorId: "a", successorId: "c" }, { id: "3", predecessorId: "b", successorId: "d" }, { id: "4", predecessorId: "c", successorId: "d" }];
const g = new PlanGraph(items, deps);
const assert = (c: boolean, m: string) => { if (!c) { console.error("FAIL", m); process.exitCode = 1; } else console.log("ok", m); };
assert(g.wouldCreateCycle("d", "a"), "cycle d->a detected");
assert(!g.wouldCreateCycle("a", "d"), "no cycle a->d");
assert(g.topologicalOrder()?.indexOf("a")! < g.topologicalOrder()?.indexOf("d")!, "topo order");
const an = g.analyse();
assert(an.critical.has("a") && an.critical.has("b") && an.critical.has("d") && !an.critical.has("c"), "critical path a b d, not c: " + [...an.critical]);
assert(an.slack.get("c") === 3, "c slack 3: " + an.slack.get("c"));
assert(an.violations.length === 0, "no violations");
assert(JSON.stringify(g.phaseSpan("p")) === JSON.stringify({ startDate: "2027-01-04", endDate: "2027-01-20" }), "phase span");
// move a later by a week
const moved = new PlanGraph(items.map((i) => (i.id === "a" ? { ...i, startDate: "2027-01-11", endDate: "2027-01-15" } : i)), deps);
const ch = moved.shiftDependents("a");
const byId = Object.fromEntries(ch.map((c) => [c.id, c]));
assert(byId.b?.startDate === "2027-01-18" && byId.b?.endDate === "2027-01-22", "b shifted keeps duration " + JSON.stringify(byId.b));
assert(byId.c?.startDate === "2027-01-18", "c shifted");
assert(byId.d?.startDate === "2027-01-25" && byId.d?.endDate === "2027-01-27", "d shifted once after latest pred " + JSON.stringify(byId.d));
assert(moved.analyse().violations.length === 2, "violations before shift: " + moved.analyse().violations.length);
assert(g.approvalProblems().length === 0, "approvable");
assert(new PlanGraph([item("p", null, null, "phase", null)], []).approvalProblems().length === 1, "empty plan blocked");

import { WorkCalendar, toDay as td } from "./plan";
const cal = new WorkCalendar();
assert(cal.index(td("2027-01-11")) - cal.index(td("2027-01-04")) === 5, "one week = 5 working days");
assert(cal.index(td("2027-01-09")) === cal.index(td("2027-01-11")), "weekend maps to monday index");
const sunThu = new WorkCalendar([6,0,1,2,3]);
assert(sunThu.isWorkingDay(td("2027-01-10")) && !sunThu.isWorkingDay(td("2027-01-08")), "sun-thu calendar");

import { samePlan } from "./plan";
assert(samePlan({ items, dependencies: deps }, { items: [...items].reverse(), dependencies: [...deps].reverse() }), "same plan ignores order");
assert(!samePlan({ items, dependencies: deps }, { items: items.map((i) => (i.id === "a" ? { ...i, endDate: "2027-02-26" } : i)), dependencies: deps }), "date change detected");
assert(!samePlan({ items, dependencies: deps }, { items, dependencies: deps.slice(1) }), "dependency change detected");
