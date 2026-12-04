import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { CompanyRecord, CompanyRole, CreateCompanyRecord, DuplicateMatch } from "@/server/domain/company";
import type { CompanyRepository } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

type CompanyRow = {
    id: string;
    name: string;
    website: string | null;
    industry: string | null;
    size_band: string | null;
    timezone: string | null;
    settings: unknown;
};

/** CompanyRepository backed by Supabase (RLS limits every query to the user's companies). */
export class SupabaseCompanyRepository implements CompanyRepository {
    constructor(private readonly db: SupabaseClient) {}

    async listForCurrentUser(): Promise<CompanyRecord[]> {
        // One joined query instead of one query per company.
        const { data, error } = await this.db
            .from("company_members")
            .select("role, companies(id, name, website, industry, size_band, timezone, settings)")
            .order("created_at", { ascending: true });
        if (error || !data) return [];
        return data.flatMap((row) => {
            const c = row.companies as unknown as CompanyRow | null;
            if (!c) return [];
            return [
                {
                    id: c.id,
                    name: c.name,
                    website: c.website,
                    industry: c.industry,
                    sizeBand: c.size_band,
                    timezone: c.timezone,
                    settings: c.settings,
                    role: row.role as CompanyRole,
                },
            ];
        });
    }

    async findPossibleDuplicates(name: string, emailDomain: string | null): Promise<Result<DuplicateMatch[]>> {
        const { data, error } = await this.db.rpc("find_possible_duplicate_companies", { p_name: name, p_email_domain: emailDomain });
        if (error) return fail("duplicate_check_failed", GENERIC_ERROR);
        return ok(
            (data ?? []).map((r: { company_name: string; match_reason: DuplicateMatch["reason"] }) => ({ name: r.company_name, reason: r.match_reason })),
        );
    }

    async create(input: CreateCompanyRecord): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db.rpc("create_company", {
            p_name: input.name,
            p_website: input.website,
            p_email_domain: input.emailDomain,
            p_industry: input.industry,
            p_size_band: input.sizeBand,
            p_country: input.country,
            p_timezone: input.timezone,
            p_settings: input.settings,
        });
        if (error || !data) {
            if (error?.code === "28000") return fail("not_authenticated", "Your session has ended. Please log in again.");
            if (error?.code === "23514") return fail("invalid", "Please check the company details.", { name: "Company name must be 2 to 120 characters." });
            return fail("create_failed", "We couldn't create your workspace. Please try again.");
        }
        return ok({ id: (data as { id: string }).id });
    }

    async countMembers(companyId: string): Promise<number> {
        const { count, error } = await this.db.from("company_members").select("user_id", { count: "exact", head: true }).eq("company_id", companyId);
        return error || count === null ? 1 : count;
    }
}
