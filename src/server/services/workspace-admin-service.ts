import JSZip from "jszip";
import { z } from "zod";
import { isCountryCode } from "@/lib/countries";
import { currentZoneName } from "@/lib/time-zones";
import {
    type CheckInDefaults,
    type CompanyRecord,
    type GovernanceDefaults,
    type Holiday,
    type HolidayProblem,
    type ProjectPolicy,
    WEEKDAYS,
    WorkspaceConfig,
    type WorkspaceSettingsData,
    checkInDefaultsSchema,
    governanceDefaultsSchema,
    normaliseWebsite,
    parseHolidayRows,
    projectPolicySchema,
    readHolidayDate,
    websiteDomainOf,
    workspaceSettingsSchema,
} from "@/server/domain/company";
import type { AuthUser } from "@/server/domain/user";
import type { CompanyPatch, CompanyRepository, LogoStorage, WorkspaceExportStore, WorkspaceMember } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
import type { LimitsService, UsageSummary } from "@/server/services/limits-service";
import type { NotificationService } from "@/server/services/notification-service";
import { INDUSTRIES, SIZE_BANDS } from "@/server/services/workspace-service";

const optional = <T extends readonly [string, ...string[]]>(values: T) => z.union([z.literal(""), z.enum(values)]);

/** M02.01 Company tab. Changing the name or website reruns no duplicate check. */
export const companyProfileSchema = z.object({
    name: z.string().trim().min(1, "Enter your company name.").min(2, "Use at least 2 characters.").max(80, "Use 80 characters or fewer."),
    website: z
        .string()
        .trim()
        .max(200)
        .refine((v) => v === "" || normaliseWebsite(v) !== null, "Enter a website like acme.com, or leave it empty."),
    country: z.string().refine(isCountryCode, "Pick your country."),
    industry: optional(INDUSTRIES),
    sizeBand: optional(SIZE_BANDS),
});
export type CompanyProfileInput = z.infer<typeof companyProfileSchema>;

/** M02.02 Working time: days, hours, time zone (check-in time and report day stay as they are). */
export const workingTimeSchema = z.object({
    workingDays: workspaceSettingsSchema.shape.workingDays,
    workingHours: z
        .object({ start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })
        .refine((h) => h.end > h.start, { message: "The day has to end after it starts.", path: ["end"] }),
    timezone: z
        .string()
        .transform(currentZoneName)
        .refine((tz) => {
            try {
                new Intl.DateTimeFormat("en", { timeZone: tz });
                return true;
            } catch {
                return false;
            }
        }, "Pick your time zone."),
});

export type SettingsOverview = {
    company: { id: string; name: string; website: string; country: string; industry: string; sizeBand: string; timezone: string; logoUrl: string | null };
    config: { workTime: WorkspaceSettingsData; checkIns: CheckInDefaults; governance: GovernanceDefaults; projects: ProjectPolicy };
    holidays: Holiday[];
    members: WorkspaceMember[];
    ai: { enabled: boolean; usedCredits: number; limit: number | null; topFeatures: { feature: string; credits: number; runs: number }[] };
    plan: UsageSummary | null;
};

type FieldErrors = Record<string, string>;
const errorsOf = (issues: { path: PropertyKey[]; message: string }[]): FieldErrors => {
    const out: FieldErrors = {};
    for (const i of issues) out[i.path.map(String).join(".") || "form"] ??= i.message;
    return out;
};

const ADMIN_ONLY = fail("not_admin", "Only Workspace Admins can change settings.");

/**
 * Workspace Administration (Spec A, M02). One Settings page, a tab per area, each saved on its own.
 * Every saved change goes to change history. Projects inherit these defaults unless they override them.
 */
export class WorkspaceAdminService {
    constructor(
        private readonly companies: CompanyRepository,
        private readonly logos: LogoStorage,
        private readonly exports: WorkspaceExportStore,
        private readonly history: ChangeHistoryService,
        private readonly limits: LimitsService,
        private readonly notifications: NotificationService,
    ) {}

    async overview(company: CompanyRecord): Promise<SettingsOverview> {
        const config = WorkspaceConfig.fromStored(company.settings);
        const [holidays, members, features, credits, plan] = await Promise.all([
            this.companies.holidays(company.id),
            this.companies.members(company.id),
            this.companies.aiFeatures(company.id),
            this.limits.check(company.id, "ai_credits_per_month", 0),
            this.limits.summary(company.id),
        ]);
        return {
            company: {
                id: company.id,
                name: company.name,
                website: company.website ?? "",
                country: company.country ?? "",
                industry: company.industry ?? "",
                sizeBand: company.sizeBand ?? "",
                timezone: currentZoneName(company.timezone ?? "UTC"),
                logoUrl: company.logoUrl,
            },
            config: { workTime: config.workTime, checkIns: config.checkIns, governance: config.governance, projects: config.projects },
            holidays,
            members,
            ai: { enabled: company.aiEnabled, usedCredits: credits.used, limit: credits.limit, topFeatures: features },
            plan,
        };
    }

    /* ------------------------------ M02.01 Company ------------------------------ */

    async saveCompany(user: AuthUser, company: CompanyRecord, input: unknown): Promise<Result<null>> {
        if (company.role !== "admin") return ADMIN_ONLY;
        const parsed = companyProfileSchema.safeParse(input);
        if (!parsed.success) return fail("invalid", "Check the highlighted fields.", errorsOf(parsed.error.issues));
        const patch: CompanyPatch = {
            name: parsed.data.name,
            website: normaliseWebsite(parsed.data.website),
            websiteDomain: websiteDomainOf(parsed.data.website),
            country: parsed.data.country,
            industry: parsed.data.industry || null,
            sizeBand: parsed.data.sizeBand || null,
        };
        const saved = await this.companies.updateCompany(company.id, patch);
        if (saved.ok) {
            await this.record(
                user,
                company,
                "company",
                {
                    name: company.name,
                    website: company.website,
                    country: company.country,
                    industry: company.industry,
                    sizeBand: company.sizeBand,
                },
                { name: patch.name, website: patch.website, country: patch.country, industry: patch.industry, sizeBand: patch.sizeBand },
            );
        }
        return saved;
    }

    async uploadLogo(user: AuthUser, company: CompanyRecord, file: File): Promise<Result<{ url: string }>> {
        if (company.role !== "admin") return ADMIN_ONLY;
        const uploaded = await this.logos.upload(company.id, file);
        if (!uploaded.ok) return uploaded;
        const saved = await this.companies.updateCompany(company.id, { logoUrl: uploaded.data.url });
        if (!saved.ok) {
            await this.logos.remove(uploaded.data.url);
            return saved;
        }
        if (company.logoUrl) await this.logos.remove(company.logoUrl);
        await this.record(user, company, "company", { logo: company.logoUrl }, { logo: uploaded.data.url });
        return uploaded;
    }

    async removeLogo(user: AuthUser, company: CompanyRecord): Promise<Result<null>> {
        if (company.role !== "admin") return ADMIN_ONLY;
        if (!company.logoUrl) return ok(null);
        const saved = await this.companies.updateCompany(company.id, { logoUrl: null });
        if (saved.ok) {
            await this.logos.remove(company.logoUrl);
            await this.record(user, company, "company", { logo: company.logoUrl }, { logo: null });
        }
        return saved;
    }

    /* ---------------------------- M02.02 Working time ---------------------------- */

    /**
     * Saves days, hours and time zone. Existing plan dates never move (dates are stored, not derived);
     * durations and stale counts use the new days from now on, and PMs of active projects are told.
     */
    async saveWorkingTime(user: AuthUser, company: CompanyRecord, input: unknown): Promise<Result<{ toldPms: number }>> {
        if (company.role !== "admin") return ADMIN_ONLY;
        const parsed = workingTimeSchema.safeParse(input);
        if (!parsed.success) return fail("invalid", "Check the highlighted fields.", errorsOf(parsed.error.issues));
        const config = WorkspaceConfig.fromStored(company.settings);
        const before = config.workTime;
        const days = new Set(parsed.data.workingDays);
        const workTime: WorkspaceSettingsData = {
            ...before,
            workingDays: WEEKDAYS.filter((d) => days.has(d)),
            workingHours: parsed.data.workingHours,
        };
        const next = config.with("workTime", workTime);
        const saved = await this.companies.updateCompany(company.id, { settings: next.toStored(), timezone: parsed.data.timezone });
        if (!saved.ok) return saved;
        await this.record(user, company, "working_time", { ...before, timezone: company.timezone }, { ...workTime, timezone: parsed.data.timezone });

        let toldPms = 0;
        if (before.workingDays.join() !== workTime.workingDays.join()) toldPms = await this.tellPmsAboutWorkingDays(user, company);
        return ok({ toldPms });
    }

    private async tellPmsAboutWorkingDays(user: AuthUser, company: CompanyRecord) {
        const projects = await this.companies.activeProjectPms(company.id);
        let told = 0;
        for (const p of projects) {
            if (p.pmIds.length === 0) continue;
            const r = await this.notifications.notify(
                { companyId: company.id, workspaceName: company.name, replyTo: null, actorId: user.id },
                {
                    type: "working_days_changed",
                    recipients: p.pmIds,
                    projectId: p.projectId,
                    title: `Working days changed for ${company.name}`,
                    body: `${p.projectName}: no dates moved. Durations and stale counts use the new working days from now on.`,
                    link: `/projects/${p.projectId}/plan`,
                    reason: `you're the PM of ${p.projectName}`,
                    inApp: true,
                    email: false,
                },
            );
            told += r.notified;
        }
        return told;
    }

    async addHoliday(user: AuthUser, company: CompanyRecord, input: { day: string; name: string }): Promise<Result<null>> {
        if (company.role !== "admin") return ADMIN_ONLY;
        const day = readHolidayDate(input.day ?? "");
        const name = (input.name ?? "").trim();
        if (!day) return fail("invalid", "Pick a date.", { day: "Pick a date." });
        if (!name) return fail("invalid", "Name the holiday.", { name: "Name the holiday." });
        if (name.length > 120) return fail("invalid", "Use 120 characters or fewer.", { name: "Use 120 characters or fewer." });
        const existing = await this.companies.holidays(company.id);
        if (existing.some((h) => h.day === day)) return fail("duplicate", "That date is already a holiday.", { day: "That date is already a holiday." });
        const added = await this.companies.addHolidays(company.id, [{ day, name }]);
        if (!added.ok) return added;
        await this.history.recordEvent({ companyId: company.id, projectId: null, changedBy: user.id }, "workspace", company.id, "holiday_added", { day, name });
        return ok(null);
    }

    async updateHoliday(user: AuthUser, company: CompanyRecord, id: string, input: { day: string; name: string }): Promise<Result<null>> {
        if (company.role !== "admin") return ADMIN_ONLY;
        const day = readHolidayDate(input.day ?? "");
        const name = (input.name ?? "").trim();
        if (!day) return fail("invalid", "Pick a date.", { day: "Pick a date." });
        if (!name || name.length > 120)
            return fail("invalid", "Name the holiday in 120 characters or fewer.", { name: "Name the holiday in 120 characters or fewer." });
        const before = (await this.companies.holidays(company.id)).find((h) => h.id === id);
        const saved = await this.companies.updateHoliday(id, { day, name });
        if (saved.ok)
            await this.history.recordPatch(
                { companyId: company.id, projectId: null, changedBy: user.id },
                "workspace",
                company.id,
                { holiday: before ?? null },
                { holiday: { day, name } },
            );
        return saved;
    }

    async deleteHoliday(user: AuthUser, company: CompanyRecord, id: string): Promise<Result<null>> {
        if (company.role !== "admin") return ADMIN_ONLY;
        const before = (await this.companies.holidays(company.id)).find((h) => h.id === id);
        const removed = await this.companies.deleteHoliday(id);
        if (removed.ok && before)
            await this.history.recordEvent({ companyId: company.id, projectId: null, changedBy: user.id }, "workspace", company.id, "holiday_removed", before);
        return removed;
    }

    /** Upload (CSV or Excel read in the browser into rows): good rows are imported, bad rows come back with the reason. */
    async importHolidays(user: AuthUser, company: CompanyRecord, rows: string[][]): Promise<Result<{ imported: number; problems: HolidayProblem[] }>> {
        if (company.role !== "admin") return ADMIN_ONLY;
        if (!Array.isArray(rows) || rows.length > 2000) return fail("invalid", "Upload a file with up to 2,000 rows.");
        const existing = new Set((await this.companies.holidays(company.id)).map((h) => h.day));
        const { good, problems } = parseHolidayRows(
            rows.map((r) => (Array.isArray(r) ? r.slice(0, 2).map((c) => String(c ?? "").slice(0, 200)) : [])),
            existing,
        );
        const added = await this.companies.addHolidays(company.id, good);
        if (!added.ok) return added;
        if (good.length)
            await this.history.recordEvent({ companyId: company.id, projectId: null, changedBy: user.id }, "workspace", company.id, "holidays_imported", {
                count: good.length,
            });
        return ok({ imported: added.data, problems });
    }

    /* ---------------------- M02.03, M02.04, M02.06 defaults ---------------------- */

    saveCheckIns(user: AuthUser, company: CompanyRecord, input: unknown) {
        return this.saveSection(user, company, "checkIns", checkInDefaultsSchema, input);
    }

    saveGovernance(user: AuthUser, company: CompanyRecord, input: unknown) {
        return this.saveSection(user, company, "governance", governanceDefaultsSchema, input);
    }

    async saveProjectPolicy(user: AuthUser, company: CompanyRecord, input: unknown): Promise<Result<null>> {
        const parsed = projectPolicySchema.safeParse(input);
        if (parsed.success && parsed.data.whoCanCreate === "chosen") {
            // Only internal Admins and Team Members can be chosen; Internal Leadership never creates projects.
            const allowed = new Set((await this.companies.members(company.id)).filter((m) => m.role === "member").map((m) => m.userId));
            parsed.data.creators = parsed.data.creators.filter((id) => allowed.has(id));
            return this.saveSection(user, company, "projects", projectPolicySchema, parsed.data);
        }
        return this.saveSection(user, company, "projects", projectPolicySchema, input);
    }

    private async saveSection<K extends "checkIns" | "governance" | "projects">(
        user: AuthUser,
        company: CompanyRecord,
        section: K,
        schema: z.ZodTypeAny,
        input: unknown,
    ): Promise<Result<null>> {
        if (company.role !== "admin") return ADMIN_ONLY;
        const parsed = schema.safeParse(input);
        if (!parsed.success) return fail("invalid", "Check the highlighted fields.", errorsOf(parsed.error.issues));
        const config = WorkspaceConfig.fromStored(company.settings);
        const next = config.with(section as "projects", parsed.data as ProjectPolicy);
        const saved = await this.companies.updateCompany(company.id, { settings: next.toStored() });
        if (saved.ok) await this.record(user, company, section, flatten(config[section] as object), flatten(next[section] as object));
        return saved;
    }

    /* --------------------------------- M02.05 AI --------------------------------- */

    /** AI off: no AI calls anywhere in the workspace (the AI service reads this switch before every call). */
    async setAi(user: AuthUser, company: CompanyRecord, enabled: boolean): Promise<Result<null>> {
        if (company.role !== "admin") return ADMIN_ONLY;
        const saved = await this.companies.updateCompany(company.id, { aiEnabled: enabled });
        if (saved.ok) await this.record(user, company, "ai", { enabled: company.aiEnabled }, { enabled });
        return saved;
    }

    /* ------------------------------ M02.07 Danger zone ------------------------------ */

    /** A ZIP of every record (CSV and JSON) and every uploaded file; the Admin gets a link valid for 24 hours. */
    async exportWorkspace(user: AuthUser, company: CompanyRecord): Promise<Result<{ url: string; expiresAt: string; emailed: boolean }>> {
        if (company.role !== "admin") return fail("not_admin", "Only Workspace Admins can export the workspace.");
        const data = await this.exports.collect(company.id);
        if (!data.ok) return data;

        const zip = new JSZip();
        const stamp = new Date().toISOString().slice(0, 10);
        zip.file(
            "README.txt",
            `Export of ${company.name} from Hourswise, ${stamp}.\nEvery table is in data/ as CSV and JSON. Uploaded documents are in files/.\n`,
        );
        for (const [name, rows] of Object.entries(data.data.tables)) {
            zip.file(`data/${name}.json`, JSON.stringify(rows, null, 2));
            zip.file(`data/${name}.csv`, toCsv(rows));
        }
        const usedNames = new Set<string>();
        for (const f of data.data.files) {
            const bytes = await this.exports.readFile(f.path);
            if (!bytes) continue;
            let name = f.name.replace(/[\\/:*?"<>|]+/g, "_");
            for (let i = 2; usedNames.has(name); i++) name = f.name.replace(/(\.[^.]*)?$/, ` (${i})$1`);
            usedNames.add(name);
            zip.file(`files/${name}`, bytes);
        }
        const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
        const saved = await this.exports.save(company.id, bytes);
        if (!saved.ok) return saved;

        const emailed = await this.notifications.emailAddress(
            { companyId: company.id, workspaceName: company.name, replyTo: null, actorId: user.id },
            user.email,
            {
                title: `Your ${company.name} export is ready`,
                body: "The download link works for 24 hours.",
                actionLabel: "Download export",
                link: saved.data.url,
                reason: `you asked for an export of ${company.name}`,
            },
        );
        await this.history.recordEvent({ companyId: company.id, projectId: null, changedBy: user.id }, "workspace", company.id, "exported", {
            at: new Date().toISOString(),
        });
        return ok({ ...saved.data, emailed: emailed !== "failed" });
    }

    /** Locks the workspace at once for everyone; any Admin can restore it for 30 days. All Admins are emailed. */
    async deleteWorkspace(user: AuthUser, company: CompanyRecord, confirmName: string): Promise<Result<null>> {
        if (company.role !== "admin") return fail("not_admin", "Only Workspace Admins can delete the workspace.");
        // Find the Admins before the workspace locks; afterwards nobody can read its members.
        const admins = (await this.companies.members(company.id)).filter((m) => m.role === "admin");
        const deleted = await this.companies.deleteWorkspace(company.id, confirmName);
        if (!deleted.ok) return deleted;
        const who = user.fullName ?? user.email;
        for (const admin of admins) {
            await this.notifications.emailAddress({ companyId: null, workspaceName: company.name, replyTo: null, actorId: user.id }, admin.email, {
                title: `${company.name} was deleted`,
                body: `${who} deleted the workspace. It is locked for everyone now. Any Admin can restore it within 30 days; after that everything is removed permanently.`,
                actionLabel: "Restore workspace",
                link: `/workspace-deleted/${company.id}`,
                reason: `you're an Admin of ${company.name}`,
            });
        }
        return deleted;
    }

    restoreWorkspace(companyId: string) {
        return this.companies.restoreWorkspace(companyId);
    }

    /* ---------------------------------- Helpers ---------------------------------- */

    private async record(user: AuthUser, company: CompanyRecord, area: string, before: Record<string, unknown>, after: Record<string, unknown>) {
        const prefixed = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [`${area}.${k}`, v]));
        await this.history.recordPatch(
            { companyId: company.id, projectId: null, changedBy: user.id },
            "workspace",
            company.id,
            prefixed(before),
            prefixed(after),
        );
    }
}

/** Nested settings to one level of dotted keys, so history shows exactly which setting changed. */
function flatten(value: object, prefix = ""): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) Object.assign(out, flatten(v, key));
        else out[key] = v;
    }
    return out;
}

/** Rows to CSV with a header of every key; nested values as JSON. */
export function toCsv(rows: Record<string, unknown>[]): string {
    if (rows.length === 0) return "";
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const cell = (v: unknown) => {
        const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
        return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [keys.join(","), ...rows.map((r) => keys.map((k) => cell(r[k])).join(","))].join("\r\n") + "\r\n";
}
