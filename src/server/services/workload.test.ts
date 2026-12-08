/**
 * Spec C Part 3: workload (M12.02, M12.03), capacity forecast (M12.04), suggestions (M12.05), reassignment (M09.03)
 * and variance (M08.07). The database side is checked in supabase/checks/20261215090000_workload.sql.
 */
import { MemoryPlanRepository } from "../adapters/memory/plan-repository";
import type { CompanyRecord } from "../domain/company";
import { PlanGraph, WorkCalendar, addDays, normaliseItem } from "../domain/plan";
import type { ProjectRecord } from "../domain/project";
import {
    type WorkloadPerson,
    type WorkloadTask,
    dailyHours,
    fixCandidates,
    forecastFlags,
    levelOf,
    roleSummary,
    slips,
    varianceSeries,
    weekStarts,
    workload,
} from "../domain/workload";
import { ok } from "../result";
import { WorkloadService } from "./capacity-service";
import { PlanService } from "./plan-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const cal = new WorkCalendar();
const MON = "2027-01-04";
const person = (userId: string, name: string, roleTitle: string | null = "Designer", hoursPerDay: number | null = 8): WorkloadPerson => ({
    userId,
    name,
    roleTitle,
    workingDays: null,
    hoursPerDay,
});
const task = (over: Partial<WorkloadTask> & Pick<WorkloadTask, "ownerId">): WorkloadTask => ({
    id: "t1",
    projectId: "A",
    projectName: "Project A",
    title: "Task",
    type: "task",
    status: "in_progress",
    startDate: MON,
    endDate: "2027-01-08",
    effortHours: null,
    visible: true,
    ...over,
});
const run = (people: WorkloadPerson[], tasks: WorkloadTask[], weeks = [MON], leave: Parameters<typeof workload>[0]["leave"] = []) =>
    workload({ people, tasks, leave, holidays: [], workspaceDays: [0, 1, 2, 3, 4], weeks });

/* ------------------------------ M12.02 Effort per task ------------------------------ */
{
    const d = dailyHours({ startDate: "2027-01-04", endDate: "2027-01-05", effortHours: 6 }, cal);
    assert(d.perDay === 3 && !d.estimated, "M12.02 AC: a 2 working day task with 6 hours adds 3 hours to each day");
    const e = dailyHours({ startDate: "2027-01-04", endDate: "2027-01-05", effortHours: null }, cal);
    assert(e.perDay === 4 && e.estimated, "a task without effort counts 4 hours a day, marked Estimated");
    const rows = run([person("u1", "Asha")], [task({ ownerId: "u1", startDate: "2027-01-08", endDate: "2027-01-11", effortHours: 6 })]);
    assert(rows[0].cells[0].booked === 3, "effort is spread across the weekend into the next week");
}

/* ------------------------------ M12.03 Workload ------------------------------ */
{
    const rows = run(
        [person("priya", "Priya")],
        [
            task({ id: "a1", ownerId: "priya", effortHours: 30 }),
            task({ id: null, projectId: null, projectName: null, title: null, ownerId: "priya", effortHours: 15, visible: false }),
        ],
    );
    const c = rows[0].cells[0];
    assert(c.capacity === 40 && c.booked === 45 && c.percent === 113 && c.level === "busy", "M12.03 AC: 30 + 15 hours in a 40 hour week is Busy at 113%");
    assert(c.otherHours === 15 && c.tasks.length === 1 && c.tasks[0].id === "a1", "M12.03 AC: 15 hours on other projects, with no detail of project B");
    assert(
        levelOf(27, 40, 0, 5) === "available" && levelOf(28, 40, 0, 5) === "partly" && levelOf(40, 40, 0, 5) === "partly" && levelOf(41, 40, 0, 5) === "busy",
        "colours at 70% and 100%",
    );
    const leave = [
        { id: "l", userId: "priya", fromDate: "2027-01-04", toDate: "2027-01-06", halfDay: false, kind: "leave" as const, note: null, createdBy: null },
    ];
    const away = run([person("priya", "Priya")], [task({ ownerId: "priya", effortHours: 10 })], [MON], leave)[0].cells[0];
    assert(away.level === "leave" && away.capacity === 16, "more than half the week on leave shows On leave, and leave removes capacity");
    const done = run([person("priya", "Priya")], [task({ ownerId: "priya", status: "done", effortHours: 20 })])[0].cells[0];
    assert(done.booked === 0, "done work doesn't count");
    assert(weekStarts("2027-01-06", 2).join() === "2027-01-04,2027-01-11", "weeks start on Monday");
}

/* ------------------------------ M12.04 Forecast ------------------------------ */
{
    const weeks = weekStarts(MON, 4);
    // Week 3 (18 Jan): Priya has 52 hours (130%), Ananya 20 (50%).
    const rows = run(
        [person("priya", "Priya"), person("ananya", "Ananya"), person("dev", "Dev", "Developer")],
        [
            task({ id: "p3", ownerId: "priya", startDate: "2027-01-18", endDate: "2027-01-22", effortHours: 52 }),
            task({ id: "a3", ownerId: "ananya", startDate: "2027-01-18", endDate: "2027-01-22", effortHours: 20 }),
        ],
        weeks,
    );
    const roles = roleSummary(rows);
    const designers = roles.find((r) => r.roleTitle === "Designer")!.weeks[2];
    assert(designers.needed === 72 && designers.available === 80 && designers.short === 0, "Designers together still have room in week 3");
    const tight = run(
        [person("priya", "Priya")],
        [task({ id: "p3", ownerId: "priya", startDate: "2027-01-18", endDate: "2027-01-22", effortHours: 52 })],
        weeks,
    );
    const tr = roleSummary(tight).find((r) => r.roleTitle === "Designer")!.weeks[2];
    assert(
        tr.short === 12 && tr.overloaded.join() === "Priya",
        "M12.04 AC: designers at 130% in week 3 show the Designer role short by the extra hours, with the people named",
    );
    const flags = forecastFlags(
        tight,
        roleSummary(tight),
        [{ id: "u", projectId: "A", projectName: "Project A", title: "Icons", startDate: "2027-01-12" }],
        MON,
    );
    assert(
        flags.some((f) => f.kind === "person_over" && f.text.includes("Priya is at 130%")) &&
            flags.some((f) => f.kind === "role_short") &&
            flags.some((f) => f.kind === "unowned" && f.itemId === "u"),
        "flags: a person over 100%, a role short, and a task with no owner in the next 4 weeks",
    );
    assert(
        forecastFlags(tight, [], [{ id: "late", projectId: "A", projectName: "A", title: "Later", startDate: "2027-03-01" }], MON).every(
            (f) => f.kind !== "unowned",
        ),
        "unowned work beyond 4 weeks isn't flagged",
    );
}

/* ------------------------------ M12.05 Suggestion candidates ------------------------------ */
{
    const items = [
        normaliseItem({ id: "ph", type: "phase", title: "Design" }),
        normaliseItem({
            id: "big",
            type: "task",
            title: "Checkout design",
            parentId: "ph",
            startDate: MON,
            endDate: "2027-01-08",
            effortHours: 30,
            ownerId: "priya",
        }),
        normaliseItem({ id: "side", type: "task", title: "Icons", parentId: "ph", startDate: MON, endDate: "2027-01-08", effortHours: 20, ownerId: "priya" }),
        normaliseItem({ id: "end", type: "milestone", title: "Launch", parentId: "ph", startDate: "2027-01-11", endDate: "2027-01-11" }),
    ];
    const deps = [{ id: "d", predecessorId: "big", successorId: "end" }];
    const plan = { items, dependencies: deps };
    const a = new PlanGraph(items, deps, cal).analyse();
    const rows = run(
        [person("priya", "Priya"), person("ananya", "Ananya"), person("dev", "Dev", "Developer")],
        [
            task({ id: "big", ownerId: "priya", effortHours: 30 }),
            task({ id: "side", title: "Icons", ownerId: "priya", effortHours: 20 }),
            task({ id: "x", ownerId: "ananya", effortHours: 10 }),
        ],
    );
    const c = fixCandidates({ rows, projectId: "A", members: new Set(["priya", "ananya", "dev"]), plan, critical: a.critical, slack: a.slack, cal });
    assert(
        c.length > 0 && c.every((x) => x.kind !== "reassign" || (x.toId === "ananya" && x.toAfter <= 100)),
        "reassignments only go to someone with the same role title who stays at or under 100%",
    );
    assert(!c.some((x) => x.kind === "shift" && x.itemId === "big"), "a critical path task is never shifted");
    assert(
        c.some((x) => x.kind === "shift" && x.itemId === "side"),
        "a task with slack can shift later",
    );
}

/* ------------------------------ M08.07 Variance ------------------------------ */
{
    // 10 January 2030 is a Thursday, so 10 to 15 January skips a weekend.
    const base = {
        items: [normaliseItem({ id: "m", type: "milestone", title: "Design sign off", startDate: "2030-01-10", endDate: "2030-01-10" })],
        dependencies: [],
    };
    const now = {
        items: [normaliseItem({ id: "m", type: "milestone", title: "Design sign off", startDate: "2030-01-15", endDate: "2030-01-15" })],
        dependencies: [],
    };
    const s = slips(base, now, cal);
    assert(s.length === 1 && s[0].daysLate === 3, "M08.07 AC: a milestone moved from 10 to 15 January without a new baseline is 3 working days late");
    const b2 = {
        items: [
            normaliseItem({ id: "t1", type: "task", title: "One", startDate: "2027-01-04", endDate: "2027-01-08" }),
            normaliseItem({ id: "t2", type: "task", title: "Two", startDate: "2027-01-11", endDate: "2027-01-15" }),
        ],
        dependencies: [],
    };
    const cur = {
        items: [
            { ...b2.items[0], status: "done" as const },
            { ...b2.items[1], status: "in_progress" as const, percentComplete: 40 },
        ],
        dependencies: [],
    };
    const series = varianceSeries({
        baseline: b2,
        current: cur,
        updates: [{ itemId: "t1", status: "done", percent: 100, at: "2027-01-07T10:00:00Z" }],
        today: "2027-01-13",
        cal,
    });
    const jan6 = series.find((p) => p.day === "2027-01-06");
    const jan7 = series.find((p) => p.day === "2027-01-07");
    assert(series[0].day === "2027-01-04" && series.at(-1)!.day === "2027-01-13", "the line runs from the baseline start to today");
    assert(jan6?.actual === 0 && jan7?.actual === 50, "past days use the progress log as it stood that day");
    assert(series.at(-1)!.actual === 70 && series.at(-1)!.planned === 80, "today uses the plan as it is now (Done plus 40%)");
}

/* ------------------------------ M09.03 Reassignment ------------------------------ */
(async () => {
    const ROHAN = "11111111-1111-4111-8111-111111111111";
    const PRIYA = "22222222-2222-4222-8222-222222222222";
    const PM = "33333333-3333-4333-8333-333333333333";
    const repo = new MemoryPlanRepository();
    repo.owners = [
        { userId: ROHAN, name: "Rohan", email: "r@x", role: "member" },
        { userId: PRIYA, name: "Priya", email: "p@x", role: "member" },
        { userId: PM, name: "Ankit", email: "a@x", role: "pm" },
    ];
    repo.items = [
        normaliseItem({ id: "ph", type: "phase", title: "Build" }),
        normaliseItem({ id: "t", type: "task", title: "API", parentId: "ph", startDate: MON, endDate: "2027-01-08", ownerId: ROHAN }),
    ];
    const patches: { before: unknown; after: unknown }[] = [];
    const notified: { type: string; recipients: string[]; body?: string | null }[] = [];
    const project = { id: "p1", companyId: "c1", name: "Booking", kind: "client", status: "active", planChanges: null } as unknown as ProjectRecord;
    const plans = new PlanService(
        repo,
        { findById: async () => project, setStatus: async () => ok(null) } as never,
        {} as never,
        {} as never,
        {
            recordEvent: async () => undefined,
            recordPatch: async (_c: unknown, _t: string, _id: string, before: unknown, after: unknown) => patches.push({ before, after }),
        } as never,
        { notify: async (_s: unknown, e: { type: string; recipients: string[]; body?: string | null }) => notified.push(e) },
        { audience: async () => [] },
    );
    const ctx = {
        user: { id: PM, email: "a@x", fullName: "Ankit", emailVerified: true },
        company: { id: "c1", name: "Acme", settings: {} } as unknown as CompanyRecord,
    };
    const r = await plans.reassign(ctx, "p1", ["t"], PRIYA, "Rohan is on leave");
    const mineRohan = await repo.assignedTo(ROHAN);
    const minePriya = await repo.assignedTo(PRIYA);
    assert(
        r.ok && mineRohan.length === 0 && minePriya.length === 1,
        "M09.03 AC: a task reassigned from Rohan to Priya leaves Rohan's My work and appears in Priya's",
    );
    assert(JSON.stringify(patches[0]) === JSON.stringify({ before: { ownerId: ROHAN }, after: { ownerId: PRIYA } }), "M09.03 AC: history keeps both owners");
    assert(
        notified.some((n) => n.type === "plan_assigned" && n.recipients.join() === PRIYA && (n.body ?? "").includes("Rohan is on leave")) &&
            notified.some((n) => n.type === "plan_reassigned" && n.recipients.join() === ROHAN),
        "both the previous and the new owner are told, with the note",
    );
    const outsider = await plans.reassign(ctx, "p1", ["t"], "44444444-4444-4444-8444-444444444444", null);
    assert(!outsider.ok, "only people on the project's team can take the work");

    // M12.05 AC: applying a suggestion records the reassignment and tells both people.
    patches.length = 0;
    notified.length = 0;
    repo.items = [
        normaliseItem({ id: "ph", type: "phase", title: "Design" }),
        normaliseItem({
            id: "big",
            type: "task",
            title: "Checkout design",
            parentId: "ph",
            startDate: MON,
            endDate: "2027-01-08",
            effortHours: 50,
            ownerId: ROHAN,
        }),
    ];
    const tasks: WorkloadTask[] = [
        task({ id: "big", projectId: "p1", ownerId: ROHAN, effortHours: 30 }),
        task({ id: null, projectId: null, projectName: null, title: null, visible: false, ownerId: ROHAN, effortHours: 20 }),
    ];
    let aiReason = "Rohan drops to 65% once both picks are applied.";
    const svc = new WorkloadService(
        {
            items: async () =>
                tasks.map((t) => ({
                    ...t,
                    startDate: weekStarts(new Date().toISOString().slice(0, 10), 1)[0],
                    endDate: addDays(weekStarts(new Date().toISOString().slice(0, 10), 1)[0], 4),
                })),
            unowned: async () => [],
        },
        {
            availability: async () => [
                { userId: ROHAN, workingDays: null, hoursPerDay: 8, timezone: null, roleTitle: "Designer" },
                { userId: PRIYA, workingDays: null, hoursPerDay: 8, timezone: null, roleTitle: "Designer" },
            ],
            leave: async () => [],
        },
        repo,
        plans,
        {
            status: async () => ({ available: true }),
            askJSON: async () => ({ ok: true, data: { picks: [{ candidate: 1, reason: aiReason }] } }),
        } as never,
    );
    const members = [
        { userId: ROHAN, name: "Rohan" },
        { userId: PRIYA, name: "Priya" },
    ];
    const own = await svc.suggest(ctx, "p1", members);
    assert(
        own.ok && own.data.suggestions.length === 1 && own.data.suggestions[0].reason === "",
        "live AI check 8 Dec: a reason with a number AI worked out itself is left out; the fix and its effect stay",
    );
    aiReason = "Priya has room.";
    const sugg = await svc.suggest(ctx, "p1", members);
    assert(sugg.ok && sugg.data.suggestions.length === 1 && sugg.data.suggestions[0].kind === "reassign", "suggestions come from the rules, explained");
    if (sugg.ok && sugg.data.suggestions[0]) {
        const applied = await svc.apply(ctx, "p1", members, sugg.data.suggestions[0].key);
        assert(
            applied.ok && patches.length === 1 && notified.filter((n) => n.type === "plan_assigned" || n.type === "plan_reassigned").length === 2,
            "M12.05 AC: an applied suggestion shows in history and both people are told",
        );
    }
    const none = await svc.apply(ctx, "p1", members, "reassign:nope:nope");
    assert(!none.ok, "a suggestion that no longer fits is refused");
    console.log(failed ? `\n${failed} failed` : "\nall workload checks passed");
})();
