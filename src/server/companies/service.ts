import "server-only";
import { cache } from "react";
import { getSupabase } from "@/server/backend/supabase";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

export type CompanyRole = "admin" | "member";

export type Company = {
    id: string;
    name: string;
    website: string | null;
    industry: string | null;
    sizeBand: string | null;
    timezone: string | null;
    role: CompanyRole;
};

/** Companies the current user belongs to. Cached per request. */
export const listMyCompanies = cache(async (): Promise<Company[]> => {
    const supabase = await getSupabase();
    const { data, error } = await supabase
        .from("company_members")
        .select("role, companies(id, name, website, industry, size_band, timezone)")
        .order("created_at", { ascending: true });

    if (error || !data) return [];

    return data.flatMap((row) => {
        const c = row.companies as unknown as {
            id: string;
            name: string;
            website: string | null;
            industry: string | null;
            size_band: string | null;
            timezone: string | null;
        } | null;
        if (!c) return [];
        return [{ id: c.id, name: c.name, website: c.website, industry: c.industry, sizeBand: c.size_band, timezone: c.timezone, role: row.role as CompanyRole }];
    });
});

export async function findPossibleDuplicates(name: string, emailDomain?: string | null): Promise<Result<{ name: string; reason: "same_name" | "same_email_domain" }[]>> {
    const supabase = await getSupabase();
    const { data, error } = await supabase.rpc("find_possible_duplicate_companies", { p_name: name, p_email_domain: emailDomain ?? null });
    if (error) return fail("duplicate_check_failed", GENERIC_ERROR);
    return ok((data ?? []).map((r: { company_name: string; match_reason: "same_name" | "same_email_domain" }) => ({ name: r.company_name, reason: r.match_reason })));
}

export type CreateCompanyInput = {
    name: string;
    website?: string | null;
    emailDomain?: string | null;
    industry?: string | null;
    sizeBand?: string | null;
    country?: string | null;
    timezone?: string | null;
    settings?: Record<string, unknown>;
};

export async function createCompany(input: CreateCompanyInput): Promise<Result<{ id: string }>> {
    const supabase = await getSupabase();
    const { data, error } = await supabase.rpc("create_company", {
        p_name: input.name,
        p_website: input.website ?? null,
        p_email_domain: input.emailDomain ?? null,
        p_industry: input.industry ?? null,
        p_size_band: input.sizeBand ?? null,
        p_country: input.country ?? null,
        p_timezone: input.timezone ?? null,
        p_settings: input.settings ?? {},
    });
    if (error || !data) {
        if (error?.code === "28000") return fail("not_authenticated", "Your session has ended. Please log in again.");
        if (error?.code === "23514") return fail("invalid", "Please check the company details.", { name: "Company name must be 2 to 120 characters." });
        return fail("create_failed", GENERIC_ERROR);
    }
    return ok({ id: (data as { id: string }).id });
}

/** Number of people in a workspace (used by the getting started checklist). */
export async function countMembers(companyId: string): Promise<number> {
    const supabase = await getSupabase();
    const { count, error } = await supabase.from("company_members").select("user_id", { count: "exact", head: true }).eq("company_id", companyId);
    return error || count === null ? 1 : count;
}
