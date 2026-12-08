import { projectHealth, readHealthSettings } from "./health";
import { type PlanItem, normaliseItem } from "./plan";

const assert = (c: boolean, m: string) => {
    if (!c) {
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};
const it = (id: string, type: PlanItem["type"], s: string | null, e: string | null, extra: Partial<PlanItem> = {}) =>
    normaliseItem({ id, type, title: id, parentId: type === "phase" ? null : "p", startDate: s, endDate: e, ...extra });
const plan = (items: PlanItem[]) => ({ items, dependencies: [] });

const base = [
    it("p", "phase", null, null),
    it("Design", "task", "2027-01-04", "2027-01-15"),
    it("Design review", "milestone", "2027-01-18", "2027-01-18"),
    it("Build", "task", "2027-01-19", "2027-02-12"),
];
const project = { startDate: "2027-01-04", endDate: "2027-02-28" };

// M05.05 acceptance
const none = projectHealth({ project, plan: plan(base), baseline: null, today: "2027-01-20" });
assert(none.level === "no_data", "no approved baseline: Not enough data, never On track");

const late = projectHealth({
    project,
    plan: plan(base.map((i) => (i.id === "Design" ? { ...i, status: "done" as const } : i))),
    baseline: plan(base),
    today: "2027-01-19",
});
assert(
    late.level === "off_track" && late.reasons[0].text === "Design review milestone is 1 working day late" && late.reasons[0].itemId === "Design review",
    `a milestone 1 day past its baseline date: Off track, named as the reason (${late.reasons.map((r) => r.text)})`,
);

const healthy = projectHealth({
    project,
    plan: plan(
        base.map((i) =>
            i.id === "Design" || i.id === "Design review" ? { ...i, status: "done" as const } : i.id === "Build" ? { ...i, status: "in_progress" as const } : i,
        ),
    ),
    baseline: plan(base),
    today: "2027-01-20",
});
assert(healthy.level === "on_track" && healthy.reasons.length === 0, `a healthy project: On track, nothing flagged (${healthy.reasons.map((r) => r.text)})`);

// Rules
const behind = projectHealth({
    project,
    plan: plan(base.map((i) => (i.id === "Design review" ? { ...i, status: "done" as const } : i))),
    baseline: plan(base),
    today: "2027-01-29",
});
assert(
    behind.level === "at_risk" && behind.reasons.some((r) => r.text.startsWith("Planned complete is")),
    `planned more than 10 points ahead of actual: At risk (${behind.reasons.map((r) => r.text)}; ${behind.progress.planned}/${behind.progress.actual})`,
);

const slipped = projectHealth({
    project,
    plan: plan(
        base.map((i) =>
            i.id === "Build" ? { ...i, endDate: "2027-03-05", status: "in_progress" as const } : i.type !== "phase" ? { ...i, status: "done" as const } : i,
        ),
    ),
    baseline: plan(base),
    today: "2027-01-25",
});
assert(
    slipped.level === "off_track" && slipped.reasons.some((r) => r.text.includes("past the baseline end")) && slipped.progress.daysAhead === -15,
    `the forecast end more than 10 working days past the baseline end: Off track (${slipped.progress.daysAhead})`,
);
const lenient = projectHealth({
    project,
    plan: plan(
        base.map((i) =>
            i.id === "Build" ? { ...i, endDate: "2027-03-05", status: "in_progress" as const } : i.type !== "phase" ? { ...i, status: "done" as const } : i,
        ),
    ),
    baseline: plan(base),
    today: "2027-01-25",
    settings: readHealthSettings({ endSlipDays: 30 }),
});
assert(
    !lenient.reasons.some((r) => r.text.includes("past the baseline end")),
    "thresholds are project settings: with 30 days allowed, the same slip is not Off track",
);
assert(
    readHealthSettings({ endSlipDays: 30, progressGapPoints: "x" }).endSlipDays === 30 &&
        readHealthSettings({ progressGapPoints: "x" }).progressGapPoints === 10,
    "settings: stored values used, missing or invalid ones fall back to the spec's",
);

const redOffPath = projectHealth({
    project,
    plan: plan(base),
    baseline: plan(base),
    today: "2027-01-05",
    blockers: [{ itemId: "Design", title: "Waiting on brand assets", red: true }],
});
assert(
    redOffPath.level === "at_risk" && redOffPath.reasons.some((r) => r.text.startsWith("A red blocker")),
    "a red blocker on a non critical task: At risk (M10 supplies blockers)",
);
const redOnPath = projectHealth({
    project,
    plan: plan(base),
    baseline: plan(base),
    today: "2027-01-05",
    blockers: [{ itemId: "Design", title: "Waiting on brand assets", red: true }],
    critical: new Set(["Design"]),
});
assert(redOnPath.level === "off_track", "a red blocker on the critical path: Off track");

const inProg = base.map((i) => (i.type === "task" ? { ...i, status: "in_progress" as const } : i));
const stale = projectHealth({ project, plan: plan(inProg), baseline: plan(base), today: "2027-01-05", staleTaskIds: ["Design", "Build"] });
assert(
    stale.basedOnOutdated && stale.reasons.some((r) => r.text.includes("no recent update")),
    "more than half of in progress tasks stale: Based on outdated updates (M08 supplies stale tasks)",
);

const future = projectHealth({ project: { startDate: "2027-01-10", endDate: null }, plan: plan(base), baseline: plan(base), today: "2027-01-04" });
assert(future.level === "on_track" && future.startsIn === 6, `a project that hasn't started: On track and "Starts in 6 days" (${future.startsIn})`);

const ms = projectHealth({
    project,
    plan: plan(base.map((i) => (i.id === "Design review" ? { ...i, startDate: "2027-01-21", endDate: "2027-01-21" } : i))),
    baseline: plan(base),
    today: "2027-01-05",
});
assert(
    ms.nextMilestones[0]?.state === "at_risk" && ms.nextMilestones[0].baselineDate === "2027-01-18",
    "a milestone moved past its baseline date shows At risk",
);
