import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { CompanyRecord, CompanyRole, CreateCompanyRecord, DuplicateMatch, Membership } from "@/server/domain/company";
import type { CompanyRepository, SetupDraft } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

type CompanyRow = {
    id: string;
    name: string;
    logo_url: string | null;
    country: string | null;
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
            .select("role, companies(id, name, logo_url, country, website, industry, size_band, timezone, settings)")
            .eq("status", "active")
            .order("created_at", { ascending: true });
        if (error || !data) return [];
        return data.flatMap((row) => {
            const c = row.companies as unknown as CompanyRow | null;
            if (!c) return [];
            return [
                {
                    id: c.id,
                    name: c.name,
                    logoUrl: c.logo_url,
                    country: c.country,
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

    async memberships(): Promise<Membership[]> {
        const { data, error } = await this.db.rpc("my_memberships");
        if (error || !data) return [];
        type Row = {
            company_id: string;
            company_name: string;
            logo_url: string | null;
            kind: "internal" | "client";
            role: string;
            client_org_name: string | null;
            welcomed: boolean;
            unread: number;
        };
        return (data as Row[]).map((r) => ({
            companyId: r.company_id,
            companyName: r.company_name,
            logoUrl: r.logo_url,
            kind: r.kind,
            role: r.role,
            clientOrgName: r.client_org_name,
            welcomed: r.welcomed,
            unread: r.unread,
        }));
    }

    async lastWorkspaceId(): Promise<string | null> {
        const { data: auth } = await this.db.auth.getUser();
        if (!auth.user) return null;
        const { data } = await this.db.from("profiles").select("last_company_id").eq("id", auth.user.id).maybeSingle();
        return (data?.last_company_id as string | null) ?? null;
    }

    async rememberWorkspace(companyId: string): Promise<void> {
        const { data: auth } = await this.db.auth.getUser();
        if (!auth.user) return;
        await this.db.from("profiles").update({ last_company_id: companyId }).eq("id", auth.user.id);
    }

    async markWelcomed(companyId: string): Promise<void> {
        await this.db.rpc("mark_welcomed", { p_company: companyId });
    }

    async findPossibleDuplicates(name: string, websiteDomain: string | null, emailDomain: string | null): Promise<Result<DuplicateMatch[]>> {
        const { data, error } = await this.db.rpc("find_possible_duplicate_companies", {
            p_name: name,
            p_website_domain: websiteDomain,
            p_email_domain: emailDomain,
        });
        if (error) return fail("duplicate_check_failed", GENERIC_ERROR);
        type Row = { company_id: string; company_name: string; match_reason: DuplicateMatch["reason"] };
        return ok(((data ?? []) as Row[]).map((r) => ({ companyId: r.company_id, name: r.company_name, reason: r.match_reason })));
    }

    async create(input: CreateCompanyRecord): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db.rpc("create_company", {
            p_name: input.name,
            p_website: input.website,
            p_website_domain: input.websiteDomain,
            p_email_domain: input.emailDomain,
            p_industry: input.industry,
            p_size_band: input.sizeBand,
            p_country: input.country,
            p_timezone: input.timezone,
            p_settings: input.settings,
            p_logo_url: input.logoUrl,
        });
        if (error || !data) {
            if (error?.code === "28000") return fail("not_authenticated", "Your session has ended. Sign in again; your details are saved.");
            if (error?.code === "42501") return fail("not_verified", "Verify your email before creating a workspace.");
            if (error?.code === "23514") return fail("invalid", "Please check the company details.", { name: "Use 2 to 80 characters." });
            return fail("create_failed", "We couldn't create your workspace. Nothing was lost.");
        }
        return ok({ id: (data as { id: string }).id });
    }

    async loadSetupDraft(): Promise<SetupDraft | null> {
        const { data: auth } = await this.db.auth.getUser();
        if (!auth.user) return null;
        const { data } = await this.db.from("profiles").select("setup_draft").eq("id", auth.user.id).maybeSingle();
        return (data?.setup_draft as SetupDraft | null) ?? null;
    }

    async saveSetupDraft(draft: SetupDraft | null): Promise<void> {
        const { data: auth } = await this.db.auth.getUser();
        if (!auth.user) return;
        await this.db.from("profiles").update({ setup_draft: draft }).eq("id", auth.user.id);
    }

    async countMembers(companyId: string): Promise<number> {
        const { count, error } = await this.db.from("company_members").select("user_id", { count: "exact", head: true }).eq("company_id", companyId);
        return error || count === null ? 1 : count;
    }
}
