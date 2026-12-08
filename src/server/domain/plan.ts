import { addDays, fromDay, toDay, weekdayOf } from "@/lib/plan-dates";

/**
 * Project plan domain (W02 TF02).
 *
 * A plan is a tree (phases contain milestones, deliverables and tasks) plus a directed
 * graph of finish to start dependencies. PlanGraph holds the graph algorithms:
 * cycle detection, topological order, critical path (CPM) and successor shifting.
 * All of them run in O(V + E).
 */

export type PlanItemType = "phase" | "milestone" | "deliverable" | "task";
export const ITEM_STATUSES = ["not_started", "in_progress", "done", "blocked", "cancelled"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];
export const STATUS_LABEL: Record<ItemStatus, string> = {
    not_started: "Not started",
    in_progress: "In progress",
    done: "Done",
    blocked: "Blocked",
    cancelled: "Cancelled",
};
export const PRIORITIES = ["high", "normal", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];
export type ChecklistEntry = { text: string; done: boolean };
/** Where an item came from: a person typed it, it delivers a document requirement, or AI suggested it. */
export type ItemBasis = "manual" | "document" | "suggested";

export type PlanItem = {
    id: string;
    parentId: string | null;
    type: PlanItemType;
    title: string;
    description: string | null;
    /** A project member (M07.06). */
    ownerId: string | null;
    /** A role AI suggested ("Designer") while no person is picked: shown as Unassigned. */
    ownerRole: string | null;
    sourceRequirement: string | null;
    startDate: string | null; // YYYY-MM-DD, inclusive
    endDate: string | null; // YYYY-MM-DD, inclusive; a milestone's equals its start
    sortOrder: number;
    createdByAi: boolean;
    status: ItemStatus;
    priority: Priority;
    effortHours: number | null;
    /** M08.01: percent complete in steps of 10, for tasks in progress (or blocked part way). */
    percentComplete: number | null;
    clientVisible: boolean;
    checklist: ChecklistEntry[];
    basis: ItemBasis;
    /** "pending" while an AI draft item waits for review; null once it is part of the plan. */
    review: "pending" | null;
    assumptionRefs: number[];
    /** Linked requirements (M06.07). */
    requirementIds: string[];
};

export type PlanDependency = { id: string; predecessorId: string; successorId: string; lagDays?: number };

export type PlanSnapshot = { items: PlanItem[]; dependencies: PlanDependency[] };

export type BaselineKind = "approval" | "apply_now" | "change_request";
export type BaselineRecord = {
    reason: string | null;
    agreedByUser: string | null;
    agreedByName: string | null;
    agreedHow: "email" | "call" | "meeting" | "other" | null;
    agreedOn: string | null;
    attachmentPath: string | null;
    changes: string[];
};
export type Baseline = {
    version: number;
    approvedAt: string;
    approvedByName: string | null;
    kind: BaselineKind;
    record: BaselineRecord;
    clientResponse: { response: string; by: string; at: string } | null;
    snapshot: PlanSnapshot;
};

/** The plan itself: draft items waiting for review are shown beside it but are not part of it. */
export const inPlan = (s: PlanSnapshot): PlanSnapshot => {
    const items = s.items.filter((i) => i.review === null);
    const ids = new Set(items.map((i) => i.id));
    return { items, dependencies: s.dependencies.filter((d) => ids.has(d.predecessorId) && ids.has(d.successorId)) };
};

/** Fills fields an older stored snapshot may not have (baselines saved before M07). */
export const normaliseItem = (i: Partial<PlanItem> & Pick<PlanItem, "id" | "type" | "title">): PlanItem => ({
    parentId: null,
    description: null,
    ownerId: null,
    ownerRole: (i as { ownerName?: string | null }).ownerName ?? null,
    sourceRequirement: null,
    startDate: null,
    endDate: null,
    sortOrder: 0,
    createdByAi: false,
    status: "not_started",
    priority: "normal",
    effortHours: null,
    percentComplete: null,
    clientVisible: i.type !== "task",
    checklist: [],
    basis: "manual",
    review: null,
    assumptionRefs: [],
    requirementIds: [],
    ...i,
});

/* --------------------------------- Dates ---------------------------------- */

export { addDays, fromDay, toDay, weekdayOf };

/**
 * Working day calendar from the workspace's working days. Converts dates to working
 * day indexes in O(1) (whole weeks plus a 7 entry prefix table), so slack and
 * durations ignore weekends and days off.
 */
export class WorkCalendar {
    private readonly isWork: boolean[];
    private readonly perWeek: number;
    /** prefix[k] = working days among the first k days of a Monday-based week. */
    private readonly prefix: number[];
    /** Holidays that fall on working days, as sorted day numbers (binary search keeps index() O(log h)). */
    private readonly holidays: number[];
    private readonly holidaySet: ReadonlySet<number>;

    /** Holidays are YYYY-MM-DD dates; working day calculations skip them (Product Definition 8.8, M02.02). */
    constructor(workingWeekdays: number[] = [0, 1, 2, 3, 4], holidays: readonly string[] = []) {
        const set = new Set(workingWeekdays.length ? workingWeekdays : [0, 1, 2, 3, 4]);
        this.isWork = Array.from({ length: 7 }, (_, i) => set.has(i));
        this.perWeek = this.isWork.filter(Boolean).length;
        this.prefix = [0];
        for (let i = 0; i < 7; i++) this.prefix.push(this.prefix[i] + (this.isWork[i] ? 1 : 0));
        this.holidays = [...new Set(holidays.map(toDay))].filter((d) => Number.isFinite(d) && this.isWork[weekdayOf(d)]).sort((a, b) => a - b);
        this.holidaySet = new Set(this.holidays);
    }

    isWorkingDay(day: number) {
        return this.isWork[weekdayOf(day)] && !this.holidaySet.has(day);
    }

    /** Working days strictly before `day` (counted from the Monday 1969-12-29). */
    index(day: number) {
        const fromMonday = day + 3;
        const weeks = Math.floor(fromMonday / 7);
        return weeks * this.perWeek + this.prefix[fromMonday - weeks * 7] - this.holidaysBefore(day);
    }

    /** Working days from `start` to `end`, both included (the duration of a task). */
    workingDaysBetween(start: number, end: number) {
        return end < start ? 0 : this.index(end + 1) - this.index(start);
    }

    /** The first working day on or after `day`. */
    nextWorkingDay(day: number) {
        for (let d = day; d < day + 400; d++) if (this.isWorkingDay(d)) return d;
        return day;
    }

    /** The day `n` working days after `day` (n >= 0), starting from a working day. */
    addWorkingDays(day: number, n: number) {
        let d = this.nextWorkingDay(day);
        for (let left = n; left > 0;) {
            d++;
            if (this.isWorkingDay(d)) left--;
        }
        return d;
    }

    private holidaysBefore(day: number) {
        let lo = 0;
        let hi = this.holidays.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (this.holidays[mid] < day) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }
}

/** Items that sit on the timeline themselves (phases are drawn from their children). */
export const isScheduled = (item: PlanItem): item is PlanItem & { startDate: string; endDate: string } =>
    item.type !== "phase" && item.startDate !== null && item.endDate !== null;

export type ScheduleAnalysis = {
    /** Items with zero slack: any delay moves the plan's end date. */
    critical: ReadonlySet<string>;
    /** Days an item can slip without delaying the plan. */
    slack: ReadonlyMap<string, number>;
    /** Dependencies where the successor starts before its predecessor finishes. */
    violations: PlanDependency[];
    start: string | null;
    end: string | null;
};

export type DateChange = { id: string; startDate: string; endDate: string };

export type ApprovalItem = { code: string; text: string; itemIds: string[] };
export type ApprovalCheck = { mustFix: ApprovalItem[]; outstanding: ApprovalItem[] };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export class PlanGraph {
    private readonly byId: Map<string, PlanItem>;
    private readonly successors = new Map<string, Set<string>>();
    private readonly predecessors = new Map<string, Set<string>>();
    private readonly lag = new Map<string, number>();

    constructor(
        readonly items: PlanItem[],
        readonly dependencies: PlanDependency[],
        private readonly calendar: WorkCalendar = new WorkCalendar(),
    ) {
        this.byId = new Map(items.map((i) => [i.id, i]));
        for (const d of dependencies) {
            if (!this.byId.has(d.predecessorId) || !this.byId.has(d.successorId)) continue;
            (this.successors.get(d.predecessorId) ?? this.successors.set(d.predecessorId, new Set()).get(d.predecessorId)!).add(d.successorId);
            (this.predecessors.get(d.successorId) ?? this.predecessors.set(d.successorId, new Set()).get(d.successorId)!).add(d.predecessorId);
            this.lag.set(`${d.predecessorId}>${d.successorId}`, Math.max(0, d.lagDays ?? 0));
        }
    }

    get(id: string) {
        return this.byId.get(id);
    }

    successorsOf(id: string): ReadonlySet<string> {
        return this.successors.get(id) ?? new Set();
    }

    predecessorsOf(id: string): ReadonlySet<string> {
        return this.predecessors.get(id) ?? new Set();
    }

    lagOf(predecessorId: string, successorId: string) {
        return this.lag.get(`${predecessorId}>${successorId}`) ?? 0;
    }

    /** The first day a successor may start: the next working day after the predecessor ends, plus the lag. */
    earliestStartAfter(predecessorEnd: string, lagDays: number): number {
        const cal = this.calendar;
        return cal.addWorkingDays(cal.nextWorkingDay(toDay(predecessorEnd) + 1), lagDays);
    }

    /**
     * Would linking predecessor -> successor create a loop?
     * True when the predecessor is already reachable from the successor (iterative DFS).
     */
    wouldCreateCycle(predecessorId: string, successorId: string): boolean {
        if (predecessorId === successorId) return true;
        const seen = new Set<string>();
        const stack = [successorId];
        while (stack.length) {
            const node = stack.pop()!;
            if (node === predecessorId) return true;
            if (seen.has(node)) continue;
            seen.add(node);
            for (const next of this.successorsOf(node)) stack.push(next);
        }
        return false;
    }

    /** The plain message for a refused link (M07.02): "This would make Design wait for itself." */
    loopMessage(predecessorId: string) {
        return `This would make ${this.get(predecessorId)?.title ?? "this item"} wait for itself.`;
    }

    /** Kahn's algorithm. Returns null if the graph has a cycle. */
    topologicalOrder(): string[] | null {
        const inDegree = new Map(this.items.map((i) => [i.id, this.predecessorsOf(i.id).size]));
        const queue = this.items.filter((i) => inDegree.get(i.id) === 0).map((i) => i.id);
        const order: string[] = [];
        for (let head = 0; head < queue.length; head++) {
            const node = queue[head];
            order.push(node);
            for (const next of this.successorsOf(node)) {
                const d = inDegree.get(next)! - 1;
                inDegree.set(next, d);
                if (d === 0) queue.push(next);
            }
        }
        return order.length === this.items.length ? order : null;
    }

    /** One loop, as item titles in order ("Design, Build, Design"), or null. Colours DFS, O(V + E). */
    findLoop(): string[] | null {
        const state = new Map<string, 1 | 2>();
        const parent = new Map<string, string>();
        for (const root of this.items) {
            if (state.has(root.id)) continue;
            const stack: [string, Iterator<string>][] = [[root.id, this.successorsOf(root.id)[Symbol.iterator]()]];
            state.set(root.id, 1);
            while (stack.length) {
                const [node, it] = stack[stack.length - 1];
                const next = it.next();
                if (next.done) {
                    state.set(node, 2);
                    stack.pop();
                    continue;
                }
                const s = next.value;
                if (state.get(s) === 1) {
                    const loop = [s];
                    for (let n = node; n !== s; n = parent.get(n)!) loop.push(n);
                    loop.push(s);
                    return loop.reverse().map((id) => this.get(id)?.title ?? id);
                }
                if (!state.has(s)) {
                    state.set(s, 1);
                    parent.set(s, node);
                    stack.push([s, this.successorsOf(s)[Symbol.iterator]()]);
                }
            }
        }
        return null;
    }

    /** Phase dates are derived from their children: earliest start, latest end. */
    phaseSpan(phaseId: string): { startDate: string | null; endDate: string | null } {
        let min = Infinity;
        let max = -Infinity;
        for (const item of this.items) {
            if (item.parentId !== phaseId || !isScheduled(item)) continue;
            min = Math.min(min, toDay(item.startDate));
            max = Math.max(max, toDay(item.endDate));
        }
        return Number.isFinite(min) ? { startDate: fromDay(min), endDate: fromDay(max) } : { startDate: null, endDate: null };
    }

    /** Links whose successor starts before its predecessor (plus lag) allows: the successor is flagged. */
    private violationsOf(): PlanDependency[] {
        return this.dependencies.filter((d) => {
            const p = this.byId.get(d.predecessorId);
            const s = this.byId.get(d.successorId);
            return p && s && isScheduled(p) && isScheduled(s) && toDay(s.startDate) < this.earliestStartAfter(p.endDate, d.lagDays ?? 0);
        });
    }

    /**
     * Critical path method on the PM's planned dates.
     * Forward dates are the planned ones; a backward pass from the plan's end gives the
     * latest each item could finish. Slack = latest start minus planned start.
     */
    analyse(): ScheduleAnalysis {
        const scheduled = this.items.filter(isScheduled);
        const violations = this.violationsOf();
        if (scheduled.length === 0) return { critical: new Set(), slack: new Map(), violations, start: null, end: null };

        const start = Math.min(...scheduled.map((i) => toDay(i.startDate)));
        const end = Math.max(...scheduled.map((i) => toDay(i.endDate)));
        const order = this.topologicalOrder();
        const slack = new Map<string, number>();
        const critical = new Set<string>();
        if (!order) return { critical, slack, violations, start: fromDay(start), end: fromDay(end) };

        // Work in working day indexes so weekends and days off never count as slack.
        const cal = this.calendar;
        const startIdx = (i: { startDate: string }) => cal.index(cal.nextWorkingDay(toDay(i.startDate)));
        const endIdx = (i: { endDate: string }) => cal.index(toDay(i.endDate));
        const planEnd = Math.max(...scheduled.map(endIdx));
        const latestFinish = new Map<string, number>();
        for (let i = order.length - 1; i >= 0; i--) {
            const item = this.byId.get(order[i])!;
            if (!isScheduled(item)) continue;
            let lf = planEnd;
            for (const s of this.successorsOf(item.id)) {
                const succ = this.byId.get(s)!;
                if (!isScheduled(succ)) continue;
                const succLatestStart = latestFinish.get(s)! - (endIdx(succ) - startIdx(succ));
                lf = Math.min(lf, succLatestStart - 1 - this.lagOf(item.id, s));
            }
            latestFinish.set(item.id, lf);
            const itemSlack = Math.max(0, lf - endIdx(item));
            slack.set(item.id, itemSlack);
            if (itemSlack === 0) critical.add(item.id);
        }
        // Critical only means something along dependency chains; a lone item touching the end date isn't a path.
        for (const id of [...critical]) {
            const hasLink = this.successorsOf(id).size > 0 || this.predecessorsOf(id).size > 0;
            if (!hasLink && this.dependencies.length > 0) critical.delete(id);
        }
        return { critical, slack, violations, start: fromDay(start), end: fromDay(end) };
    }

    /** Items that now start too early for the work they wait on (M07.02): flagged, never moved on their own. */
    flagged(): string[] {
        return [...new Set(this.violationsOf().map((v) => v.successorId))];
    }

    /**
     * Shift dependents (M07.02): every flagged item moves later by the working days it is
     * early, and everything that depends on a moved item moves by at least the same number
     * of working days, so a chain keeps its shape. Durations are kept. One topological pass.
     * With no `from`, every flagged item in the plan is shifted.
     */
    shiftDependents(from?: string): DateChange[] {
        const order = this.topologicalOrder();
        if (!order) return [];
        const cal = this.calendar;
        let scope: Set<string> | null = null;
        if (from) {
            scope = new Set();
            const stack = [from];
            while (stack.length) {
                const n = stack.pop()!;
                for (const s of this.successorsOf(n)) if (!scope.has(s)) (scope.add(s), stack.push(s));
            }
        }
        const dates = new Map<string, { start: number; end: number }>();
        this.items.forEach((i) => isScheduled(i) && dates.set(i.id, { start: toDay(i.startDate), end: toDay(i.endDate) }));
        const shiftBy = new Map<string, number>(); // working days each item moved
        const changes: DateChange[] = [];

        for (const id of order) {
            if (scope && !scope.has(id)) continue;
            const item = this.byId.get(id)!;
            const current = dates.get(id);
            if (!current) continue;
            const startIdx = cal.index(cal.nextWorkingDay(current.start));
            let needed = 0;
            for (const p of this.predecessorsOf(id)) {
                const pd = dates.get(p);
                if (!pd) continue;
                const earliest = cal.index(this.earliestStartAfter(fromDay(pd.end), this.lagOf(p, id)));
                needed = Math.max(needed, earliest - startIdx, shiftBy.get(p) ?? 0);
            }
            if (needed <= 0) continue;
            const duration = cal.index(current.end) - startIdx;
            const newStart = cal.addWorkingDays(current.start, needed);
            const newEnd = item.type === "milestone" ? newStart : cal.addWorkingDays(newStart, Math.max(0, duration));
            dates.set(id, { start: newStart, end: newEnd });
            shiftBy.set(id, needed);
            changes.push({ id, startDate: fromDay(newStart), endDate: fromDay(newEnd) });
        }
        return changes;
    }

    /**
     * Approve plan (M07.07.S1): Must fix blocks approval; Outstanding planning items don't.
     * `requirements` are the project's open requirements, to list those no item delivers.
     */
    approvalCheck(
        project: { startDate: string | null; endDate: string | null },
        requirements: { id: string; code: string }[] = [],
        pendingDraftItems = 0,
    ): ApprovalCheck {
        const mustFix: ApprovalItem[] = [];
        const outstanding: ApprovalItem[] = [];
        const work = this.items.filter((i) => i.type !== "phase");
        if (work.length === 0) mustFix.push({ code: "empty", text: "Add at least one task, milestone or deliverable.", itemIds: [] });
        const backwards = work.filter((i) => i.startDate && i.endDate && i.endDate < i.startDate);
        if (backwards.length)
            mustFix.push({
                code: "end_before_start",
                text: `${plural(backwards.length, "item ends", "items end")} before ${backwards.length === 1 ? "it starts" : "they start"}: ${backwards.map((i) => i.title).join(", ")}.`,
                itemIds: backwards.map((i) => i.id),
            });
        const loop = this.findLoop();
        if (loop) mustFix.push({ code: "loop", text: `These items wait for each other in a loop: ${loop.join(", then ")}.`, itemIds: [] });
        const emptyPhases = this.items.filter((p) => p.type === "phase" && !this.items.some((i) => i.parentId === p.id));
        if (emptyPhases.length)
            mustFix.push({
                code: "empty_phase",
                text: `${emptyPhases.length === 1 ? "A phase has" : `${emptyPhases.length} phases have`} no items: ${emptyPhases.map((p) => p.title).join(", ")}. Add work or delete ${emptyPhases.length === 1 ? "it" : "them"}.`,
                itemIds: emptyPhases.map((p) => p.id),
            });

        const tasks = work.filter((i) => i.type === "task" && i.status !== "cancelled");
        const undated = tasks.filter((i) => !i.startDate || !i.endDate);
        if (undated.length)
            outstanding.push({ code: "no_dates", text: `${plural(undated.length, "task has", "tasks have")} no dates.`, itemIds: undated.map((i) => i.id) });
        const unowned = tasks.filter((i) => !i.ownerId);
        if (unowned.length)
            outstanding.push({ code: "no_owner", text: `${plural(unowned.length, "task has", "tasks have")} no owner.`, itemIds: unowned.map((i) => i.id) });
        const delivered = new Set(work.flatMap((i) => i.requirementIds));
        const missing = requirements.filter((r) => !delivered.has(r.id));
        if (missing.length)
            outstanding.push({
                code: "requirements",
                text: `${plural(missing.length, "requirement has", "requirements have")} no task or deliverable: ${missing
                    .slice(0, 6)
                    .map((r) => r.code)
                    .join(", ")}${missing.length > 6 ? " and more" : ""}.`,
                itemIds: [],
            });
        const outside = work.filter(
            (i) => (project.startDate && i.startDate && i.startDate < project.startDate) || (project.endDate && i.endDate && i.endDate > project.endDate),
        );
        if (outside.length)
            outstanding.push({
                code: "outside_dates",
                text: `${plural(outside.length, "item is", "items are")} outside the project dates.`,
                itemIds: outside.map((i) => i.id),
            });
        const flagged = this.flagged();
        if (flagged.length)
            outstanding.push({
                code: "flagged",
                text: `${plural(flagged.length, "item starts", "items start")} before the work ${flagged.length === 1 ? "it waits" : "they wait"} on is finished.`,
                itemIds: flagged,
            });
        if (pendingDraftItems > 0)
            outstanding.push({
                code: "unreviewed",
                text: `${plural(pendingDraftItems, "AI suggestion is", "AI suggestions are")} not reviewed yet.`,
                itemIds: [],
            });
        return { mustFix, outstanding };
    }

    /** @deprecated kept for older callers: the Must fix texts only. */
    approvalProblems(): string[] {
        return this.approvalCheck({ startDate: null, endDate: null }).mustFix.map((m) => m.text);
    }
}

/* ------------------------------ Baselines (M07.07, M07.08) ------------------------------ */

export type MovedItem = { id: string; title: string; type: PlanItemType; startDays: number; endDays: number };
export type PlanComparison = {
    added: { id: string; title: string; type: PlanItemType }[];
    removed: { id: string; title: string; type: PlanItemType }[];
    moved: MovedItem[];
    /** Working days the plan's end moved (positive: later). */
    endDays: number;
    endFrom: string | null;
    endTo: string | null;
};

const planEnd = (s: PlanSnapshot) => s.items.filter(isScheduled).reduce<string | null>((m, i) => (!m || i.endDate > m ? i.endDate : m), null);

/** Signed working days from a to b (b later is positive). */
export const workingDaysMoved = (cal: WorkCalendar, a: string, b: string) => cal.index(cal.nextWorkingDay(toDay(b))) - cal.index(cal.nextWorkingDay(toDay(a)));

/** What changed from one version of the plan to another: added, removed, moved (in working days), and the end date. */
export function comparePlans(from: PlanSnapshot, to: PlanSnapshot, cal: WorkCalendar = new WorkCalendar()): PlanComparison {
    const before = new Map(from.items.map((i) => [i.id, i]));
    const after = new Map(to.items.map((i) => [i.id, i]));
    const added = to.items.filter((i) => !before.has(i.id)).map(({ id, title, type }) => ({ id, title, type }));
    const removed = from.items.filter((i) => !after.has(i.id)).map(({ id, title, type }) => ({ id, title, type }));
    const moved: MovedItem[] = [];
    for (const b of to.items) {
        const a = before.get(b.id);
        if (!a || !isScheduled(a) || !isScheduled(b)) continue;
        const startDays = workingDaysMoved(cal, a.startDate, b.startDate);
        const endDays = workingDaysMoved(cal, a.endDate, b.endDate);
        if (startDays || endDays) moved.push({ id: b.id, title: b.title, type: b.type, startDays, endDays });
    }
    const endFrom = planEnd(from);
    const endTo = planEnd(to);
    return { added, removed, moved, endDays: endFrom && endTo ? workingDaysMoved(cal, endFrom, endTo) : 0, endFrom, endTo };
}

const days = (n: number) => `${n > 0 ? "+" : ""}${n} working day${Math.abs(n) === 1 ? "" : "s"}`;

/**
 * Edits after approval (M07.07.S2): status, owner, effort, description and task moves are free.
 * Moving a milestone, a deliverable's end or the plan's end, or adding or removing a phase,
 * milestone or deliverable changes the agreed plan. Returns those changes in plain words;
 * an empty list means the edit is free.
 */
export function baselineChanges(current: PlanSnapshot, proposed: PlanSnapshot, cal: WorkCalendar = new WorkCalendar()): string[] {
    const c = comparePlans(current, proposed, cal);
    const KIND: Record<PlanItemType, string> = { phase: "phase", milestone: "milestone", deliverable: "deliverable", task: "task" };
    const out: string[] = [];
    for (const a of c.added) if (a.type !== "task") out.push(`New ${KIND[a.type]}: ${a.title}`);
    for (const r of c.removed) if (r.type !== "task") out.push(`Removed ${KIND[r.type]}: ${r.title}`);
    for (const m of c.moved) {
        if (m.type === "milestone") out.push(`Milestone ${m.title}: ${days(m.endDays)}`);
        else if (m.type === "deliverable" && m.endDays) out.push(`Deliverable ${m.title} ends ${days(m.endDays)}`);
    }
    if (c.endDays) out.push(`Plan end: ${days(c.endDays)}`);
    return out;
}

/**
 * Whether two plan snapshots describe the same plan: same items (structure, names,
 * dates) and the same dependencies. Used to tell if there is anything new to approve.
 * O(n log n): sort once, compare canonical strings.
 */
export const samePlan = (a: PlanSnapshot, b: PlanSnapshot): boolean => {
    const key = (s: PlanSnapshot) =>
        JSON.stringify([
            s.items.map((i) => [i.id, i.parentId, i.type, i.title, i.startDate, i.endDate]).sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
            s.dependencies.map((d) => `${d.predecessorId}>${d.successorId}+${d.lagDays ?? 0}`).sort(),
        ]);
    return a.items.length === b.items.length && a.dependencies.length === b.dependencies.length && key(a) === key(b);
};
