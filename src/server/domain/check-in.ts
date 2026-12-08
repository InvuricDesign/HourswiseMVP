import { z } from "zod";
import { type LeaveEntry, leaveOn } from "@/server/domain/availability";
import { type CheckInDefaults, WEEKDAYS, checkInQuestionSchema } from "@/server/domain/company";
import { readHealthSettings } from "@/server/domain/health";
import { WorkCalendar, fromDay, toDay, weekdayOf } from "@/server/domain/plan";

/**
 * Daily check-ins (Spec C, M08.02 to M08.06): the rules that need no database.
 *
 * Timing is workspace wide (Ankit, 8 Dec 2026): send time, days and reminder delay come from the
 * workspace, in each person's own time zone. A project chooses on or off, who is left out, and its questions.
 * One check-in per person per day across all their projects; each project's PMs see their part.
 */

/* ------------------------------------ Time zones ------------------------------------ */

export type LocalClock = { day: string; minutes: number };

/** The date and minute of the day an instant shows on a wall clock in a zone (UTC when the zone is unknown). */
export function localClock(at: number, timeZone: string | null): LocalClock {
    try {
        if (timeZone) {
            const f = new Intl.DateTimeFormat("en-CA", {
                timeZone,
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
                hourCycle: "h23",
            });
            const p = Object.fromEntries(f.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
            return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
        }
    } catch {
        // Unknown zone: UTC below.
    }
    const d = new Date(at);
    return { day: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

const clockMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** The instant a wall clock in a zone shows `day` at `hhmm` (two passes settle daylight saving changes). */
export function zonedInstant(day: string, hhmm: string, timeZone: string | null): number {
    const wanted = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) + clockMinutes(hhmm) * 60_000;
    let guess = wanted;
    for (let i = 0; i < 2; i++) {
        const seen = localClock(guess, timeZone);
        const shown = toDay(seen.day) * 86_400_000 + seen.minutes * 60_000;
        guess += wanted - shown;
    }
    return guess;
}

/* ------------------------------------ Settings ------------------------------------ */

export const projectCheckInSchema = z.object({
    enabled: z.boolean(),
    excluded: z.array(z.string().uuid()).max(500).default([]),
    /** Null follows the workspace's questions. */
    questions: z
        .array(checkInQuestionSchema)
        .min(1, "Keep at least one question.")
        .max(5, "Use at most 5 questions.")
        .refine((q) => q.filter((x) => x.blocker).length === 1, "The blocker question can't be removed.")
        .nullable()
        .default(null),
});
export type ProjectCheckInSettings = z.infer<typeof projectCheckInSchema>;
export type CheckInQuestion = CheckInDefaults["questions"][number];

/** A project's check-in settings: its own where it has them, else the workspace defaults (M08.02). */
export function checkInSettingsFor(
    raw: unknown,
    defaults: CheckInDefaults,
): { enabled: boolean; excluded: string[]; questions: CheckInQuestion[]; ownQuestions: boolean } {
    const parsed = raw && typeof raw === "object" ? projectCheckInSchema.safeParse(raw) : null;
    if (!parsed?.success) return { enabled: defaults.enabled, excluded: [], questions: defaults.questions, ownQuestions: false };
    return {
        enabled: parsed.data.enabled,
        excluded: parsed.data.excluded,
        questions: parsed.data.questions ?? defaults.questions,
        ownQuestions: parsed.data.questions !== null,
    };
}

/* ---------------------------------- Who and when ---------------------------------- */

export type CheckInPerson = {
    userId: string;
    timeZone: string | null;
    /** The person's own working days (0 = Monday); null follows the workspace. */
    workingDays: number[] | null;
};

export type CheckInProjectInput = {
    id: string;
    name: string;
    settings: unknown;
    /** Internal people on the project and their role there. */
    members: { userId: string; role: "pm" | "member" }[];
};

export type CheckInTaskInput = {
    id: string;
    projectId: string;
    ownerId: string | null;
    title: string;
    type: string;
    status: string;
    endDate: string | null;
};

export type PlannedCheckIn = {
    userId: string;
    day: string;
    projects: { projectId: string; questions: CheckInQuestion[]; taskIds: string[] }[];
    /** When it turns Missed: the end of the person's working day. */
    dueBy: number;
    /** The email link works until the end of the person's next working day (M08.03). */
    linkExpiresAt: number;
};

const weekdayIndex = (key: (typeof WEEKDAYS)[number]) => WEEKDAYS.indexOf(key);

/** The tasks a check-in lists: in progress or blocked, due within 3 working days, or overdue (M08.03). */
export function checkInTasks<T extends CheckInTaskInput>(items: readonly T[], userId: string, today: string, cal: WorkCalendar): T[] {
    const t = toDay(today);
    let horizon = t;
    for (let n = 0; n < 3;) {
        horizon++;
        if (cal.isWorkingDay(horizon)) n++;
    }
    return items.filter((i) => {
        if (i.ownerId !== userId || i.type === "phase" || i.status === "done" || i.status === "cancelled") return false;
        if (i.status === "in_progress" || i.status === "blocked") return true;
        return !!i.endDate && toDay(i.endDate) <= horizon;
    });
}

/** Does a person get a check-in for a project? Team Members unless left out; PMs only where they own open tasks (M08.02). */
function takesPart(project: CheckInProjectInput, settings: { enabled: boolean; excluded: string[] }, userId: string, ownsOpenTask: boolean) {
    if (!settings.enabled || settings.excluded.includes(userId)) return false;
    const m = project.members.find((x) => x.userId === userId);
    if (!m) return false;
    return m.role === "member" || ownsOpenTask;
}

/** The end of the person's next working day after `day`, as an instant. */
export function endOfNextWorkingDay(day: string, timeZone: string | null, cal: WorkCalendar): number {
    const next = cal.nextWorkingDay(toDay(day) + 1);
    return zonedInstant(fromDay(next), "23:59", timeZone) + 59_000;
}

/**
 * Whose check-in is due now (M08.02): for each person on a project with check-ins on, once their local
 * send time has passed on a check-in day that is one of their working days, not a holiday and not a full
 * day of leave, and they have none for that day yet. A person with no project to report on gets none.
 */
export function dueCheckIns(input: {
    now: number;
    defaults: CheckInDefaults;
    workingHours: { start: string; end: string };
    workspaceDays: number[];
    holidays: readonly string[];
    companyZone: string | null;
    people: readonly CheckInPerson[];
    projects: readonly CheckInProjectInput[];
    tasks: readonly CheckInTaskInput[];
    leave: readonly LeaveEntry[];
    /** user id to the local days they already have a check-in for. */
    existing: ReadonlyMap<string, ReadonlySet<string>>;
}): PlannedCheckIn[] {
    const { defaults } = input;
    const checkInDays = new Set(defaults.days.map(weekdayIndex));
    const send = clockMinutes(defaults.sendTime);
    const tasksByOwner = new Map<string, CheckInTaskInput[]>();
    for (const t of input.tasks) if (t.ownerId) (tasksByOwner.get(t.ownerId) ?? tasksByOwner.set(t.ownerId, []).get(t.ownerId)!).push(t);
    const settings = new Map(input.projects.map((p) => [p.id, checkInSettingsFor(p.settings, defaults)]));
    const out: PlannedCheckIn[] = [];
    for (const person of input.people) {
        const zone = person.timeZone ?? input.companyZone;
        const local = localClock(input.now, zone);
        if (local.minutes < send) continue;
        if (input.existing.get(person.userId)?.has(local.day)) continue;
        const cal = new WorkCalendar(person.workingDays ?? input.workspaceDays, input.holidays);
        const d = toDay(local.day);
        if (!cal.isWorkingDay(d) || !checkInDays.has(weekdayOf(d))) continue;
        const away = leaveOn(input.leave, person.userId, local.day);
        if (away && !away.halfDay) continue;
        const mine = tasksByOwner.get(person.userId) ?? [];
        const projects: PlannedCheckIn["projects"] = [];
        for (const p of input.projects) {
            const s = settings.get(p.id)!;
            const open = mine.filter((t) => t.projectId === p.id && t.type !== "phase" && t.status !== "done" && t.status !== "cancelled");
            if (!takesPart(p, s, person.userId, open.length > 0)) continue;
            projects.push({ projectId: p.id, questions: s.questions, taskIds: checkInTasks(open, person.userId, local.day, cal).map((t) => t.id) });
        }
        if (!projects.length) continue;
        out.push({
            userId: person.userId,
            day: local.day,
            projects,
            dueBy: zonedInstant(local.day, input.workingHours.end, zone),
            linkExpiresAt: endOfNextWorkingDay(local.day, zone, cal),
        });
    }
    return out;
}

/* ------------------------------------ Lifecycle ------------------------------------ */

export type CheckInStatus = "pending" | "submitted" | "missed";
export const MAX_REMINDERS = 2;

export type CheckInState = {
    id: string;
    status: CheckInStatus;
    sentAt: string;
    dueBy: string;
    reminders: number;
    lastRemindedAt: string | null;
    closedAt: string | null;
    linkExpiresAt: string;
};

/** An automatic reminder goes after the reminder delay, at most 2 reminders in all (M08.04). */
export const reminderDue = (c: CheckInState, reminderHours: number, now: number) =>
    c.status === "pending" && !c.closedAt && c.reminders === 0 && now >= Date.parse(c.sentAt) + reminderHours * 3_600_000 && now < Date.parse(c.dueBy);

/** Not answered by the end of the person's working day: Missed (M08.04). */
export const missedNow = (c: CheckInState, now: number) => c.status === "pending" && now >= Date.parse(c.dueBy);

/** Can it still be answered or edited? Until the next check-in is sent, and never after the link expires (M08.03). */
export function openForAnswers(c: Pick<CheckInState, "closedAt" | "linkExpiresAt">, now: number, viaLink: boolean): boolean {
    if (c.closedAt) return false;
    return !viaLink || now < Date.parse(c.linkExpiresAt);
}

/** Two missed check-ins in a row, newest first, put the person in the PM's Needs your attention (M08.04). */
export function missedTwiceInARow(recent: readonly { day: string; status: CheckInStatus }[]): boolean {
    const sorted = [...recent].sort((a, b) => b.day.localeCompare(a.day));
    return sorted.length >= 2 && sorted[0].status === "missed" && sorted[1].status === "missed";
}

/* ------------------------------------ Answers ------------------------------------ */

const statuses = ["not_started", "in_progress", "done", "blocked"] as const;
export const checkInAnswerSchema = z.object({
    noChange: z.boolean().default(false),
    tasks: z
        .array(
            z.object({
                itemId: z.string().uuid(),
                status: z.enum(statuses),
                percent: z.number().int().min(0).max(100).multipleOf(10).nullable().default(null),
            }),
        )
        .max(200)
        .default([]),
    answers: z.record(z.string().uuid(), z.record(z.string().max(40), z.string().max(2000))).default({}),
    blockers: z
        .array(
            z.object({
                projectId: z.string().uuid(),
                itemId: z.string().uuid(),
                title: z.string().trim().min(1, "Say what is blocking it.").max(200, "Keep it under 200 characters."),
                waitingOn: z.enum(["teammate", "client", "third_party", "other"]),
                waitingOnUser: z.string().uuid().nullable().default(null),
                waitingOnText: z.string().trim().max(200).nullable().default(null),
                severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
            }),
        )
        .max(20)
        .default([]),
    askPm: z.record(z.string().uuid(), z.string().trim().max(1000)).default({}),
});
export type CheckInAnswer = z.infer<typeof checkInAnswerSchema>;

/** Checks an answer against the check-in it is for; returns a plain message for the first problem. */
export function checkAnswer(a: CheckInAnswer, allowed: { projects: ReadonlySet<string>; tasks: ReadonlyMap<string, string> }): string | null {
    for (const t of a.tasks) if (!allowed.tasks.has(t.itemId)) return "One of the tasks is no longer yours to update. Reload the check-in.";
    for (const b of a.blockers) {
        if (!allowed.projects.has(b.projectId) || allowed.tasks.get(b.itemId) !== b.projectId) return "Pick a task from this check-in for each blocker.";
        if (b.waitingOn === "teammate" && !b.waitingOnUser) return "Pick the teammate it waits on.";
    }
    for (const t of a.tasks)
        if (t.status === "blocked" && !a.blockers.some((b) => b.itemId === t.itemId)) return "Say what is blocking each task you mark Blocked.";
    for (const p of [...Object.keys(a.answers), ...Object.keys(a.askPm)]) if (!allowed.projects.has(p)) return "This check-in has changed. Reload it.";
    return null;
}

/* ------------------------------------ Stale tasks ------------------------------------ */

export type StaleSettings = { staleDays: number; notStartedDays: number };
export const DEFAULT_STALE_SETTINGS: StaleSettings = { staleDays: 3, notStartedDays: 1 };

export type StaleFlag = { itemId: string; kind: "stale" | "not_started"; days: number };

/**
 * Stale-Task Flag (M08.06, Product Definition 8.7): In progress with no update for 3 working days is Stale;
 * past its start and still Not started after 1 working day is Not started. "Still on track" restarts the clock.
 * Only a progress change or Still on track counts as an update: a check-in that leaves the task as it was does not.
 */
export function staleFlags(
    items: readonly { id: string; type: string; status: string; startDate: string | null }[],
    activity: ReadonlyMap<string, { lastActivityAt: string }>,
    settings: StaleSettings,
    cal: WorkCalendar,
    today: string,
): StaleFlag[] {
    const t = toDay(today);
    const out: StaleFlag[] = [];
    for (const i of items) {
        if (i.type === "phase") continue;
        if (i.status === "in_progress") {
            const last = activity.get(i.id)?.lastActivityAt;
            if (!last) continue;
            const days = cal.workingDaysBetween(toDay(last.slice(0, 10)) + 1, t);
            if (days >= settings.staleDays) out.push({ itemId: i.id, kind: "stale", days });
        } else if (i.status === "not_started" && i.startDate && toDay(i.startDate) < t) {
            const reset = activity.get(i.id)?.lastActivityAt;
            const from = reset && reset.slice(0, 10) > i.startDate ? toDay(reset.slice(0, 10)) + 1 : toDay(i.startDate) + 1;
            const days = cal.workingDaysBetween(from, t);
            if (days >= settings.notStartedDays) out.push({ itemId: i.id, kind: "not_started", days });
        }
    }
    return out;
}

export function readStaleSettings(raw: unknown): StaleSettings {
    const h = readHealthSettings(raw);
    return { staleDays: h.staleDays, notStartedDays: h.notStartedDays };
}

export const staleLabel = (f: StaleFlag) =>
    f.kind === "stale"
        ? `No update for ${f.days} working day${f.days === 1 ? "" : "s"}`
        : `Not started ${f.days} working day${f.days === 1 ? "" : "s"} after its start`;

/* ------------------------------------ The feed ------------------------------------ */

export const FEED_TYPES = ["progress", "check_in", "blocker_raised", "blocker_resolved", "document"] as const;
export type FeedType = (typeof FEED_TYPES)[number];
export const FEED_TYPE_LABELS: Record<FeedType, string> = {
    progress: "Task updates",
    check_in: "Check-ins",
    blocker_raised: "Blockers raised",
    blocker_resolved: "Blockers resolved",
    document: "Documents",
};

export type FeedEntry = {
    id: string;
    type: FeedType;
    at: string;
    personId: string | null;
    text: string;
    detail: string | null;
    link: string | null;
    source?: string | null;
};

/** Newest first, filtered by person, type and date range (M08.05). */
export function arrangeFeed(
    entries: readonly FeedEntry[],
    filter: { personId?: string | null; types?: readonly FeedType[]; from?: string | null; to?: string | null } = {},
): FeedEntry[] {
    const types = filter.types?.length ? new Set(filter.types) : null;
    return entries
        .filter(
            (e) =>
                (!filter.personId || e.personId === filter.personId) &&
                (!types || types.has(e.type)) &&
                (!filter.from || e.at.slice(0, 10) >= filter.from) &&
                (!filter.to || e.at.slice(0, 10) <= filter.to),
        )
        .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
}

/* ------------------------------------ End of day summary ------------------------------------ */

export const daySummarySchema = z.object({
    lines: z
        .array(z.object({ text: z.string().min(1).max(300), refs: z.array(z.number().int().min(1)).max(10).default([]) }))
        .min(1)
        .max(8),
});
export type DaySummaryLine = { text: string; links: { label: string; href: string }[] };

/** The day's feed as numbered facts for AI (no documents' content, M08.05). */
export function summaryFacts(entries: readonly FeedEntry[], names: ReadonlyMap<string, string>): string {
    return entries
        .map(
            (e, n) =>
                `[${n + 1}] ${e.at.slice(11, 16)} ${e.personId ? (names.get(e.personId) ?? "Someone") : "Hourswise"}: ${e.text}${e.detail ? ` (${e.detail})` : ""}`,
        )
        .join("\n");
}

/** Keeps lines whose references exist and turns references into links; a line citing nothing that exists is dropped. */
export function summaryLines(raw: z.infer<typeof daySummarySchema>, entries: readonly FeedEntry[]): DaySummaryLine[] {
    const out: DaySummaryLine[] = [];
    for (const l of raw.lines) {
        const refs = l.refs.filter((r) => r >= 1 && r <= entries.length);
        if (l.refs.length && !refs.length) continue;
        const links = [
            ...new Map(
                refs
                    .map((r) => entries[r - 1])
                    .filter((e) => e.link)
                    .map((e) => [e.link!, { label: e.text.slice(0, 60), href: e.link! }]),
            ).values(),
        ];
        out.push({ text: l.text.replace(/\s*\[\d+(?:,\s*\d+)*\]/g, "").trim(), links });
    }
    return out.slice(0, 8);
}
