import { z } from "zod";

export type CompanyRole = "admin" | "member" | "leadership";

export type CompanyRecord = {
    id: string;
    name: string;
    website: string | null;
    industry: string | null;
    sizeBand: string | null;
    timezone: string | null;
    settings: unknown;
    role: CompanyRole;
};

export type DuplicateMatch = { name: string; reason: "same_name" | "same_email_domain" };

export type CreateCompanyRecord = {
    name: string;
    website: string | null;
    emailDomain: string | null;
    industry: string | null;
    sizeBand: string | null;
    country: string | null;
    timezone: string | null;
    settings: WorkspaceSettingsData;
};

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const workspaceSettingsSchema = z.object({
    workingDays: z.array(z.enum(WEEKDAYS)).min(1, "Pick at least one working day.").max(7),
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
        checkInTime: "10:00",
        reportDay: "fri",
    };

    private constructor(private readonly data: WorkspaceSettingsData) {}

    static defaults(): WorkspaceSettings {
        return new WorkspaceSettings({ ...WorkspaceSettings.DEFAULTS, workingDays: [...WorkspaceSettings.DEFAULTS.workingDays] });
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
        return { ...this.data, workingDays: [...this.data.workingDays] };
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
