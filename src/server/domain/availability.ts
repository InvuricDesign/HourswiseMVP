import { type WorkCalendar, toDay } from "@/server/domain/plan";

/**
 * Availability and leave (Spec C, M12.01). Leave removes capacity, skips check-ins (M08.02) and flags due work.
 */

export const LEAVE_KINDS = ["leave", "training", "other"] as const;
export type LeaveKind = (typeof LEAVE_KINDS)[number];
export const LEAVE_KIND_LABELS: Record<LeaveKind, string> = { leave: "Leave", training: "Training", other: "Other" };

export type LeaveEntry = {
    id: string;
    userId: string;
    fromDate: string; // YYYY-MM-DD inclusive
    toDate: string; // YYYY-MM-DD inclusive
    halfDay: boolean;
    kind: LeaveKind;
    note: string | null;
    createdBy: string | null;
};

/** A person's working pattern in one workspace; empty fields follow the workspace's working time. */
export type Availability = {
    userId: string;
    workingDays: number[] | null; // 0 = Monday
    hoursPerDay: number | null;
    timezone: string | null;
    roleTitle: string | null;
};

export function checkLeave(input: { fromDate: string; toDate: string; note?: string | null }): string | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(input.toDate)) return "Pick the dates.";
    if (input.toDate < input.fromDate) return "The last day can't be before the first.";
    if (toDay(input.toDate) - toDay(input.fromDate) > 366) return "Leave can be at most a year at a time.";
    if ((input.note ?? "").length > 300) return "Keep the note under 300 characters.";
    return null;
}

/** Is the person away that day? A half day still counts as available for check-ins, but halves their hours. */
export function leaveOn(entries: readonly LeaveEntry[], userId: string, day: string): LeaveEntry | null {
    return entries.find((e) => e.userId === userId && e.fromDate <= day && day <= e.toDate) ?? null;
}

/** Working days of leave in a range, half days counted as half. */
export function leaveDaysIn(entries: readonly LeaveEntry[], userId: string, from: string, to: string, cal: WorkCalendar): number {
    let total = 0;
    for (const e of entries) {
        if (e.userId !== userId || e.toDate < from || e.fromDate > to) continue;
        const a = e.fromDate > from ? e.fromDate : from;
        const b = e.toDate < to ? e.toDate : to;
        total += cal.workingDaysBetween(toDay(a), toDay(b)) * (e.halfDay ? 0.5 : 1);
    }
    return total;
}

/**
 * Due work during leave (M12.01): "Priya is on leave 12 to 14 Jan; 2 tasks are due then."
 * Tasks owned by the person, not done or cancelled, whose end date falls inside the leave.
 */
export function dueDuringLeave<T extends { ownerId: string | null; endDate: string | null; status: string }>(entry: LeaveEntry, items: readonly T[]): T[] {
    return items.filter(
        (i) =>
            i.ownerId === entry.userId &&
            i.endDate &&
            i.endDate >= entry.fromDate &&
            i.endDate <= entry.toDate &&
            i.status !== "done" &&
            i.status !== "cancelled",
    );
}

export const leaveLabel = (e: Pick<LeaveEntry, "fromDate" | "toDate">) => {
    const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    return e.fromDate === e.toDate ? fmt(e.fromDate) : `${fmt(e.fromDate)} to ${fmt(e.toDate)}`;
};
