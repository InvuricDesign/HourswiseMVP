import { z } from "zod";
import { localClock, zonedInstant } from "@/server/domain/check-in";
import { workingDaysOverdue } from "@/server/domain/client-action";
import { DIGEST_AUDIENCES, type DigestAudience, type GovernanceDefaults, type PlanChangePolicy, WEEKDAYS } from "@/server/domain/company";
import type { HealthLevel } from "@/server/domain/health";
import { WorkCalendar, fromDay, toDay, weekdayOf } from "@/server/domain/plan";

/**
 * Governance and communication (Spec D, M13): the rules that need no database.
 *
 * - Project governance starts from the workspace defaults (M02.04); a project overrides any part of it (M13.01).
 * - Digests (M13.02) are built from structured data. Client digests never carry AI written text (the client rule).
 * - Escalation (M13.03) is a prompt to the PM; Hourswise never escalates on its own. The message comes from a template.
 * - Meeting slots (M13.06) use working hours, leave and holidays only (no calendars until integrations).
 * - The Communication Window (M13.07) is the overlap of the team's and the client's working hours.
 */

/* ------------------------------------ Project governance (M13.01) ------------------------------------ */

const digestSetting = z.object({ mode: z.enum(["off", "daily", "weekly"]), day: z.enum(WEEKDAYS) });
export type DigestSetting = z.infer<typeof digestSetting>;

/** What a project may override; anything left out follows the workspace. */
export const governanceOverrideSchema = z.object({
    digests: z
        .object({ teamMembers: digestSetting, clientProjectMembers: digestSetting, leadership: digestSetting, clientExecutives: digestSetting })
        .partial()
        .optional(),
    escalationDays: z.number().int().min(1, "Use 1 to 30 working days.").max(30, "Use 1 to 30 working days.").optional(),
    escalateTo: z
        .object({ mode: z.enum(["executives", "chosen"]), userIds: z.array(z.string().uuid()).max(30).default([]) })
        .refine((v) => v.mode === "executives" || v.userIds.length > 0, { message: "Pick at least one client user to escalate to.", path: ["userIds"] })
        .optional(),
    paused: z.boolean().optional(),
    escalateOnlyBlocking: z.boolean().optional(),
    reminders: z.object({ beforeDays: z.number().int().min(0).max(5), onDue: z.boolean(), overdue: z.boolean() }).optional(),
});
export type GovernanceOverride = z.infer<typeof governanceOverrideSchema>;

export type ProjectGovernance = {
    digests: Record<DigestAudience, DigestSetting>;
    escalationDays: number;
    escalateTo: { mode: "executives" | "chosen"; userIds: string[] };
    paused: boolean;
    /** Prompt to escalate only when the overdue client action blocks work (Ankit, 8 Dec 2026). */
    escalateOnlyBlocking: boolean;
    /** Reminder emails to the owner of a client action (Ankit, 8 Dec 2026). */
    reminders: ClientReminders;
    planChanges: PlanChangePolicy;
    /** Which settings this project overrides (the screen marks them and offers "Use workspace default"). */
    overridden: string[];
};

export type ClientReminders = { beforeDays: number; onDue: boolean; overdue: boolean };

export const AUDIENCE_LABELS: Record<DigestAudience, string> = {
    teamMembers: "Team Members",
    clientProjectMembers: "Client Project Members",
    leadership: "Internal Leadership",
    clientExecutives: "Client Executives",
};

/** The project's rules: its overrides over the workspace defaults. Invalid stored parts are ignored. */
export function resolveGovernance(stored: unknown, defaults: GovernanceDefaults, planChanges: PlanChangePolicy | null): ProjectGovernance {
    const parsed = governanceOverrideSchema.safeParse(stored ?? {});
    const o: GovernanceOverride = parsed.success ? parsed.data : {};
    const overridden: string[] = [];
    const digests = { ...defaults.digests } as Record<DigestAudience, DigestSetting>;
    for (const a of DIGEST_AUDIENCES)
        if (o.digests?.[a]) {
            digests[a] = o.digests[a]!;
            overridden.push(`digests.${a}`);
        }
    if (o.escalationDays !== undefined) overridden.push("escalationDays");
    if (o.escalateTo) overridden.push("escalateTo");
    if (o.paused !== undefined) overridden.push("paused");
    if (o.escalateOnlyBlocking !== undefined) overridden.push("escalateOnlyBlocking");
    if (o.reminders) overridden.push("reminders");
    if (planChanges) overridden.push("planChanges");
    return {
        digests,
        escalationDays: o.escalationDays ?? defaults.escalationDays,
        escalateTo: o.escalateTo ? { mode: o.escalateTo.mode, userIds: o.escalateTo.userIds } : { mode: "executives", userIds: [] },
        paused: o.paused ?? false,
        escalateOnlyBlocking: o.escalateOnlyBlocking ?? defaults.escalateOnlyBlocking ?? true,
        reminders: o.reminders ?? defaults.reminders ?? { beforeDays: 1, onDue: true, overdue: true },
        planChanges: planChanges ?? defaults.planChanges,
        overridden,
    };
}

/** The settings that changed between two resolved versions, for change history (M13.01 rule). */
export function governanceChanges(before: ProjectGovernance, after: ProjectGovernance): string[] {
    const out: string[] = [];
    for (const a of DIGEST_AUDIENCES) {
        const b = before.digests[a];
        const n = after.digests[a];
        if (b.mode !== n.mode || (n.mode === "weekly" && b.day !== n.day)) out.push(`${AUDIENCE_LABELS[a]} digest: ${digestLabel(b)} to ${digestLabel(n)}`);
    }
    if (before.escalationDays !== after.escalationDays) out.push(`Escalation threshold: ${before.escalationDays} to ${after.escalationDays} working days`);
    if (before.escalateTo.mode !== after.escalateTo.mode || before.escalateTo.userIds.join() !== after.escalateTo.userIds.join())
        out.push("Escalate to changed");
    if (before.paused !== after.paused) out.push(after.paused ? "Digests paused" : "Digests resumed");
    if (before.escalateOnlyBlocking !== after.escalateOnlyBlocking)
        out.push(after.escalateOnlyBlocking ? "Escalation prompts only for items holding up work" : "Escalation prompts for every overdue item");
    if (JSON.stringify(before.reminders) !== JSON.stringify(after.reminders)) out.push("Client reminders changed");
    if (before.planChanges !== after.planChanges) out.push("Client approval for plan changes changed");
    return out;
}

const DAY_NAMES: Record<(typeof WEEKDAYS)[number], string> = {
    mon: "Monday",
    tue: "Tuesday",
    wed: "Wednesday",
    thu: "Thursday",
    fri: "Friday",
    sat: "Saturday",
    sun: "Sunday",
};
export const digestLabel = (d: DigestSetting) => (d.mode === "off" ? "Off" : d.mode === "daily" ? "Daily" : `Weekly on ${DAY_NAMES[d.day]}`);

/* ------------------------------------ Digest timing (M13.02) ------------------------------------ */

/** Team digests go at the start of the working day; the weekly ones on the report day at 16:00 local time. */
export const DIGEST_SEND_TIME: Record<DigestAudience, "start" | string> = {
    teamMembers: "start",
    clientProjectMembers: "16:00",
    leadership: "16:00",
    clientExecutives: "16:00",
};

/**
 * Whether a digest is due for someone now, and the period it belongs to (their local date), so it goes once.
 * Daily: every working day from the send time. Weekly: on the setting's day from the send time.
 */
export function digestDue(input: {
    setting: DigestSetting;
    now: number;
    zone: string | null;
    sendAt: string;
    calendar: WorkCalendar;
}): { period: string } | null {
    if (input.setting.mode === "off") return null;
    const local = localClock(input.now, input.zone);
    const day = toDay(local.day);
    const minutes = Number(input.sendAt.slice(0, 2)) * 60 + Number(input.sendAt.slice(3, 5));
    if (local.minutes < minutes) return null;
    if (input.setting.mode === "daily") return input.calendar.isWorkingDay(day) ? { period: local.day } : null;
    return weekdayOf(day) === WEEKDAYS.indexOf(input.setting.day) ? { period: local.day } : null;
}

/* ------------------------------------ Digest content (M13.02) ------------------------------------ */

export type DigestTask = { id: string; title: string; ownerId: string | null; endDate: string | null; status: string; type: string };
export type DigestClientAction = {
    id: string;
    title: string;
    ownerId: string | null;
    ownerName: string | null;
    dueDate: string | null;
    status: string;
    daysOverdue: number;
    /** Linked to a blocker: it is holding up the team's work. */
    blocking: boolean;
};

/** Everything a digest may say about one project, loaded once and shaped per audience. */
export type DigestProject = {
    id: string;
    name: string;
    kind: "client" | "internal";
    clientOrgId: string | null;
    health: { level: HealthLevel; reasons: string[] };
    /** What clients see (the portal snapshot); null when the PM hides the status. */
    client: { label: string | null; planned: number | null; actual: number | null } | null;
    milestones: { id: string; title: string; date: string }[];
    tasks: DigestTask[];
    blockers: { id: string; title: string; linkedItemIds: string[]; red: boolean }[];
    clientActions: DigestClientAction[];
    /** The project's escalation rule (M13.01), which also decides what executives hear about. */
    escalation: { days: number; onlyBlocking: boolean };
    /** Change requests moved in the last week. */
    changes: { id: string; code: string; title: string; status: string; clientVisible: boolean; at: string; itemIds: string[] }[];
    escalations: { title: string; at: string; to: string }[];
    /** The AI end of day summary (Spec C M08.05), for team and leadership digests only. */
    daySummary: string | null;
};

export type DigestLine = { text: string; strong?: boolean; tone?: "error" | "warning" };
export type DigestSection = { heading: string; link: string; lines: DigestLine[] };
export type Digest = { audience: DigestAudience; subject: string; intro: string; sections: DigestSection[]; empty: boolean; signature: string };

const short = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const HEALTH: Record<HealthLevel, string> = { on_track: "On track", at_risk: "At risk", off_track: "Off track", no_data: "Not planned yet" };
const CHANGE_WORDS: Record<string, string> = {
    captured: "received",
    assessed: "assessed",
    proceeding: "going ahead",
    deferred: "deferred",
    rejected: "declined",
    sent: "sent for approval",
    approved: "approved",
    acknowledged: "acknowledged",
    client_rejected: "declined by the client",
    applied: "applied to the plan",
};

/** A short stable hash, so a digest with nothing new can be skipped (M13.02 rule). */
export function signatureOf(value: unknown): string {
    const s = JSON.stringify(value);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
}

const finish = (audience: DigestAudience, subject: string, intro: string, sections: DigestSection[], key: unknown): Digest => {
    const kept = sections.filter((s) => s.lines.length);
    return { audience, subject, intro, sections: kept, empty: kept.length === 0, signature: signatureOf(key) };
};

/** Team Member, daily (M13.02): my tasks due today and overdue, blockers on my work, changes affecting me, today's check-in. */
export function teamDigest(input: { userId: string; today: string; projects: DigestProject[]; checkInToday: boolean; workspaceName: string }): Digest {
    const sections: DigestSection[] = [];
    const key: unknown[] = [];
    for (const p of input.projects) {
        const mine = p.tasks.filter((t) => t.ownerId === input.userId && t.type !== "phase" && t.status !== "done" && t.status !== "cancelled");
        const due = mine.filter((t) => t.endDate && t.endDate <= input.today).sort((a, b) => (a.endDate ?? "").localeCompare(b.endDate ?? ""));
        const ids = new Set(mine.map((t) => t.id));
        const blockers = p.blockers.filter((b) => b.linkedItemIds.some((id) => ids.has(id)));
        const changes = p.changes.filter((c) => c.status === "applied" && c.itemIds.some((id) => ids.has(id)));
        const lines: DigestLine[] = [
            ...due.map((t) => ({
                text: t.endDate! < input.today ? `Overdue since ${short(t.endDate!)}: ${t.title}` : `Due today: ${t.title}`,
                strong: true,
                tone: t.endDate! < input.today ? ("error" as const) : undefined,
            })),
            ...blockers.map((b) => ({ text: `Blocked: ${b.title}`, tone: "warning" as const })),
            ...changes.map((c) => ({ text: `Plan change ${c.code}: ${c.title}` })),
        ];
        sections.push({ heading: p.name, link: `/projects/${p.id}`, lines });
        key.push([p.id, due.map((t) => [t.id, t.endDate]), blockers.map((b) => b.id), changes.map((c) => c.id)]);
    }
    const d = finish("teamMembers", `Your day: ${input.workspaceName}`, "What needs you today across your projects.", sections, key);
    // The check-in alone has its own email: it does not make a digest worth sending.
    return { ...d, intro: input.checkInToday && !d.empty ? `${d.intro} Your check-in for today is waiting.` : d.intro };
}

/**
 * Client Project Member, weekly, one per project (M13.02): status, progress, milestones in the next 2 weeks, their
 * pending actions (overdue first), client visible changes this week. Structured data only: no AI text.
 */
export function clientDigest(input: { userId: string; today: string; project: DigestProject; vendorName: string }): Digest {
    const p = input.project;
    const lines: DigestLine[] = [];
    if (p.client?.label) lines.push({ text: `Status: ${p.client.label}`, strong: true });
    if (p.client && p.client.actual !== null && p.client.planned !== null)
        lines.push({ text: `Progress: ${p.client.actual}% done, ${p.client.planned}% planned by now` });
    const soon = fromDay(toDay(input.today) + 14);
    const milestones = p.milestones.filter((m) => m.date >= input.today && m.date <= soon);
    const actions = p.clientActions
        .filter((a) => a.ownerId === input.userId && a.status === "open")
        .sort((a, b) => b.daysOverdue - a.daysOverdue || (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9"));
    const changes = p.changes.filter((c) => c.clientVisible);
    const sections: DigestSection[] = [
        {
            heading: "Waiting on you",
            link: `/portal/projects/${p.id}?tab=actions`,
            lines: actions.map((a) => ({
                text: a.daysOverdue > 0 ? `${a.title}: overdue, was due ${short(a.dueDate!)}` : `${a.title}${a.dueDate ? `: due ${short(a.dueDate)}` : ""}`,
                strong: a.daysOverdue > 0,
                tone: a.daysOverdue > 0 ? ("error" as const) : undefined,
            })),
        },
        { heading: "Where it stands", link: `/portal/projects/${p.id}`, lines },
        {
            heading: "Milestones in the next 2 weeks",
            link: `/portal/projects/${p.id}?tab=timeline`,
            lines: milestones.map((m) => ({ text: `${m.title}: ${short(m.date)}` })),
        },
        {
            heading: "Changes this week",
            link: `/portal/projects/${p.id}?tab=changes`,
            lines: changes.map((c) => ({ text: `${c.code} ${c.title}: ${CHANGE_WORDS[c.status] ?? c.status}` })),
        },
    ];
    // Unchanged status, milestones, actions and changes mean nothing new to say.
    const key = [
        p.id,
        p.client?.label ?? null,
        p.client?.actual ?? null,
        milestones.map((m) => [m.id, m.date]),
        actions.map((a) => [a.id, a.dueDate]),
        changes.map((c) => [c.id, c.status]),
    ];
    const d = finish("clientProjectMembers", `${p.name}: this week`, `This week's update from ${input.vendorName}.`, sections, key);
    // Status alone is not news: a client digest needs actions, milestones or changes to be worth sending.
    return { ...d, empty: d.empty || (!actions.length && !milestones.length && !changes.length) };
}

/** Internal Leadership, weekly (M13.02): each project's health and reasons, red items, escalations sent. */
export function leadershipDigest(input: { today: string; projects: DigestProject[]; workspaceName: string }): Digest {
    const order: Record<HealthLevel, number> = { off_track: 0, at_risk: 1, no_data: 2, on_track: 3 };
    const sorted = [...input.projects].sort((a, b) => order[a.health.level] - order[b.health.level] || a.name.localeCompare(b.name));
    const sections = sorted.map((p) => ({
        heading: `${p.name}: ${HEALTH[p.health.level]}`,
        link: `/projects/${p.id}`,
        lines: [
            ...p.health.reasons.slice(0, 3).map((r) => ({ text: r, tone: p.health.level === "off_track" ? ("error" as const) : ("warning" as const) })),
            ...p.blockers.filter((b) => b.red).map((b) => ({ text: `Red blocker: ${b.title}`, tone: "error" as const })),
            ...p.escalations.map((e) => ({ text: `Escalated to ${e.to}: ${e.title}` })),
            ...(p.daySummary ? [{ text: p.daySummary }] : []),
            ...(p.health.level === "on_track" && !p.escalations.length ? [{ text: "On track, nothing needs you." }] : []),
        ],
    }));
    const key = sorted.map((p) => [p.id, p.health.level, p.health.reasons, p.blockers.filter((b) => b.red).map((b) => b.id), p.escalations.length]);
    const d = finish("leadership", `Projects this week: ${input.workspaceName}`, "Each project's health, red items and escalations.", sections, key);
    return { ...d, empty: !input.projects.length };
}

/** Executives hear about overdue items only once they reach the project's escalation rule (Ankit, 8 Dec 2026). */
const worthEscalating = (p: DigestProject, a: DigestClientAction) =>
    a.status === "open" && a.daysOverdue >= p.escalation.days && (!p.escalation.onlyBlocking || a.blocking);

/**
 * Client Executive, weekly when turned on (M13.02): one line per project of their organisation. Overdue items appear
 * only past the project's escalation rule, so day to day slips stay between the PM and the owner.
 */
export function executiveDigest(input: { today: string; projects: DigestProject[]; vendorName: string }): Digest {
    const sections: DigestSection[] = input.projects.map((p) => {
        const next = p.milestones.find((m) => m.date >= input.today);
        const overdue = p.clientActions.filter((a) => worthEscalating(p, a));
        const byOwner = new Map<string, number>();
        for (const a of overdue) byOwner.set(a.ownerName ?? "Unassigned", (byOwner.get(a.ownerName ?? "Unassigned") ?? 0) + 1);
        const parts = [
            p.client?.label ? p.client.label : null,
            next ? `next: ${next.title}, ${short(next.date)}` : null,
            overdue.length ? `holding up the work: ${[...byOwner].map(([n, c]) => `${n} (${c})`).join(", ")}` : null,
        ].filter(Boolean) as string[];
        return {
            heading: p.name,
            link: `/portal/projects/${p.id}`,
            lines: parts.length ? [{ text: parts.join("; "), tone: overdue.length ? ("error" as const) : undefined }] : [],
        };
    });
    const key = input.projects.map((p) => [
        p.id,
        p.client?.label ?? null,
        p.milestones[0]?.id ?? null,
        p.clientActions.filter((a) => worthEscalating(p, a)).map((a) => a.id),
    ]);
    return finish("clientExecutives", `Your projects with ${input.vendorName}`, `One line per project with ${input.vendorName}.`, sections, key);
}

/* ------------------------------------ Escalation (M13.03) ------------------------------------ */

export const ESCALATION_QUIET_DAYS = 2;

export type EscalationPrompt = { key: string; daysOverdue: number; round: number };

/**
 * When the PM should be prompted to escalate an overdue item. At or past the threshold (counting the client's
 * working days and holidays). After an escalation, again 2 working days later as the next round. Dismissing
 * hides the prompt for 2 working days: the key moves on every 2 working days, so a dismissed one comes back.
 */
export function escalationPrompt(
    item: { id: string; dueDate: string | null; status: string; escalatedAt: string | null; round: number },
    today: string,
    calendar: WorkCalendar,
    threshold: number,
): EscalationPrompt | null {
    if (item.status !== "open") return null;
    const days = workingDaysOverdue(item.dueDate, today, calendar);
    if (days < threshold) return null;
    if (item.escalatedAt) {
        const since = calendar.workingDaysBetween(toDay(item.escalatedAt.slice(0, 10)) + 1, toDay(today));
        if (since < ESCALATION_QUIET_DAYS) return null;
        const bucket = Math.floor((since - ESCALATION_QUIET_DAYS) / ESCALATION_QUIET_DAYS);
        return { key: `escalation:${item.id}:r${item.round + 1}:b${bucket}`, daysOverdue: days, round: item.round + 1 };
    }
    const bucket = Math.floor((days - threshold) / ESCALATION_QUIET_DAYS);
    return { key: `escalation:${item.id}:r1:b${bucket}`, daysOverdue: days, round: 1 };
}

/* ------------------------------------ Client reminders (M13.02 with M14.03) ------------------------------------ */

export type ReminderKind = "before" | "due" | "overdue";

/**
 * Which reminder, if any, the owner of a client action gets today (Ankit, 8 Dec 2026): a set number of working days
 * before it is due, on the due date, and once on the first working day it is overdue. Escalation takes over after that.
 * Each kind goes once per action (the caller keeps what was sent).
 */
export function reminderDue(
    a: { dueDate: string | null; status: string },
    today: string,
    calendar: WorkCalendar,
    rules: ClientReminders,
    sent: ReadonlySet<ReminderKind>,
): ReminderKind | null {
    if (a.status !== "open" || !a.dueDate || !calendar.isWorkingDay(toDay(today))) return null;
    const due = toDay(a.dueDate);
    const now = toDay(today);
    if (now > due) {
        if (!rules.overdue || sent.has("overdue")) return null;
        // Only on the first working day after the due date, never weeks later.
        return calendar.workingDaysBetween(due + 1, now) === 1 ? "overdue" : null;
    }
    if (now === due) return rules.onDue && !sent.has("due") ? "due" : null;
    if (rules.beforeDays > 0 && !sent.has("before") && calendar.workingDaysBetween(now + 1, due) <= rules.beforeDays) return "before";
    return null;
}

export function reminderText(kind: ReminderKind, title: string, due: string, projectName: string): { subject: string; body: string } {
    const day = new Date(`${due}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    if (kind === "before") return { subject: `Reminder: ${title} is due ${day}`, body: `${title} for ${projectName} is due on ${day}.` };
    if (kind === "due") return { subject: `Due today: ${title}`, body: `${title} for ${projectName} is due today.` };
    return { subject: `Overdue: ${title}`, body: `${title} for ${projectName} was due on ${day}. The team is waiting on it.` };
}

/** The message, from a template and never AI written, so it can go to the client without review (M13.03). */
export function escalationMessage(input: {
    kind: "client" | "internal";
    to: string[];
    ownerName: string;
    title: string;
    daysOverdue: number;
    blocks: string | null;
    projectName: string;
    pmName: string;
    round: number;
}): string {
    const greeting = input.to.length ? `Hi ${input.to.join(" and ")},` : "Hi,";
    const second = input.round > 1 ? "This is a second escalation. " : "";
    const what =
        input.kind === "client"
            ? `"${input.title}" (with ${input.ownerName}) is ${plural(input.daysOverdue, "working day")} overdue on ${input.projectName}.`
            : `"${input.title}" on ${input.projectName} has been blocked for ${plural(input.daysOverdue, "working day")} (owner: ${input.ownerName}).`;
    const blocks = input.blocks ? ` It is holding up ${input.blocks}.` : "";
    const ask = input.kind === "client" ? "Could you help get it moving, or let us know who should take it?" : "Could you help unblock it?";
    return `${greeting}\n\n${second}${what}${blocks} ${ask}\n\nThank you,\n${input.pmName}`;
}

/* ------------------------------------ Meeting slots (M13.06) ------------------------------------ */

export type SlotAttendee = {
    id: string;
    name: string;
    zone: string | null;
    workingDays: number[];
    hours: { start: string; end: string };
    holidays: readonly string[];
    /** Local dates away (full days of leave). */
    away: ReadonlySet<string>;
};

export type MeetingSlot = { start: number; end: number; score: number };

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Up to 5 times inside everyone's working hours, on their working days, avoiding leave and holidays, best overlap
 * first: the slot that sits furthest from anyone's start or end of day wins, then the earliest.
 */
export function meetingSlots(input: {
    attendees: SlotAttendee[];
    minutes: number;
    from: string;
    to: string;
    now: number;
    limit?: number;
    step?: number;
}): MeetingSlot[] {
    const step = input.step ?? 30;
    const found: MeetingSlot[] = [];
    if (!input.attendees.length || input.minutes < 15 || input.minutes > 480) return [];
    const calendars = new Map(input.attendees.map((a) => [a.id, new WorkCalendar(a.workingDays, a.holidays)]));
    const first = toDay(input.from);
    const last = Math.min(toDay(input.to), first + 31);
    for (let d = first - 1; d <= last + 1; d++) {
        const dayStart = d * 86_400_000;
        for (let m = 0; m < 1440; m += step) {
            const start = dayStart + m * 60_000;
            const end = start + input.minutes * 60_000;
            if (start < input.now) continue;
            let score = Infinity;
            for (const a of input.attendees) {
                const s = localClock(start, a.zone);
                const e = localClock(end - 60_000, a.zone);
                if (s.day !== e.day || s.day < input.from || s.day > input.to) {
                    score = -1;
                    break;
                }
                if (!calendars.get(a.id)!.isWorkingDay(toDay(s.day)) || a.away.has(s.day)) {
                    score = -1;
                    break;
                }
                const open = minutesOf(a.hours.start);
                const close = minutesOf(a.hours.end);
                const endMin = e.minutes + 1;
                if (s.minutes < open || endMin > close) {
                    score = -1;
                    break;
                }
                score = Math.min(score, s.minutes - open, close - endMin);
            }
            if (score >= 0) found.push({ start, end, score });
        }
    }
    found.sort((a, b) => b.score - a.score || a.start - b.start);
    const picked: MeetingSlot[] = [];
    for (const s of found) {
        // Keep the suggestions spread out: never two within an hour of each other.
        if (picked.some((p) => Math.abs(p.start - s.start) < 60 * 60_000)) continue;
        picked.push(s);
        if (picked.length >= (input.limit ?? 5)) break;
    }
    return picked;
}

/** A calendar invite (RFC 5545) for the email (M13.06). */
export function calendarInvite(input: {
    uid: string;
    start: number;
    end: number;
    title: string;
    description: string;
    organizer: { name: string; email: string };
    attendees: { name: string; email: string }[];
    now: number;
}): string {
    const stamp = (t: number) =>
        new Date(t)
            .toISOString()
            .replace(/[-:]/g, "")
            .replace(/\.\d{3}/, "");
    const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
    return [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Hourswise//Meetings//EN",
        "METHOD:REQUEST",
        "BEGIN:VEVENT",
        `UID:${input.uid}@hourswise`,
        `DTSTAMP:${stamp(input.now)}`,
        `DTSTART:${stamp(input.start)}`,
        `DTEND:${stamp(input.end)}`,
        `SUMMARY:${esc(input.title)}`,
        `DESCRIPTION:${esc(input.description)}`,
        `ORGANIZER;CN=${esc(input.organizer.name)}:mailto:${input.organizer.email}`,
        ...input.attendees.map((a) => `ATTENDEE;CN=${esc(a.name)};ROLE=REQ-PARTICIPANT;RSVP=TRUE:mailto:${a.email}`),
        "END:VEVENT",
        "END:VCALENDAR",
    ].join("\r\n");
}

/* ------------------------------------ Communication Window (M13.07) ------------------------------------ */

export type WindowDay = {
    day: string;
    /** Minutes in the viewer's day (may run below 0 or past 1440 when the other side's day starts earlier or ends later). */
    team: [number, number] | null;
    client: [number, number] | null;
    overlap: [number, number] | null;
};

/**
 * The hours both sides work, in the viewer's time zone, for the working week containing `today` (M13.07).
 * The client side uses the workspace's working hours in the client's zone (Ankit, 8 Dec 2026).
 */
export function communicationWindow(input: {
    today: string;
    viewerZone: string | null;
    team: { zone: string | null; hours: { start: string; end: string }; workingDays: number[] };
    client: { zone: string | null; hours: { start: string; end: string }; workingDays: number[] };
}): WindowDay[] {
    const monday = toDay(input.today) - weekdayOf(toDay(input.today));
    const out: WindowDay[] = [];
    const span = (day: string, side: typeof input.team): [number, number] | null => {
        if (!side.workingDays.includes(weekdayOf(toDay(day)))) return null;
        const s = zonedInstant(day, side.hours.start, side.zone);
        const e = zonedInstant(day, side.hours.end, side.zone);
        const base = zonedInstant(day, "00:00", input.viewerZone);
        return [Math.round((s - base) / 60_000), Math.round((e - base) / 60_000)];
    };
    for (let i = 0; i < 7; i++) {
        const day = fromDay(monday + i);
        if (!input.team.workingDays.includes(i) && !input.client.workingDays.includes(i)) continue;
        const team = span(day, input.team);
        const client = span(day, input.client);
        const overlap =
            team && client && Math.max(team[0], client[0]) < Math.min(team[1], client[1])
                ? ([Math.max(team[0], client[0]), Math.min(team[1], client[1])] as [number, number])
                : null;
        out.push({ day, team, client, overlap });
    }
    return out;
}

export const clockText = (minutes: number) => {
    const m = ((minutes % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
