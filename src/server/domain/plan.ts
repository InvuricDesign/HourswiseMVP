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

export type PlanItem = {
    id: string;
    parentId: string | null;
    type: PlanItemType;
    title: string;
    description: string | null;
    ownerName: string | null;
    sourceRequirement: string | null;
    startDate: string | null; // YYYY-MM-DD, inclusive
    endDate: string | null; // YYYY-MM-DD, inclusive
    sortOrder: number;
    createdByAi: boolean;
};

export type PlanDependency = { id: string; predecessorId: string; successorId: string };

export type PlanSnapshot = { items: PlanItem[]; dependencies: PlanDependency[] };

export type Baseline = { version: number; approvedAt: string; approvedByName: string | null; snapshot: PlanSnapshot };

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
        for (let left = n; left > 0; ) {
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

export class PlanGraph {
    private readonly byId: Map<string, PlanItem>;
    private readonly successors = new Map<string, Set<string>>();
    private readonly predecessors = new Map<string, Set<string>>();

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

    /**
     * Critical path method on the PM's planned dates.
     * Forward dates are the planned ones; a backward pass from the plan's end gives the
     * latest each item could finish. Slack = latest start minus planned start.
     */
    analyse(): ScheduleAnalysis {
        const scheduled = this.items.filter(isScheduled);
        const violations = this.dependencies.filter((d) => {
            const p = this.byId.get(d.predecessorId);
            const s = this.byId.get(d.successorId);
            return p && s && isScheduled(p) && isScheduled(s) && toDay(s.startDate) <= toDay(p.endDate);
        });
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
                lf = Math.min(lf, succLatestStart - 1);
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

    /**
     * After an item's dates change, push its dependents later so every successor starts
     * after its predecessors finish. Durations are kept. Visits items in topological
     * order so an item with several predecessors moves once, to the latest constraint.
     */
    shiftDependents(changedId: string): DateChange[] {
        const order = this.topologicalOrder();
        if (!order) return [];
        const reachable = new Set<string>();
        const stack = [changedId];
        while (stack.length) {
            const n = stack.pop()!;
            for (const s of this.successorsOf(n)) if (!reachable.has(s)) (reachable.add(s), stack.push(s));
        }

        const ends = new Map<string, number>();
        this.items.forEach((i) => isScheduled(i) && ends.set(i.id, toDay(i.endDate)));
        const changes: DateChange[] = [];

        for (const id of order) {
            if (!reachable.has(id)) continue;
            const item = this.byId.get(id)!;
            if (!isScheduled(item)) continue;
            let earliest = -Infinity;
            for (const p of this.predecessorsOf(id)) if (ends.has(p)) earliest = Math.max(earliest, ends.get(p)! + 1);
            const start = toDay(item.startDate);
            if (earliest > start) {
                // Keep the same number of working days, starting on the next working day.
                const cal = this.calendar;
                const workDuration = cal.index(toDay(item.endDate)) - cal.index(cal.nextWorkingDay(start));
                const newStart = cal.nextWorkingDay(earliest);
                const newEnd = cal.addWorkingDays(newStart, Math.max(0, workDuration));
                ends.set(id, newEnd);
                changes.push({ id, startDate: fromDay(newStart), endDate: fromDay(newEnd) });
            }
        }
        return changes;
    }

    /** What stops this plan from being approved as the baseline. */
    approvalProblems(): string[] {
        const work = this.items.filter((i) => i.type !== "phase");
        const problems: string[] = [];
        if (work.length === 0) problems.push("Add at least one task, milestone or deliverable.");
        const undated = work.filter((i) => !i.startDate || !i.endDate);
        if (undated.length) problems.push(`${undated.length} item${undated.length > 1 ? "s need" : " needs"} start and end dates.`);
        if (!this.topologicalOrder()) problems.push("Some dependencies form a loop.");
        const { violations } = this.analyse();
        if (violations.length) problems.push(`${violations.length} item${violations.length > 1 ? "s start" : " starts"} before the work it depends on is finished.`);
        return problems;
    }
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
            s.dependencies.map((d) => `${d.predecessorId}>${d.successorId}`).sort(),
        ]);
    return a.items.length === b.items.length && a.dependencies.length === b.dependencies.length && key(a) === key(b);
};
