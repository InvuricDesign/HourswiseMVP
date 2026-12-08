import { dueDuringLeave, leaveDaysIn } from "../domain/availability";
import { projectHealth } from "../domain/health";
import { PlanGraph, WorkCalendar, normaliseItem } from "../domain/plan";
import { type RiskItem, blockerDelay, canBecomeClientAction, isRed, ratingOf, riskRating } from "../domain/risk";
import { ok } from "../result";
import { AvailabilityService, ProgressService, RiskService } from "./execution-services";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const cal = new WorkCalendar();
const task = (id: string, s: string, e: string, extra = {}) =>
    normaliseItem({ id, type: "task", title: id, parentId: "p", startDate: s, endDate: e, ...extra });
const risk = (over: Partial<RiskItem>): RiskItem => ({
    id: "r1",
    projectId: "p1",
    type: "blocker",
    title: "Waiting for brand assets",
    description: null,
    status: "open",
    ownerId: null,
    likelihood: null,
    impact: null,
    severity: "medium",
    waitingOn: "client",
    waitingOnUserId: null,
    waitingOnText: null,
    outcome: null,
    targetDate: null,
    origin: "task",
    linkedItemIds: ["Design"],
    openedAt: "2027-01-04T09:00:00Z",
    closedAt: null,
    createdBy: "u1",
    createdAt: "2027-01-04T09:00:00Z",
    ...over,
});

/* ----------------------------- M08.01 how progress adds up ----------------------------- */
{
    const items = [normaliseItem({ id: "p", type: "phase", title: "p" }), task("A", "2027-01-04", "2027-01-08"), task("B", "2027-01-04", "2027-01-08")];
    const now = items.map((i) =>
        i.id === "A" ? { ...i, status: "done" as const } : i.id === "B" ? { ...i, status: "in_progress" as const, percentComplete: 40 } : i,
    );
    const h = projectHealth({
        project: { startDate: "2027-01-04", endDate: "2027-01-08" },
        plan: { items: now, dependencies: [] },
        baseline: { items, dependencies: [] },
        today: "2027-01-11",
    });
    assert(h.progress.actual === 70, `two equal tasks, one Done and one In progress at 40%: actual complete is 70% (${h.progress.actual})`);
    const noPct = projectHealth({
        project: { startDate: null, endDate: null },
        plan: { items: items.map((i) => (i.id === "A" ? { ...i, status: "in_progress" as const } : i)), dependencies: [] },
        baseline: { items, dependencies: [] },
        today: "2027-01-11",
    });
    assert(noPct.progress.actual === 25, `In progress without a percent counts 50% (${noPct.progress.actual})`);
    const effort = projectHealth({
        project: { startDate: null, endDate: null },
        plan: { items: items.map((i) => (i.id === "A" ? { ...i, status: "done" as const, effortHours: 60 } : i)), dependencies: [] },
        baseline: { items, dependencies: [] },
        today: "2027-01-11",
    });
    assert(effort.progress.actual === 75, `weighted by effort where set (60 hours against 5 days at 4 hours): ${effort.progress.actual}%`);
}

/* ----------------------------- M10.02 ratings and red blockers ----------------------------- */
{
    assert(
        riskRating("high", "high") === "critical" &&
            riskRating("high", "medium") === "high" &&
            riskRating("medium", "medium") === "medium" &&
            riskRating("low", "low") === "low",
        "risk grid: High and High is Critical; High with Medium is High",
    );
    assert(ratingOf({ type: "issue", severity: "critical", likelihood: null, impact: null }) === "critical", "issues and blockers are rated by severity");
    const crit = new Set(["Design"]);
    assert(isRed(risk({}), { critical: crit, cal, today: "2027-01-04", redAfterDays: 2 }), "given a Medium blocker on a critical path task, then it is red");
    assert(
        !isRed(risk({ linkedItemIds: ["Other"] }), { critical: crit, cal, today: "2027-01-05", redAfterDays: 2 }),
        "a Medium blocker off the critical path, open 1 day: not red",
    );
    assert(isRed(risk({ linkedItemIds: ["Other"] }), { critical: crit, cal, today: "2027-01-08", redAfterDays: 2 }), "open more than 2 working days: red");
    assert(isRed(risk({ linkedItemIds: [], severity: "high" }), { critical: crit, cal, today: "2027-01-04", redAfterDays: 2 }), "High severity: red");
    assert(canBecomeClientAction(risk({})), "a blocker waiting on the client offers Create client action");
}

/* ----------------------------- M10.04 delay and affected work ----------------------------- */
{
    const items = [
        task("Design", "2027-01-04", "2027-01-08"),
        task("Build", "2027-01-11", "2027-01-15"),
        task("QA", "2027-01-18", "2027-01-19"),
        task("Side", "2027-01-04", "2027-01-05"),
    ];
    const deps = [
        { id: "d1", predecessorId: "Design", successorId: "Build" },
        { id: "d2", predecessorId: "Build", successorId: "QA" },
    ];
    const graph = new PlanGraph(items, deps, cal);
    const critical = graph.analyse().critical;
    const d = blockerDelay(risk({ openedAt: "2027-01-04T09:00:00Z" }), graph, critical, cal, "2027-01-07");
    assert(
        d.daysBlocked === 3 && d.endDateEffect === 3 && d.affected.map((a) => a.id).join() === "Design,Build,QA",
        `a critical path task blocked 3 working days shows 3 days of delay, its dependents, and the end moving 3 (${d.daysBlocked}, ${d.endDateEffect}, ${d.affected.map((a) => a.id)})`,
    );
    const side = blockerDelay(risk({ linkedItemIds: ["Side"] }), graph, critical, cal, "2027-01-07");
    assert(side.endDateEffect === 0 && side.affected.length === 1, "off the critical path the end date doesn't move");
}

/* ----------------------------- M12.01 leave ----------------------------- */
{
    const e = { id: "l1", userId: "priya", fromDate: "2027-01-12", toDate: "2027-01-14", halfDay: false, kind: "leave" as const, note: null, createdBy: null };
    const due = dueDuringLeave(e, [
        task("Wireframes", "2027-01-11", "2027-01-13", { ownerId: "priya" }),
        task("Copy", "2027-01-12", "2027-01-14", { ownerId: "priya" }),
        task("Other", "2027-01-12", "2027-01-13", { ownerId: "rohan" }),
    ]);
    assert(due.map((d) => d.title).join() === "Wireframes,Copy", "tasks owned by the person and due during their leave are found");
    assert(leaveDaysIn([e], "priya", "2027-01-11", "2027-01-15", cal) === 3, "leave days counted in working days");
}

/* ----------------------------- Services ----------------------------- */
(async () => {
    const user = { id: "u1", email: "a@x.com", emailVerified: true, fullName: "Ankit" } as never;
    const company = { id: "c1", name: "Invuric", role: "admin", settings: {}, timezone: "Asia/Kolkata" } as never;
    const ctx = { user, company };
    const notes: { type: string; recipients: string[]; title: string; body?: string | null }[] = [];
    const notifications = { notify: async (_s: unknown, e: { type: string; recipients: string[]; title: string; body?: string | null }) => notes.push(e) };
    const history = { recordPatch: async () => undefined, recordEvent: async () => undefined };
    const store = new Map<string, RiskItem>();
    const riskRepo = {
        list: async () => [...store.values()],
        find: async (id: string) => store.get(id) ?? null,
        openBlockers: async () => new Map(),
        mine: async () => [],
        create: async (_c: string, by: string, r: Omit<RiskItem, "id">) => {
            const id = `r${store.size + 1}`;
            store.set(id, { ...risk({}), ...r, id, status: r.status ?? "open", createdBy: by, outcome: r.outcome ?? null } as RiskItem);
            return ok({ id });
        },
        update: async (id: string, patch: Partial<RiskItem>) => {
            store.set(id, { ...store.get(id)!, ...patch });
            return ok(null);
        },
        remove: async () => ok(null),
        projectPms: async () => ["pm1"],
    };
    const plans = { load: async () => ({ items: [], dependencies: [] }), ownerChoices: async () => [], canApprove: async () => false };
    const projects = { findById: async () => ({ id: "p1", name: "Flick", companyId: "c1", healthSettings: {}, archivedAt: null }) };
    const risks = new RiskService(riskRepo as never, plans as never, notifications, history, projects);

    // M10.01: a task marked Blocked raises a blocker linked to it, waiting on the client; the PM is told.
    const progressRepo = {
        update: async () => ({
            ok: true as const,
            projectId: "p1",
            companyId: "c1",
            ownerId: "u1",
            previousStatus: "in_progress",
            previousBy: "u1",
            title: "Design",
        }),
        updates: async () => [],
    };
    const progress = new ProgressService(progressRepo, risks, notifications);
    const blocked = await progress.update(ctx, "Design", {
        status: "blocked",
        source: "my_work",
        blocked: { reason: "waiting for Flick's brand assets", waitingOn: "client" },
    });
    const b = blocked.ok && blocked.data.blockerId ? store.get(blocked.data.blockerId) : null;
    assert(
        !!b &&
            b.linkedItemIds[0] === "Design" &&
            b.waitingOn === "client" &&
            canBecomeClientAction(b) &&
            notes.some((n) => n.type === "blocker_raised" && n.recipients.includes("pm1")),
        "a task marked Blocked waiting on the client creates a linked blocker; the PM sees Create client action and is told",
    );
    const noReason = await progress.update(ctx, "Design", { status: "blocked", source: "my_work" });
    assert(!noReason.ok, "Blocked asks for a reason first");
    const refused = await new ProgressService(
        { ...progressRepo, update: async () => ({ ok: false as const, reason: "not_owner" }) },
        risks,
        notifications,
    ).update(ctx, "X", { status: "done", source: "task" });
    assert(!refused.ok && refused.error.message.includes("owner"), "only the owner or the PM can update a task's progress");
    const other = new ProgressService(
        {
            ...progressRepo,
            update: async () => ({
                ok: true as const,
                projectId: "p1",
                companyId: "c1",
                ownerId: "rohan",
                previousStatus: "done",
                previousBy: "rohan",
                title: "Build",
            }),
        },
        risks,
        notifications,
    );
    await other.update(ctx, "Build", { status: "in_progress", source: "pm" });
    assert(
        notes.some((n) => n.type === "task_progress_changed" && n.recipients[0] === "rohan"),
        "when the PM changes someone's task, the owner is told",
    );

    // M10.03: Resolve asks for the outcome first; only the PM accepts or closes.
    const noOutcome = await risks.setStatus(ctx, blocked.ok ? blocked.data.blockerId! : "", "resolved", "");
    assert(!noOutcome.ok && noOutcome.error.message.includes("resolved"), "Resolve without an outcome asks for the outcome first");
    const closeAsMember = await risks.setStatus(ctx, blocked.ok ? blocked.data.blockerId! : "", "closed");
    assert(!closeAsMember.ok && closeAsMember.error.code === "pm_only", "only the PM can close an item");
    const resolved = await risks.setStatus(ctx, blocked.ok ? blocked.data.blockerId! : "", "resolved", "Assets arrived on 12 Jan");
    assert(resolved.ok && store.get(blocked.ok ? blocked.data.blockerId! : "")?.outcome === "Assets arrived on 12 Jan", "Resolve with an outcome records it");
    const missing = await risks.raise(ctx, "p1", { type: "risk", title: "Vendor API late" });
    assert(!missing.ok, "a risk needs likelihood and impact");

    // M12.01: leave over due work tells the project's PMs, naming the tasks.
    notes.length = 0;
    const availability = new AvailabilityService(
        {
            availability: async () => [],
            saveAvailability: async () => ok(null),
            leave: async () => [],
            addLeave: async () => ok({ id: "l1" }),
            removeLeave: async () => ok(null),
            canManagePerson: async () => true,
            projectsOf: async () => [{ id: "p1", name: "Flick", pmIds: ["pm1"] }],
        },
        {
            loadMany: async () =>
                new Map([
                    [
                        "p1",
                        {
                            items: [
                                task("Wireframes", "2027-01-11", "2027-01-13", { ownerId: "priya" }),
                                task("Copy", "2027-01-12", "2027-01-14", { ownerId: "priya" }),
                            ],
                            dependencies: [],
                        },
                    ],
                ]),
        },
        notifications,
    );
    const added = await availability.addLeave(ctx, {
        userId: "priya",
        fromDate: "2027-01-12",
        toDate: "2027-01-14",
        halfDay: false,
        kind: "leave",
        note: null,
    });
    const pmNote = notes.find((n) => n.type === "leave_over_due_work");
    assert(
        added.ok && added.data.dueTasks === 2 && !!pmNote && pmNote.recipients[0] === "pm1" && pmNote.body === "Wireframes, Copy",
        "leave for 3 days with 2 tasks due: the PM is told, naming both tasks",
    );
    assert(
        notes.some((n) => n.type === "leave_added" && n.recipients[0] === "priya"),
        "leave added for someone else tells them",
    );
    const backwards = await availability.addLeave(ctx, {
        userId: "priya",
        fromDate: "2027-01-14",
        toDate: "2027-01-12",
        halfDay: false,
        kind: "leave",
        note: null,
    });
    assert(!backwards.ok, "the last day can't be before the first");

    console.log(failed ? `\n${failed} execution checks failed` : "\nall execution checks passed");
})();
