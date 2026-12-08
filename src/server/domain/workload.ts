import { z } from "zod";
import type { LeaveEntry } from "@/server/domain/availability";
import { HOURS_PER_DAY_WITHOUT_EFFORT, doneShare, effortWeight } from "@/server/domain/health";
import { type PlanItem, type PlanSnapshot, WorkCalendar, addDays, fromDay, isScheduled, toDay, weekdayOf, workingDaysMoved } from "@/server/domain/plan";

/**
 * Workload, capacity forecast and variance (Spec C M12.02 to M12.05, M08.07): rules that need no database.
 * Deliberately simple: hours per week, leave, one colour per person and week. No AI here.
 */

/* ------------------------------------ Inputs ------------------------------------ */

/** A piece of a person's work. Work on a project the viewer can't see arrives without id, title or project (M12.03). */
export type WorkloadTask = {
    id: string | null;
    projectId: string | null;
    projectName: string | null;
    title: string | null;
    ownerId: string;
    type: string;
    status: string;
    startDate: string;
    endDate: string;
    effortHours: number | null;
    visible: boolean;
};

export type WorkloadPerson = { userId: string; name: string; roleTitle: string | null; workingDays: number[] | null; hoursPerDay: number | null };

export const DEFAULT_HOURS_PER_DAY = 8;

/* ------------------------------------ Weeks ------------------------------------ */

/** The Monday of the week a date falls in. */
export const mondayOf = (day: string) => fromDay(toDay(day) - weekdayOf(toDay(day)));

export function weekStarts(today: string, count: number): string[] {
    const first = mondayOf(today);
    return Array.from({ length: count }, (_, i) => addDays(first, i * 7));
}

/** "week of 7 Dec", for use inside a sentence. */
export const weekOf = (monday: string) =>
    `week of ${new Date(`${monday}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;
export const weekLabel = (monday: string) =>
    `Week of ${new Date(`${monday}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;

/* ------------------------------------ Load ------------------------------------ */

export type LoadLevel = "available" | "partly" | "busy" | "leave";
export const LOAD_LABELS: Record<LoadLevel, string> = { available: "Available", partly: "Partly busy", busy: "Busy", leave: "On leave" };

export type CellTask = { id: string; projectId: string; projectName: string; title: string; hours: number; estimated: boolean };

export type WeekCell = {
    weekStart: string;
    booked: number;
    capacity: number;
    /** Booked against capacity, rounded; null when there is no capacity that week. */
    percent: number | null;
    level: LoadLevel;
    /** Some of the hours come from tasks without an effort (4 hours per working day). */
    estimated: boolean;
    leaveDays: number;
    /** Hours on projects the viewer can't see, shown only as a total (M12.03). */
    otherHours: number;
    tasks: CellTask[];
};

export type WorkloadRow = { person: WorkloadPerson; cells: WeekCell[] };

/** Colours (M12.03): under 70% Available, 70 to 100% Partly busy, over 100% Busy; more than half the week on leave: On leave. */
export function levelOf(booked: number, capacity: number, leaveDays: number, workingDays: number): LoadLevel {
    if (workingDays > 0 && leaveDays > workingDays / 2) return "leave";
    if (capacity <= 0) return booked > 0 ? "busy" : "available";
    const pct = (booked / capacity) * 100;
    return pct > 100 ? "busy" : pct >= 70 ? "partly" : "available";
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Hours per working day of a task (M12.02): its effort spread evenly over its working days,
 * or 4 hours a day (Estimated) without one.
 */
export function dailyHours(task: Pick<WorkloadTask, "startDate" | "endDate" | "effortHours">, cal: WorkCalendar): { perDay: number; estimated: boolean } {
    const days = cal.workingDaysBetween(toDay(task.startDate), toDay(task.endDate));
    if (task.effortHours && task.effortHours > 0) return { perDay: days > 0 ? task.effortHours / days : 0, estimated: false };
    return { perDay: HOURS_PER_DAY_WITHOUT_EFFORT, estimated: true };
}

/**
 * Each person's load per week across ALL their projects (M12.03). Capacity is their hours per day on their
 * own working days, less holidays and leave (half days count half).
 */
export function workload(input: {
    people: readonly WorkloadPerson[];
    tasks: readonly WorkloadTask[];
    leave: readonly LeaveEntry[];
    holidays: readonly string[];
    workspaceDays: number[];
    weeks: readonly string[];
    defaultHoursPerDay?: number;
}): WorkloadRow[] {
    const workCal = new WorkCalendar(input.workspaceDays, input.holidays);
    const byOwner = new Map<string, WorkloadTask[]>();
    for (const t of input.tasks)
        if (t.status !== "done" && t.status !== "cancelled" && t.type !== "phase" && t.type !== "milestone")
            (byOwner.get(t.ownerId) ?? byOwner.set(t.ownerId, []).get(t.ownerId)!).push(t);
    return input.people.map((person) => {
        const cal = new WorkCalendar(person.workingDays ?? input.workspaceDays, input.holidays);
        const perDay = person.hoursPerDay ?? input.defaultHoursPerDay ?? DEFAULT_HOURS_PER_DAY;
        const leave = input.leave.filter((l) => l.userId === person.userId);
        const mine = (byOwner.get(person.userId) ?? []).map((t) => ({ t, ...dailyHours(t, workCal) }));
        const cells = input.weeks.map((weekStart) => {
            const from = toDay(weekStart);
            const to = from + 6;
            let workingDays = 0;
            let leaveDays = 0;
            for (let d = from; d <= to; d++) {
                if (!cal.isWorkingDay(d)) continue;
                workingDays++;
                const iso = fromDay(d);
                const away = leave.find((l) => l.fromDate <= iso && iso <= l.toDate);
                if (away) leaveDays += away.halfDay ? 0.5 : 1;
            }
            const capacity = round1(perDay * (workingDays - leaveDays));
            const visible = new Map<string, CellTask>();
            let booked = 0;
            let other = 0;
            let estimated = false;
            for (const { t, perDay: h, estimated: est } of mine) {
                const a = Math.max(from, toDay(t.startDate));
                const b = Math.min(to, toDay(t.endDate));
                if (b < a) continue;
                const hours = workCal.workingDaysBetween(a, b) * h;
                if (hours <= 0) continue;
                booked += hours;
                if (est) estimated = true;
                if (!t.visible || !t.id || !t.projectId) {
                    other += hours;
                    continue;
                }
                visible.set(t.id, {
                    id: t.id,
                    projectId: t.projectId,
                    projectName: t.projectName ?? "",
                    title: t.title ?? "",
                    hours: round1(hours),
                    estimated: est,
                });
            }
            booked = round1(booked);
            return {
                weekStart,
                booked,
                capacity,
                percent: capacity > 0 ? Math.round((booked / capacity) * 100) : null,
                level: levelOf(booked, capacity, leaveDays, workingDays),
                estimated,
                leaveDays,
                otherHours: round1(other),
                tasks: [...visible.values()].sort((x, y) => x.projectName.localeCompare(y.projectName) || y.hours - x.hours),
            } satisfies WeekCell;
        });
        return { person, cells };
    });
}

/* ------------------------------------ Forecast (M12.04) ------------------------------------ */

export type RoleWeek = { weekStart: string; needed: number; available: number; short: number; overloaded: string[] };
export type RoleSummary = { roleTitle: string; weeks: RoleWeek[] };
export type ForecastFlag = { kind: "person_over" | "role_short" | "unowned"; text: string; weekStart: string | null; itemId?: string; projectId?: string };

export const NO_ROLE = "No role title";

/** Hours needed against hours available per role title per week, with the people over 100% named. */
export function roleSummary(rows: readonly WorkloadRow[]): RoleSummary[] {
    const roles = new Map<string, WorkloadRow[]>();
    for (const r of rows) {
        const key = r.person.roleTitle?.trim() || NO_ROLE;
        (roles.get(key) ?? roles.set(key, []).get(key)!).push(r);
    }
    return [...roles.entries()]
        .map(([roleTitle, list]) => ({
            roleTitle,
            weeks: list[0].cells.map((_, w) => {
                const needed = round1(list.reduce((s, r) => s + r.cells[w].booked, 0));
                const available = round1(list.reduce((s, r) => s + r.cells[w].capacity, 0));
                return {
                    weekStart: list[0].cells[w].weekStart,
                    needed,
                    available,
                    short: round1(Math.max(0, needed - available)),
                    overloaded: list.filter((r) => r.cells[w].level === "busy").map((r) => r.person.name),
                };
            }),
        }))
        .sort((a, b) => (a.roleTitle === NO_ROLE ? 1 : b.roleTitle === NO_ROLE ? -1 : a.roleTitle.localeCompare(b.roleTitle)));
}

/** Flags (M12.04): anyone over 100% in a coming week, a role short of hours, and tasks in the next 4 weeks with no owner. */
export function forecastFlags(
    rows: readonly WorkloadRow[],
    roles: readonly RoleSummary[],
    unowned: readonly { id: string; projectId: string; projectName: string; title: string; startDate: string }[],
    today: string,
): ForecastFlag[] {
    const flags: ForecastFlag[] = [];
    for (const r of rows) {
        const first = r.cells.find((c) => c.level === "busy" && c.percent !== null);
        if (first)
            flags.push({ kind: "person_over", text: `${r.person.name} is at ${first.percent}% in the ${weekOf(first.weekStart)}`, weekStart: first.weekStart });
    }
    for (const role of roles) {
        if (role.roleTitle === NO_ROLE) continue;
        const w = role.weeks.find((x) => x.short > 0);
        if (w)
            flags.push({
                kind: "role_short",
                text: `${role.roleTitle}s are short by ${w.short} hours in the ${weekOf(w.weekStart)}${w.overloaded.length ? ` (${w.overloaded.join(", ")})` : ""}`,
                weekStart: w.weekStart,
            });
    }
    const horizon = addDays(mondayOf(today), 28);
    for (const t of unowned)
        if (t.startDate < horizon)
            flags.push({
                kind: "unowned",
                text: `${t.title} on ${t.projectName} has no owner and starts ${new Date(`${t.startDate}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`,
                weekStart: mondayOf(t.startDate),
                itemId: t.id,
                projectId: t.projectId,
            });
    return flags;
}

/* ------------------------------------ Suggestions (M12.05) ------------------------------------ */

export type FixCandidate =
    | {
          kind: "reassign";
          itemId: string;
          title: string;
          projectId: string;
          fromId: string;
          fromName: string;
          toId: string;
          toName: string;
          roleTitle: string;
          weekStart: string;
          fromBefore: number;
          fromAfter: number;
          toBefore: number;
          toAfter: number;
      }
    | {
          kind: "shift";
          itemId: string;
          title: string;
          projectId: string;
          ownerId: string;
          ownerName: string;
          days: number;
          weekStart: string;
          ownerBefore: number;
          ownerAfter: number;
          newStart: string;
          newEnd: string;
      };

/**
 * Rule candidates for fixing overloads on one project (M12.05). AI only chooses among these and explains them,
 * so a suggestion can never move someone to another role, or move a critical path task.
 * Reassign: to a teammate with the same role title who stays at or under 100%. Shift: a task with slack, by up to its slack.
 */
export function fixCandidates(input: {
    rows: readonly WorkloadRow[];
    projectId: string;
    members: ReadonlySet<string>;
    plan: PlanSnapshot;
    critical: ReadonlySet<string>;
    slack: ReadonlyMap<string, number>;
    cal: WorkCalendar;
}): FixCandidate[] {
    const out: FixCandidate[] = [];
    const items = new Map(input.plan.items.map((i) => [i.id, i]));
    const pct = (booked: number, cap: number) => (cap > 0 ? Math.round((booked / cap) * 100) : 999);
    for (const row of input.rows) {
        row.cells.forEach((cell, w) => {
            if (cell.level !== "busy") return;
            for (const t of cell.tasks.filter((x) => x.projectId === input.projectId)) {
                const item = items.get(t.id);
                if (!item || item.type !== "task") continue;
                const role = row.person.roleTitle?.trim();
                if (role)
                    for (const other of input.rows) {
                        if (other.person.userId === row.person.userId || other.person.roleTitle?.trim() !== role || !input.members.has(other.person.userId))
                            continue;
                        const oc = other.cells[w];
                        const after = pct(oc.booked + t.hours, oc.capacity);
                        if (oc.level === "leave" || after > 100) continue;
                        out.push({
                            kind: "reassign",
                            itemId: t.id,
                            title: t.title,
                            projectId: t.projectId,
                            fromId: row.person.userId,
                            fromName: row.person.name,
                            toId: other.person.userId,
                            toName: other.person.name,
                            roleTitle: role,
                            weekStart: cell.weekStart,
                            fromBefore: cell.percent ?? 0,
                            fromAfter: pct(cell.booked - t.hours, cell.capacity),
                            toBefore: oc.percent ?? 0,
                            toAfter: after,
                        });
                    }
                const slack = input.slack.get(t.id) ?? 0;
                if (!input.critical.has(t.id) && slack >= 1 && item.startDate && item.endDate) {
                    const days = Math.min(slack, 5);
                    const s = input.cal.addWorkingDays(input.cal.nextWorkingDay(toDay(item.startDate)), days);
                    const e = input.cal.addWorkingDays(input.cal.nextWorkingDay(toDay(item.endDate)), days);
                    out.push({
                        kind: "shift",
                        itemId: t.id,
                        title: t.title,
                        projectId: t.projectId,
                        ownerId: row.person.userId,
                        ownerName: row.person.name,
                        days,
                        weekStart: cell.weekStart,
                        ownerBefore: cell.percent ?? 0,
                        // A rough effect: the task's hours this week leave it (they move later).
                        ownerAfter: pct(cell.booked - t.hours, cell.capacity),
                        newStart: fromDay(s),
                        newEnd: fromDay(e),
                    });
                }
            }
        });
    }
    // One suggestion per task and target; the biggest relief first.
    const seen = new Set<string>();
    return out
        .sort((a, b) =>
            (a.kind === "reassign" ? a.fromBefore - a.fromAfter : a.ownerBefore - a.ownerAfter) <
            (b.kind === "reassign" ? b.fromBefore - b.fromAfter : b.ownerBefore - b.ownerAfter)
                ? 1
                : -1,
        )
        .filter((c) => {
            const k = `${c.kind}:${c.itemId}:${c.kind === "reassign" ? c.toId : c.days}`;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
        })
        .slice(0, 20);
}

export const candidateText = (c: FixCandidate) =>
    c.kind === "reassign"
        ? `Move "${c.title}" from ${c.fromName} (${c.fromBefore}%) to ${c.toName} (${c.toBefore}%), both ${c.roleTitle}s.`
        : `Shift "${c.title}" ${c.days} working day${c.days === 1 ? "" : "s"} later; it is not on the critical path.`;

export const candidateEffect = (c: FixCandidate) =>
    c.kind === "reassign"
        ? `${c.fromName} ${c.fromBefore}% to ${c.fromAfter}%, ${c.toName} ${c.toBefore}% to ${c.toAfter}% in the ${weekOf(c.weekStart)}`
        : `${c.ownerName} ${c.ownerBefore}% to about ${c.ownerAfter}% in the ${weekOf(c.weekStart)}`;

export const fixChoiceSchema = z.object({ picks: z.array(z.object({ candidate: z.number().int().min(1), reason: z.string().min(1).max(300) })).max(5) });

/* ------------------------------------ Variance (M08.07) ------------------------------------ */

export type ProgressUpdate = { itemId: string; status: string; percent: number | null; at: string };
export type VariancePoint = { day: string; planned: number; actual: number | null };
export type Slip = { id: string; title: string; type: string; ownerId: string | null; baselineDate: string; currentDate: string; daysLate: number };

/**
 * Planned against actual complete over time (M08.07), weighted like health (effort, else 4 hours per working day).
 * Actual on a past day comes from the progress log as it stood that day; today uses the plan as it is now.
 */
export function varianceSeries(input: {
    baseline: PlanSnapshot;
    current: PlanSnapshot;
    updates: readonly ProgressUpdate[];
    today: string;
    cal: WorkCalendar;
    maxPoints?: number;
}): VariancePoint[] {
    const base = input.baseline.items.filter((i) => i.type !== "phase" && isScheduled(i));
    if (!base.length) return [];
    const current = new Map(input.current.items.map((i) => [i.id, i]));
    const start = base.reduce((m, i) => (i.startDate! < m ? i.startDate! : m), base[0].startDate!);
    if (start > input.today) return [];
    const span = toDay(input.today) - toDay(start);
    const step = Math.max(1, Math.ceil(span / Math.max(2, (input.maxPoints ?? 60) - 1)));
    const days: string[] = [];
    for (let d = toDay(start); d < toDay(input.today); d += step) days.push(fromDay(d));
    days.push(input.today);
    const byItem = new Map<string, ProgressUpdate[]>();
    for (const u of [...input.updates].sort((a, b) => a.at.localeCompare(b.at))) (byItem.get(u.itemId) ?? byItem.set(u.itemId, []).get(u.itemId)!).push(u);
    const weights = base
        .filter((b) => current.get(b.id)?.status !== "cancelled")
        .map((b) => {
            const len = Math.max(1, input.cal.workingDaysBetween(toDay(b.startDate!), toDay(b.endDate!)));
            return { b, len, w: effortWeight(current.get(b.id)?.effortHours ?? b.effortHours, len) };
        });
    const total = weights.reduce((s, x) => s + x.w, 0);
    return days.map((day) => {
        let planned = 0;
        let actual = 0;
        for (const { b, len, w } of weights) {
            const elapsed = day < b.startDate! ? 0 : day > b.endDate! ? 1 : Math.min(1, input.cal.workingDaysBetween(toDay(b.startDate!), toDay(day)) / len);
            planned += w * elapsed;
            if (day === input.today) {
                const now = current.get(b.id);
                actual += w * (now ? doneShare(now) : 0);
            } else {
                const log = byItem.get(b.id) ?? [];
                let state: ProgressUpdate | null = null;
                for (const u of log) if (u.at.slice(0, 10) <= day) state = u;
                actual += w * (state ? doneShare({ status: state.status as PlanItem["status"], percentComplete: state.percent }) : 0);
            }
        }
        return { day, planned: total ? Math.round((planned / total) * 100) : 0, actual: total ? Math.round((actual / total) * 100) : 0 };
    });
}

/** Milestones and deliverables later than in the baseline, most working days late first (M08.07). */
export function slips(baseline: PlanSnapshot, current: PlanSnapshot, cal: WorkCalendar): Slip[] {
    const base = new Map(baseline.items.map((i) => [i.id, i]));
    const out: Slip[] = [];
    for (const i of current.items) {
        if ((i.type !== "milestone" && i.type !== "deliverable") || i.status === "cancelled" || i.review !== null) continue;
        const b = base.get(i.id);
        const was = b?.endDate;
        if (!was || !i.endDate || i.endDate <= was) continue;
        out.push({
            id: i.id,
            title: i.title,
            type: i.type,
            ownerId: i.ownerId,
            baselineDate: was,
            currentDate: i.endDate,
            daysLate: workingDaysMoved(cal, was, i.endDate),
        });
    }
    return out.sort((a, b) => b.daysLate - a.daysLate || a.title.localeCompare(b.title));
}
