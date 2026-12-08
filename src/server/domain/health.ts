import { type PlanItem, type PlanSnapshot, WorkCalendar, isScheduled, toDay, workingDaysMoved } from "@/server/domain/plan";

/**
 * Project health (Spec B M05.05). Worked out from the plan and its approved baseline whenever it
 * is shown, so it is never out of date. The same rule serves the overview, the Projects list and Home.
 *
 * Inputs from later modules (blockers M10, client actions M14, stale tasks M08) are optional; until those
 * modules exist they are empty, and the rules that use them simply never fire.
 */

export type HealthLevel = "off_track" | "at_risk" | "on_track" | "no_data";
export const HEALTH_LABEL: Record<HealthLevel, string> = { off_track: "Off track", at_risk: "At risk", on_track: "On track", no_data: "Not enough data" };

/** Thresholds are project settings (M05.05); these are the spec's starting values. */
export type HealthSettings = {
    /** Off track when the forecast end is more than this many working days past the baseline end. */
    endSlipDays: number;
    /** At risk when planned complete is more than this many points ahead of actual complete. */
    progressGapPoints: number;
    /** At risk when more than this percentage of in progress tasks are stale. */
    stalePercent: number;
    /** A blocker turns red after this many working days open (Spec C M10.02). */
    redBlockerDays: number;
    /** A task in progress is Stale after this many working days without an update (Spec C M08.06). */
    staleDays: number;
    /** A task still Not started this many working days after its start is flagged (Spec C M08.06). */
    notStartedDays: number;
};
export const DEFAULT_HEALTH_SETTINGS: HealthSettings = {
    endSlipDays: 10,
    progressGapPoints: 10,
    stalePercent: 25,
    redBlockerDays: 2,
    staleDays: 3,
    notStartedDays: 1,
};

export function readHealthSettings(raw: unknown): HealthSettings {
    const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const n = (v: unknown, min: number, max: number, d: number) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : d);
    return {
        endSlipDays: n(o.endSlipDays, 0, 120, DEFAULT_HEALTH_SETTINGS.endSlipDays),
        progressGapPoints: n(o.progressGapPoints, 1, 100, DEFAULT_HEALTH_SETTINGS.progressGapPoints),
        stalePercent: n(o.stalePercent, 1, 100, DEFAULT_HEALTH_SETTINGS.stalePercent),
        redBlockerDays: n(o.redBlockerDays, 0, 60, DEFAULT_HEALTH_SETTINGS.redBlockerDays),
        staleDays: n(o.staleDays, 1, 30, DEFAULT_HEALTH_SETTINGS.staleDays),
        notStartedDays: n(o.notStartedDays, 1, 30, DEFAULT_HEALTH_SETTINGS.notStartedDays),
    };
}

export type HealthReason = { text: string; itemId: string | null; level: "off_track" | "at_risk" };
export type MilestoneState = "on_time" | "at_risk" | "late";
export type NextMilestone = { id: string; title: string; date: string; ownerId: string | null; state: MilestoneState; baselineDate: string | null };

export type HealthView = {
    level: HealthLevel;
    reasons: HealthReason[];
    /** More than half of in progress tasks are stale (M08): "Based on outdated updates". */
    basedOnOutdated: boolean;
    /** Calendar days until the project starts, when it hasn't yet. */
    startsIn: number | null;
    progress: {
        /** Percent of the baseline work planned to be complete by today. */
        planned: number | null;
        /** Percent actually complete, weighted the same way. */
        actual: number | null;
        forecastEnd: string | null;
        baselineEnd: string | null;
        /** Working days ahead (positive) or behind (negative) on the end date. */
        daysAhead: number | null;
    };
    nextMilestones: NextMilestone[];
    /** Red blockers open on the project (Home cards, M04.05). */
    redItems?: number;
    computedAt: string;
};

export type HealthInput = {
    project: { startDate: string | null; endDate: string | null };
    /** The plan as it is now (draft items left out). */
    plan: PlanSnapshot;
    baseline: PlanSnapshot | null;
    today: string;
    calendar?: WorkCalendar;
    settings?: HealthSettings;
    /** Critical path items, for "a red blocker sits on the critical path". */
    critical?: ReadonlySet<string>;
    blockers?: { itemId: string | null; title: string; red: boolean }[];
    overdueClientActions?: { title: string; workingDaysOverdue: number }[];
    escalationDays?: number;
    staleTaskIds?: readonly string[];
    now?: string;
};

const DONE: ReadonlySet<PlanItem["status"]> = new Set(["done"]);

/** M12.02: a task without effort counts as 4 hours per working day. */
export const HOURS_PER_DAY_WITHOUT_EFFORT = 4;
export const effortWeight = (effortHours: number | null | undefined, workingDays: number) =>
    effortHours && effortHours > 0 ? effortHours : Math.max(1, workingDays) * HOURS_PER_DAY_WITHOUT_EFFORT;

/** M08.01: Done counts 100%; In progress its percent (50% when none is given); a blocked task keeps the percent it reached. */
export function doneShare(item: Pick<PlanItem, "status" | "percentComplete">): number {
    if (item.status === "done") return 1;
    if (item.status === "in_progress") return (item.percentComplete ?? 50) / 100;
    if (item.status === "blocked") return (item.percentComplete ?? 0) / 100;
    return 0;
}
const counted = (i: PlanItem) => i.type !== "phase" && i.status !== "cancelled";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function projectHealth(input: HealthInput): HealthView {
    const cal = input.calendar ?? new WorkCalendar();
    const settings = input.settings ?? DEFAULT_HEALTH_SETTINGS;
    const today = input.today;
    const now = input.now ?? new Date().toISOString();
    const current = new Map(input.plan.items.map((i) => [i.id, i]));
    const startsIn = input.project.startDate && input.project.startDate > today ? toDay(input.project.startDate) - toDay(today) : null;

    // Forecast end: unfinished work can't finish before today.
    const live = input.plan.items.filter((i) => counted(i) && isScheduled(i));
    const forecastEnd = live.reduce<string | null>((m, i) => {
        const end = !DONE.has(i.status) && i.endDate! < today ? today : i.endDate!;
        return !m || end > m ? end : m;
    }, null);

    const nextMilestones = (baseline: PlanSnapshot | null): NextMilestone[] => {
        const base = new Map((baseline?.items ?? []).map((i) => [i.id, i]));
        return input.plan.items
            .filter((i) => i.type === "milestone" && i.startDate && !DONE.has(i.status) && i.status !== "cancelled")
            .sort((a, b) => a.startDate!.localeCompare(b.startDate!))
            .slice(0, 3)
            .map((m) => {
                const was = base.get(m.id)?.startDate ?? null;
                const state: MilestoneState = m.startDate! < today ? "late" : was && m.startDate! > was ? "at_risk" : "on_time";
                return { id: m.id, title: m.title, date: m.startDate!, ownerId: m.ownerId, state, baselineDate: was };
            });
    };

    if (!input.baseline) {
        return {
            level: "no_data",
            reasons: [],
            basedOnOutdated: false,
            startsIn,
            progress: { planned: null, actual: null, forecastEnd, baselineEnd: null, daysAhead: null },
            nextMilestones: nextMilestones(null),
            redItems: (input.blockers ?? []).filter((b) => b.red).length,
            computedAt: now,
        };
    }

    // Progress against the baseline (Spec C M08.01): each item weighted by its effort, or 4 hours per working day without
    // one (M12.02); milestones count as one day. Done counts fully, In progress its percent (half when none is given).
    const baseItems = input.baseline.items.filter((i) => counted(i) && isScheduled(i));
    let weight = 0;
    let planned = 0;
    let actual = 0;
    for (const b of baseItems) {
        const now_ = current.get(b.id);
        if (now_?.status === "cancelled") continue;
        const days = Math.max(1, cal.workingDaysBetween(toDay(b.startDate!), toDay(b.endDate!)));
        const w = effortWeight(now_?.effortHours ?? b.effortHours, days);
        const elapsed = today < b.startDate! ? 0 : today > b.endDate! ? 1 : Math.min(1, cal.workingDaysBetween(toDay(b.startDate!), toDay(today)) / days);
        const done = now_ ? doneShare(now_) : 0;
        weight += w;
        planned += w * elapsed;
        actual += w * done;
    }
    const plannedPct = weight ? Math.round((planned / weight) * 100) : null;
    const actualPct = weight ? Math.round((actual / weight) * 100) : null;
    const baselineEnd = baseItems.reduce<string | null>((m, i) => (!m || i.endDate! > m ? i.endDate! : m), null);
    const slip = baselineEnd && forecastEnd ? workingDaysMoved(cal, baselineEnd, forecastEnd) : null;

    const reasons: HealthReason[] = [];
    // Off track: a milestone past its baseline date and not done.
    for (const b of input.baseline.items) {
        if (b.type !== "milestone" || !b.startDate || b.startDate >= today) continue;
        const now_ = current.get(b.id);
        if (now_ && (DONE.has(now_.status) || now_.status === "cancelled")) continue;
        const late = workingDaysMoved(cal, b.startDate, today);
        reasons.push({ text: `${b.title} milestone is ${plural(Math.max(1, late), "working day")} late`, itemId: now_ ? b.id : null, level: "off_track" });
    }
    if (slip !== null && slip > settings.endSlipDays)
        reasons.push({ text: `The forecast end is ${plural(slip, "working day")} past the baseline end`, itemId: null, level: "off_track" });
    for (const b of input.blockers ?? [])
        if (b.red && b.itemId && input.critical?.has(b.itemId))
            reasons.push({ text: `A red blocker on the critical path: ${b.title}`, itemId: b.itemId, level: "off_track" });

    // At risk.
    if (plannedPct !== null && actualPct !== null && plannedPct - actualPct > settings.progressGapPoints)
        reasons.push({
            text: `Planned complete is ${plannedPct - actualPct} points ahead of actual (${plannedPct}% planned, ${actualPct}% done)`,
            itemId: null,
            level: "at_risk",
        });
    for (const b of input.blockers ?? [])
        if (b.red && !(b.itemId && input.critical?.has(b.itemId))) reasons.push({ text: `A red blocker: ${b.title}`, itemId: b.itemId, level: "at_risk" });
    for (const a of input.overdueClientActions ?? [])
        if (a.workingDaysOverdue > (input.escalationDays ?? 3))
            reasons.push({ text: `A client action is ${plural(a.workingDaysOverdue, "working day")} overdue: ${a.title}`, itemId: null, level: "at_risk" });
    const inProgress = input.plan.items.filter((i) => i.type === "task" && i.status === "in_progress");
    const stale = new Set(input.staleTaskIds ?? []);
    const staleShare = inProgress.length ? (inProgress.filter((i) => stale.has(i.id)).length / inProgress.length) * 100 : 0;
    if (staleShare > settings.stalePercent)
        reasons.push({ text: `${Math.round(staleShare)}% of in progress tasks have no recent update`, itemId: null, level: "at_risk" });

    const level: HealthLevel = reasons.some((r) => r.level === "off_track") ? "off_track" : reasons.length ? "at_risk" : "on_track";
    return {
        level,
        reasons: [...reasons.filter((r) => r.level === "off_track"), ...reasons.filter((r) => r.level === "at_risk")],
        basedOnOutdated: staleShare > 50,
        startsIn,
        progress: { planned: plannedPct, actual: actualPct, forecastEnd, baselineEnd, daysAhead: slip === null ? null : -slip },
        nextMilestones: nextMilestones(input.baseline),
        redItems: (input.blockers ?? []).filter((b) => b.red).length,
        computedAt: now,
    };
}
