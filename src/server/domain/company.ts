import { z } from "zod";
import { WEEKDAYS, type Weekday } from "@/lib/countries";

export type CompanyRole = "admin" | "member" | "leadership";

export type CompanyRecord = {
    id: string;
    name: string;
    logoUrl: string | null;
    country: string | null;
    website: string | null;
    industry: string | null;
    sizeBand: string | null;
    timezone: string | null;
    settings: unknown;
    aiEnabled: boolean;
    role: CompanyRole;
};

export type DuplicateMatch = { companyId: string; name: string; reason: "same_name" | "same_website" | "same_email_domain" };

/** One workspace or client portal a person belongs to (M01.03.S3). */
export type Membership = {
    companyId: string;
    companyName: string;
    logoUrl: string | null;
    kind: "internal" | "client";
    role: string;
    clientOrgName: string | null;
    welcomed: boolean;
    unread: number;
    /** Set when the workspace was deleted (M02.07.S2): it is locked until restored or removed. */
    deletedAt: string | null;
};

export type CreateCompanyRecord = {
    name: string;
    website: string | null;
    websiteDomain: string | null;
    logoUrl: string | null;
    emailDomain: string | null;
    industry: string | null;
    sizeBand: string | null;
    country: string | null;
    timezone: string | null;
    settings: WorkspaceSettingsData;
};

export { WEEKDAYS, type Weekday };

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time.");

export const workspaceSettingsSchema = z.object({
    workingDays: z.array(z.enum(WEEKDAYS)).min(1, "Pick at least one working day.").max(7),
    workingHours: z
        .object({ start: clock, end: clock })
        .default({ start: "09:00", end: "18:00" })
        .refine((h) => h.end > h.start, "The day has to end after it starts."),
    checkInTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a check-in time."),
    reportDay: z.enum(WEEKDAYS),
});
export type WorkspaceSettingsData = z.infer<typeof workspaceSettingsSchema>;

/**
 * Workspace settings as a value object: always valid, with sensible defaults,
 * and a tolerant reader for data coming back from the database or from AI.
 */
export class WorkspaceSettings {
    static readonly DEFAULTS: WorkspaceSettingsData = {
        workingDays: ["mon", "tue", "wed", "thu", "fri"],
        workingHours: { start: "09:00", end: "18:00" },
        checkInTime: "10:00",
        reportDay: "fri",
    };

    private constructor(private readonly data: WorkspaceSettingsData) {}

    static defaults(): WorkspaceSettings {
        return new WorkspaceSettings({
            ...WorkspaceSettings.DEFAULTS,
            workingDays: [...WorkspaceSettings.DEFAULTS.workingDays],
            workingHours: { ...WorkspaceSettings.DEFAULTS.workingHours },
        });
    }

    /** Validates; returns field errors instead of throwing. */
    static parse(input: unknown): { ok: true; value: WorkspaceSettings } | { ok: false; fieldErrors: Record<string, string> } {
        const parsed = workspaceSettingsSchema.safeParse(input);
        if (!parsed.success) {
            const fieldErrors: Record<string, string> = {};
            parsed.error.issues.forEach((i) => (fieldErrors[String(i.path[0] ?? "settings")] ??= i.message));
            return { ok: false, fieldErrors };
        }
        return { ok: true, value: new WorkspaceSettings(WorkspaceSettings.normalise(parsed.data)) };
    }

    /** Reads stored settings, falling back to defaults for anything missing or invalid. */
    static fromStored(input: unknown): WorkspaceSettings {
        const parsed = WorkspaceSettings.parse(input);
        return parsed.ok ? parsed.value : WorkspaceSettings.defaults();
    }

    /** Working days in calendar order, without duplicates. */
    private static normalise(data: WorkspaceSettingsData): WorkspaceSettingsData {
        const chosen = new Set(data.workingDays);
        return { ...data, workingDays: WEEKDAYS.filter((d) => chosen.has(d)) };
    }

    toJSON(): WorkspaceSettingsData {
        return { ...this.data, workingDays: [...this.data.workingDays], workingHours: { ...this.data.workingHours } };
    }
}

/** Website as entered ("acme.com", "https://www.acme.com/") to a clean URL, or null. */
export function normaliseWebsite(raw: string | null | undefined): string | null {
    const value = raw?.trim();
    if (!value) return null;
    const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    try {
        const url = new URL(withScheme);
        if (!url.hostname.includes(".")) return null;
        return `${url.protocol}//${url.hostname}`;
    } catch {
        return null;
    }
}

/** The host of a website, without "www.", for duplicate checks: "https://www.acme.com" to "acme.com". */
export function websiteDomainOf(website: string | null | undefined): string | null {
    const url = normaliseWebsite(website);
    if (!url) return null;
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
}

/* ---------------------------- Workspace defaults (M02) ---------------------------- */

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time.");

/** One check-in question. The blocker question cannot be removed: blockers feed M10. */
export const checkInQuestionSchema = z.object({
    id: z.string().min(1).max(40),
    text: z.string().trim().min(1, "Write the question, or remove it.").max(200, "Use 200 characters or fewer."),
    blocker: z.boolean().default(false),
});

/** M02.03 check-in defaults. The send time is the workspace's check-in time (each person's own time zone). */
export const checkInDefaultsSchema = z
    .object({
        enabled: z.boolean(),
        sendTime: clockTime,
        days: z.array(z.enum(WEEKDAYS)).min(1, "Pick at least one day."),
        reminderHours: z.number().int().min(1, "Use 1 to 24 hours.").max(24, "Use 1 to 24 hours."),
        questions: z.array(checkInQuestionSchema).min(1, "Keep at least one question.").max(5, "Use at most 5 questions."),
    })
    .refine((v) => v.questions.filter((q) => q.blocker).length === 1, { path: ["questions"], message: "The blocker question can't be removed." });
export type CheckInDefaults = z.infer<typeof checkInDefaultsSchema>;

export const DEFAULT_CHECK_IN_QUESTIONS: CheckInDefaults["questions"] = [
    { id: "done", text: "What did you finish since your last check-in?", blocker: false },
    { id: "next", text: "What are you working on next?", blocker: false },
    { id: "blocker", text: "Is anything blocking you?", blocker: true },
];

export const DIGEST_AUDIENCES = ["teamMembers", "clientProjectMembers", "leadership", "clientExecutives"] as const;
export type DigestAudience = (typeof DIGEST_AUDIENCES)[number];
const digestSchema = z.object({ mode: z.enum(["off", "daily", "weekly"]), day: z.enum(WEEKDAYS) });

/** M02.04 governance defaults: a digest per audience and the escalation threshold in working days. */
export const governanceDefaultsSchema = z.object({
    digests: z.object({ teamMembers: digestSchema, clientProjectMembers: digestSchema, leadership: digestSchema, clientExecutives: digestSchema }),
    escalationDays: z.number().int().min(1, "Use 1 to 30 working days.").max(30, "Use 1 to 30 working days."),
    /**
     * Prompt the PM to escalate only when the overdue client action is holding up work (linked to a blocker), so
     * executives hear about what matters (Ankit, 8 Dec 2026). The PM can still escalate anything overdue by hand.
     */
    escalateOnlyBlocking: z.boolean().default(true),
    /** Reminder emails to the client user who owns an action (Ankit, 8 Dec 2026): before it is due, on the day, and once when overdue. */
    reminders: z
        .object({ beforeDays: z.number().int().min(0).max(5), onDue: z.boolean(), overdue: z.boolean() })
        .default({ beforeDays: 1, onDue: true, overdue: true }),
    /** M07.07.S2 client approval for plan changes; a project can override it. Older settings default to PM decides. */
    planChanges: z.enum(["pm_decides", "change_request", "inform_only"]).default("pm_decides"),
    /** Who sees project budgets besides Admins and Leadership (Ankit, 8 Dec 2026). Projects can override it. */
    budgetVisibility: z.enum(["admins", "pms", "team"]).default("admins"),
});
export const PLAN_CHANGE_OPTIONS = ["pm_decides", "change_request", "inform_only"] as const;
export type PlanChangePolicy = (typeof PLAN_CHANGE_OPTIONS)[number];
export const PLAN_CHANGE_LABELS: Record<PlanChangePolicy, { label: string; hint: string }> = {
    pm_decides: { label: "PM decides per change", hint: "Apply now and Raise a change request are both offered." },
    change_request: { label: "Always through a change request", hint: "Apply now is hidden; every baseline change needs a change request." },
    inform_only: { label: "Inform only", hint: "Apply now is the default; change requests are still available." },
};
export type GovernanceDefaults = z.infer<typeof governanceDefaultsSchema>;

/** M02.06 who can create projects and the document defaults. */
export const projectPolicySchema = z
    .object({
        whoCanCreate: z.enum(["all", "chosen"]),
        creators: z.array(z.string().uuid()).max(500),
        documentVisibility: z.enum(["internal", "client"]),
        uploaders: z.enum(["pms_and_members", "pms_only"]),
    })
    .refine((v) => v.whoCanCreate === "all" || v.creators.length >= 0, { path: ["creators"], message: "Pick the people who can create projects." });
export type ProjectPolicy = z.infer<typeof projectPolicySchema>;

/**
 * Every workspace wide default in one place, read tolerantly from the stored settings:
 * anything missing or invalid falls back to the spec's defaults. Projects inherit these
 * unless they override a setting (M02 rule for every tab).
 */
export class WorkspaceConfig {
    private constructor(
        readonly workTime: WorkspaceSettingsData,
        readonly checkIns: CheckInDefaults,
        readonly governance: GovernanceDefaults,
        readonly projects: ProjectPolicy,
    ) {}

    static fromStored(stored: unknown): WorkspaceConfig {
        const raw = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>;
        const workTime = WorkspaceSettings.fromStored(raw).toJSON();
        const lastDay = workTime.reportDay;
        const checkIns = checkInDefaultsSchema.safeParse({ sendTime: workTime.checkInTime, ...((raw.checkIns as object) ?? {}) });
        const governance = governanceDefaultsSchema.safeParse(raw.governance);
        const projects = projectPolicySchema.safeParse(raw.projects);
        return new WorkspaceConfig(
            workTime,
            checkIns.success
                ? checkIns.data
                : {
                      enabled: true,
                      sendTime: workTime.checkInTime,
                      days: [...workTime.workingDays],
                      reminderHours: 3,
                      questions: DEFAULT_CHECK_IN_QUESTIONS.map((q) => ({ ...q })),
                  },
            governance.success
                ? governance.data
                : {
                      digests: {
                          teamMembers: { mode: "daily", day: lastDay },
                          clientProjectMembers: { mode: "weekly", day: lastDay },
                          leadership: { mode: "weekly", day: lastDay },
                          clientExecutives: { mode: "off", day: lastDay },
                      },
                      escalationDays: 3,
                      escalateOnlyBlocking: true,
                      reminders: { beforeDays: 1, onDue: true, overdue: true },
                      planChanges: "pm_decides",
                      budgetVisibility: "admins",
                  },
            projects.success ? projects.data : { whoCanCreate: "all", creators: [], documentVisibility: "internal", uploaders: "pms_and_members" },
        );
    }

    /** The settings to store: work time at the top level (as onboarding saves it), the other sections by name. */
    toStored(): Record<string, unknown> {
        const { sendTime, ...checkIns } = this.checkIns;
        return { ...this.workTime, checkInTime: sendTime, checkIns, governance: this.governance, projects: this.projects };
    }

    with(section: "workTime", value: WorkspaceSettingsData): WorkspaceConfig;
    with(section: "checkIns", value: CheckInDefaults): WorkspaceConfig;
    with(section: "governance", value: GovernanceDefaults): WorkspaceConfig;
    with(section: "projects", value: ProjectPolicy): WorkspaceConfig;
    with(section: "workTime" | "checkIns" | "governance" | "projects", value: unknown): WorkspaceConfig {
        const next = { workTime: this.workTime, checkIns: this.checkIns, governance: this.governance, projects: this.projects, [section]: value } as {
            workTime: WorkspaceSettingsData;
            checkIns: CheckInDefaults;
            governance: GovernanceDefaults;
            projects: ProjectPolicy;
        };
        // The check-in send time and the workspace check-in time are the same setting.
        if (section === "checkIns") next.workTime = { ...next.workTime, checkInTime: (value as CheckInDefaults).sendTime };
        if (section === "workTime") next.checkIns = { ...next.checkIns, sendTime: (value as WorkspaceSettingsData).checkInTime };
        return new WorkspaceConfig(next.workTime, next.checkIns, next.governance, next.projects);
    }
}

/** Can this person create projects in the workspace (M02.06)? Mirrors can_create_project in the database. */
export function canCreateProjects(role: CompanyRole, userId: string, policy: ProjectPolicy): boolean {
    if (role === "leadership") return false;
    if (role === "admin" || policy.whoCanCreate === "all") return true;
    return policy.creators.includes(userId);
}

/* --------------------------------- Holidays (M02.02) -------------------------------- */

export type Holiday = { id: string; day: string; name: string };
export type HolidayRow = { day: string; name: string };
export type HolidayProblem = { row: number; value: string; reason: string };

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

/** Reads a date written the ways people write them in a spreadsheet; returns YYYY-MM-DD or null. Day first for slashes (India, UK). */
export function readHolidayDate(raw: string): string | null {
    const v = raw.trim();
    const valid = (y: number, m: number, d: number) => {
        const date = new Date(Date.UTC(y, m - 1, d));
        return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
    };
    let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/);
    if (m) return valid(+m[1], +m[2], +m[3]);
    m = v.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
    if (m) return valid(+m[3], +m[2], +m[1]);
    m = v.match(/^(\d{1,2})[\s\-]([A-Za-z]{3,9})[\s\-,]+(\d{4})$/);
    if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) return valid(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]);
    m = v.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
    if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return valid(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
    return null;
}

/**
 * Checks uploaded rows (Date, Name). Good rows are kept, bad rows are listed with the reason
 * so they can be fixed (M02.02 edge case). A header row is skipped.
 */
export function parseHolidayRows(rows: string[][], existingDays: ReadonlySet<string> = new Set()): { good: HolidayRow[]; problems: HolidayProblem[] } {
    const good: HolidayRow[] = [];
    const problems: HolidayProblem[] = [];
    const seen = new Set<string>();
    rows.forEach((cells, i) => {
        const [rawDate = "", rawName = ""] = cells.map((c) => String(c ?? "").trim());
        if (!rawDate && !rawName) return;
        if (i === 0 && /date/i.test(rawDate) && /name/i.test(rawName)) return;
        const row = i + 1;
        if (!rawDate) return void problems.push({ row, value: rawName, reason: "The date is missing." });
        const day = readHolidayDate(rawDate);
        if (!day) return void problems.push({ row, value: rawDate, reason: "We couldn't read this date. Use a format like 2027-01-26." });
        if (!rawName) return void problems.push({ row, value: rawDate, reason: "The name is missing." });
        if (rawName.length > 120) return void problems.push({ row, value: rawDate, reason: "Use a name of 120 characters or fewer." });
        if (seen.has(day)) return void problems.push({ row, value: rawDate, reason: "This date is listed twice." });
        if (existingDays.has(day)) return void problems.push({ row, value: rawDate, reason: "This date is already a holiday." });
        seen.add(day);
        good.push({ day, name: rawName });
    });
    return { good, problems };
}

/** Very small CSV reader: quoted fields, commas inside quotes, CRLF. */
export function readCsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"' && text[i + 1] === '"') {
                cell += '"';
                i++;
            } else if (ch === '"') quoted = false;
            else cell += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ",") {
            row.push(cell);
            cell = "";
        } else if (ch === "\n" || ch === "\r") {
            if (ch === "\r" && text[i + 1] === "\n") i++;
            row.push(cell);
            rows.push(row);
            row = [];
            cell = "";
        } else cell += ch;
    }
    if (cell || row.length) {
        row.push(cell);
        rows.push(row);
    }
    return rows.map((r) => r.map((c) => c.replace(/^﻿/, "")));
}
