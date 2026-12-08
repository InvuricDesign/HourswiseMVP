import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { CompanyRecord, CompanyRole, CreateCompanyRecord, DuplicateMatch, Holiday, HolidayRow, Membership } from "@/server/domain/company";
import type { CompanyPatch, CompanyRepository, SetupDraft, WorkspaceMember } from "@/server/ports";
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
    ai_enabled: boolean;
    company_holidays: { day: string }[] | null;
};

/** CompanyRepository backed by Supabase (RLS limits every query to the user's companies). */
export class SupabaseCompanyRepository implements CompanyRepository {
    constructor(private readonly db: SupabaseClient) {}

    async listForCurrentUser(): Promise<CompanyRecord[]> {
        // One joined query instead of one query per company.
        const { data, error } = await this.db
            .from("company_members")
            .select("role, companies(id, name, logo_url, country, website, industry, size_band, timezone, settings, ai_enabled, company_holidays(day))")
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
                    // Holidays ride along with the settings so every working day calculation sees them (M02.02).
                    settings: { ...((c.settings as object) ?? {}), holidays: (c.company_holidays ?? []).map((h) => h.day).sort() },
                    aiEnabled: c.ai_enabled,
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
            deleted_at: string | null;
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
            deletedAt: r.deleted_at,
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

    /* ------------------------- Workspace administration (M02) ------------------------- */

    async updateCompany(companyId: string, patch: CompanyPatch): Promise<Result<null>> {
        const row: Record<string, unknown> = {};
        if (patch.name !== undefined) row.name = patch.name.trim();
        if (patch.website !== undefined) row.website = patch.website;
        if (patch.websiteDomain !== undefined) row.website_domain = patch.websiteDomain;
        if (patch.country !== undefined) row.country = patch.country;
        if (patch.industry !== undefined) row.industry = patch.industry;
        if (patch.sizeBand !== undefined) row.size_band = patch.sizeBand;
        if (patch.timezone !== undefined) row.timezone = patch.timezone;
        if (patch.logoUrl !== undefined) row.logo_url = patch.logoUrl;
        if (patch.settings !== undefined) row.settings = patch.settings;
        if (patch.aiEnabled !== undefined) row.ai_enabled = patch.aiEnabled;
        const { data, error } = await this.db.from("companies").update(row).eq("id", companyId).select("id");
        if (error) return fail("save_failed", "We couldn't save. Nothing was lost. Try again.");
        if (!data?.length) return fail("not_admin", "Only Workspace Admins can change settings.");
        return ok(null);
    }

    async holidays(companyId: string): Promise<Holiday[]> {
        const { data, error } = await this.db.from("company_holidays").select("id, day, name").eq("company_id", companyId).order("day");
        if (error || !data) return [];
        return data as Holiday[];
    }

    async addHolidays(companyId: string, rows: HolidayRow[]): Promise<Result<number>> {
        if (rows.length === 0) return ok(0);
        const { data: auth } = await this.db.auth.getUser();
        const { data, error } = await this.db
            .from("company_holidays")
            .upsert(
                rows.map((r) => ({ company_id: companyId, day: r.day, name: r.name.trim(), created_by: auth.user?.id ?? null })),
                { onConflict: "company_id,day", ignoreDuplicates: true },
            )
            .select("id");
        if (error) return fail("save_failed", "We couldn't save the holidays. Try again.");
        return ok(data?.length ?? 0);
    }

    async updateHoliday(id: string, row: HolidayRow): Promise<Result<null>> {
        const { error } = await this.db.from("company_holidays").update({ day: row.day, name: row.name.trim() }).eq("id", id);
        if (error?.code === "23505") return fail("duplicate", "That date is already a holiday.", { day: "That date is already a holiday." });
        return error ? fail("save_failed", "We couldn't save the holiday. Try again.") : ok(null);
    }

    async deleteHoliday(id: string): Promise<Result<null>> {
        const { error } = await this.db.from("company_holidays").delete().eq("id", id);
        return error ? fail("delete_failed", "We couldn't remove the holiday. Try again.") : ok(null);
    }

    async members(companyId: string): Promise<WorkspaceMember[]> {
        const { data, error } = await this.db
            .from("company_members")
            .select("user_id, role, profiles(full_name, email)")
            .eq("company_id", companyId)
            .eq("status", "active");
        if (error || !data) return [];
        return data.map((r) => {
            const p = r.profiles as unknown as { full_name: string | null; email: string } | null;
            return { userId: r.user_id as string, role: r.role as WorkspaceMember["role"], name: p?.full_name ?? null, email: p?.email ?? "" };
        });
    }

    async aiFeatures(companyId: string) {
        const { data, error } = await this.db.rpc("workspace_ai_features", { target_company: companyId });
        if (error || !data) return [];
        return (data as { feature: string; credits: number | string; runs: number }[]).map((r) => ({
            feature: r.feature,
            credits: Number(r.credits) || 0,
            runs: r.runs,
        }));
    }

    async activeProjectPms(companyId: string) {
        const { data, error } = await this.db
            .from("projects")
            .select("id, name, status, project_members(user_id, role)")
            .eq("company_id", companyId)
            .neq("status", "closed");
        if (error || !data) return [];
        return data.map((p) => ({
            projectId: p.id as string,
            projectName: p.name as string,
            pmIds: ((p.project_members as { user_id: string; role: string }[] | null) ?? []).filter((m) => m.role === "pm").map((m) => m.user_id),
        }));
    }

    async deleteWorkspace(companyId: string, confirmName: string): Promise<Result<null>> {
        const { data, error } = await this.db.rpc("delete_workspace", { p_company: companyId, p_confirm_name: confirmName });
        if (error || !data) return fail("delete_failed", "We couldn't delete the workspace. Nothing changed. Try again.");
        const r = data as { ok: boolean; reason?: string };
        if (r.ok) return ok(null);
        if (r.reason === "name_mismatch")
            return fail("name_mismatch", "Type the workspace name exactly as shown.", { confirm: "Type the workspace name exactly as shown." });
        return fail("not_admin", "Only Workspace Admins can delete the workspace.");
    }

    async restoreWorkspace(companyId: string): Promise<Result<{ already: boolean }>> {
        const { data, error } = await this.db.rpc("restore_workspace", { p_company: companyId });
        if (error || !data) return fail("restore_failed", "We couldn't restore the workspace. Try again.");
        const r = data as { ok: boolean; reason?: string; already?: boolean };
        if (r.ok) return ok({ already: Boolean(r.already) });
        if (r.reason === "too_late") return fail("too_late", "This workspace was deleted more than 30 days ago and can't be restored.");
        return fail("not_admin", "Only a Workspace Admin of this workspace can restore it.");
    }
}
