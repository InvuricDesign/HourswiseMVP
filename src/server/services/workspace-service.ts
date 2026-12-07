import "server-only";
import { z } from "zod";
import {
    type CompanyRecord,
    type DuplicateMatch,
    WEEKDAYS,
    WorkspaceSettings,
    type WorkspaceSettingsData,
    normaliseWebsite,
    workspaceSettingsSchema,
} from "@/server/domain/company";
import type { AuthUser } from "@/server/domain/user";
import { workDomainOf } from "@/server/domain/user";
import type { CompanyRepository } from "@/server/ports";
import type { AIService } from "@/server/services/ai-service";
import { type Result, fail, ok } from "@/server/result";

export const SIZE_BANDS = ["1 to 10", "11 to 50", "51 to 200", "201 to 1,000", "More than 1,000"] as const;
export const INDUSTRIES = [
    "Software and IT services",
    "Agency or studio",
    "Consulting",
    "Financial services",
    "Healthcare",
    "Education",
    "Manufacturing",
    "Retail and ecommerce",
    "Other",
] as const;

export const companyDetailsSchema = z.object({
    name: z.string().trim().min(2, "Enter your company name.").max(120, "Use 120 characters or fewer."),
    website: z
        .string()
        .trim()
        .max(200)
        .refine((v) => v === "" || normaliseWebsite(v) !== null, "Enter a website like acme.com, or leave it empty."),
    sizeBand: z.enum(SIZE_BANDS, { message: "Pick your team size." }),
    industry: z.enum(INDUSTRIES, { message: "Pick the closest industry." }),
    timezone: z.string().trim().min(1, "Pick your time zone.").max(64),
});
export type CompanyDetails = z.infer<typeof companyDetailsSchema>;

/** Time zones where the work week usually runs Sunday to Thursday. A Set for O(1) lookups. */
const SUNDAY_TO_THURSDAY_ZONES: ReadonlySet<string> = new Set([
    "Asia/Riyadh",
    "Asia/Kuwait",
    "Asia/Qatar",
    "Asia/Bahrain",
    "Asia/Jerusalem",
    "Asia/Tel_Aviv",
    "Africa/Cairo",
    "Asia/Muscat",
    "Asia/Amman",
]);

const suggestionSchema = workspaceSettingsSchema.extend({ reason: z.string().max(400) });

export type SettingsSuggestion = { settings: WorkspaceSettingsData; source: "ai" | "standard"; reason: string; aiMessage?: string };

/** Company workspace setup (W01 TF02). */
export class WorkspaceService {
    constructor(
        private readonly companies: CompanyRepository,
        private readonly ai: AIService,
    ) {}

    listMine(): Promise<CompanyRecord[]> {
        return this.companies.listForCurrentUser();
    }

    countMembers(companyId: string) {
        return this.companies.countMembers(companyId);
    }

    /** Step 1: validate details and look for an existing workspace that looks like the same company. */
    async checkDetails(user: AuthUser, input: CompanyDetails): Promise<Result<{ duplicates: DuplicateMatch[] }>> {
        const duplicates = await this.companies.findPossibleDuplicates(input.name, workDomainOf(user.email));
        // If the check itself fails, don't block setup: carry on without a warning.
        return ok({ duplicates: duplicates.ok ? duplicates.data : [] });
    }

    /** Step 2: AI suggests working rhythm settings; standard settings when AI is unavailable. */
    async suggestSettings(user: AuthUser, input: CompanyDetails): Promise<SettingsSuggestion> {
        const standard = this.standardSettingsFor(input.timezone);

        // Onboarding AI is complimentary: recorded, never counted against credits.
        const ai = await this.ai.askJSON({ companyId: null, userId: user.id, feature: "workspace_settings", complimentary: true }, {
            system: "You help project managers set up Hourswise, a project management assistant. You suggest sensible defaults for a company's working rhythm.",
            prompt: [
                `Company: ${input.name}`,
                `Industry: ${input.industry}`,
                `Team size: ${input.sizeBand}`,
                `Time zone: ${input.timezone}`,
                "",
                "Suggest: workingDays (array of mon,tue,wed,thu,fri,sat,sun), checkInTime (HH:MM, 24h, when the daily check-in goes out, usually an hour after the workday starts), reportDay (one weekday for the weekly status report).",
                'Also give "reason": one or two plain sentences, no dashes, explaining the suggestion for this company.',
                `If unsure, use: ${JSON.stringify(standard)}.`,
            ].join("\n"),
            schema: suggestionSchema,
            maxTokens: 400,
            timeoutMs: 20_000,
        });

        if (!ai.ok) {
            return {
                settings: standard,
                source: "standard",
                reason: "Standard settings for your time zone. Change anything that doesn't fit.",
                aiMessage: ai.message,
            };
        }
        const parsed = WorkspaceSettings.parse(ai.data);
        if (!parsed.ok)
            return {
                settings: standard,
                source: "standard",
                reason: "Standard settings for your time zone.",
                aiMessage: "AI returned something we couldn't use.",
            };
        return { settings: parsed.value.toJSON(), source: "ai", reason: ai.data.reason };
    }

    /** Create the workspace and make the creator its admin. */
    async create(user: AuthUser, details: CompanyDetails, settingsInput: unknown): Promise<Result<{ id: string }>> {
        if (!user.emailVerified) return fail("not_verified", "Verify your email before creating a workspace.");
        const settings = WorkspaceSettings.parse(settingsInput);
        if (!settings.ok) return fail("invalid_settings", "Please check the settings.", settings.fieldErrors);

        return this.companies.create({
            name: details.name,
            website: normaliseWebsite(details.website),
            emailDomain: workDomainOf(user.email),
            industry: details.industry,
            sizeBand: details.sizeBand,
            country: null,
            timezone: details.timezone,
            settings: settings.value.toJSON(),
        });
    }

    private standardSettingsFor(timezone: string): WorkspaceSettingsData {
        const defaults = WorkspaceSettings.defaults().toJSON();
        if (SUNDAY_TO_THURSDAY_ZONES.has(timezone)) {
            return { ...defaults, workingDays: WEEKDAYS.filter((d) => d !== "fri" && d !== "sat"), reportDay: "thu" };
        }
        return defaults;
    }
}
