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
