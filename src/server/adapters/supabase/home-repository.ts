import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { HomeProject, Snooze } from "@/server/domain/home";
import type { HomeRepository, HomeStatePatch } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

type Row = {
    id: string;
    name: string;
    kind: "client" | "internal";
    status: string;
    client_name: string | null;
    client_org_id: string | null;
    start_date: string | null;
    end_date: string | null;
    updated_at: string;
    scope_summary: string | null;
    deliverable_count: number;
    my_role: "pm" | "member" | "client" | null;
    pm_names: string[] | null;
    member_count: number;
    contact_count: number;
    document_count: number;
    has_baseline: boolean;
    next_milestone: string | null;
    next_milestone_date: string | null;
    health_settings: unknown;
    client_people: number | null;
    setup_marks: unknown;
    check_ins_on?: boolean;
};

/** Home (Spec A, M04): one read of the visible projects, the checklist facts, and per person state. */
export class SupabaseHomeRepository implements HomeRepository {
    constructor(private readonly db: SupabaseClient) {}

    async projects(companyId: string): Promise<HomeProject[]> {
        const { data, error } = await this.db.rpc("home_projects", { p_company: companyId });
        if (error || !data) return [];
        return (data as Row[]).map((r) => ({
            id: r.id,
            name: r.name,
            kind: r.kind,
            status: r.status,
            clientName: r.client_name,
            clientOrgId: r.client_org_id,
            startDate: r.start_date,
            endDate: r.end_date,
            updatedAt: r.updated_at,
            myRole: r.my_role,
            pmNames: r.pm_names ?? [],
            memberCount: r.member_count,
            contactCount: r.contact_count,
            documentCount: r.document_count,
            hasScope: Boolean(r.scope_summary) || r.deliverable_count > 0,
            hasBaseline: r.has_baseline,
            nextMilestone: r.next_milestone && r.next_milestone_date ? { title: r.next_milestone, date: r.next_milestone_date } : null,
            healthSettings: r.health_settings ?? {},
            clientPeople: Number(r.client_people) || 0,
            setupMarks: (r.setup_marks ?? {}) as HomeProject["setupMarks"],
            checkInsOn: r.check_ins_on === true,
        }));
    }

    async checklist(companyId: string) {
        const { data, error } = await this.db.rpc("home_checklist", { p_company: companyId });
        if (error || !data) return null;
        const d = data as {
            has_project: boolean;
            plan_approved: boolean;
            team_invited: boolean;
            client_invited: boolean;
            state: { hidden: boolean; done_seen_at: string | null; settings_reviewed_at: string | null } | null;
        };
        return {
            hasProject: d.has_project,
            planApproved: d.plan_approved,
            teamInvited: d.team_invited,
            clientInvited: d.client_invited,
            settingsReviewed: Boolean(d.state?.settings_reviewed_at),
            hidden: Boolean(d.state?.hidden),
            doneSeen: Boolean(d.state?.done_seen_at),
        };
    }

    async snoozes(companyId: string): Promise<Snooze[]> {
        const { data } = await this.db.from("attention_snoozes").select("item_key, snoozed_until, dismissed_at, level").eq("company_id", companyId);
        return ((data ?? []) as { item_key: string; snoozed_until: string | null; dismissed_at: string | null; level: number }[]).map((r) => ({
            key: r.item_key,
            snoozedUntil: r.snoozed_until,
            dismissedAt: r.dismissed_at,
            level: r.level,
        }));
    }

    async snooze(companyId: string, key: string, until: Date | null, dismissed: boolean, level: number): Promise<Result<null>> {
        const { data: auth } = await this.db.auth.getUser();
        if (!auth.user) return fail("signed_out", "Sign in again to continue.");
        const { error } = await this.db.from("attention_snoozes").upsert(
            {
                user_id: auth.user.id,
                company_id: companyId,
                item_key: key,
                snoozed_until: until?.toISOString() ?? null,
                dismissed_at: dismissed ? new Date().toISOString() : null,
                level,
            },
            { onConflict: "user_id,company_id,item_key" },
        );
        return error ? fail("db_error", GENERIC_ERROR) : ok(null);
    }

    async setState(companyId: string, patch: HomeStatePatch): Promise<Result<null>> {
        const { data: auth } = await this.db.auth.getUser();
        if (!auth.user) return fail("signed_out", "Sign in again to continue.");
        const now = new Date().toISOString();
        const row: Record<string, unknown> = { user_id: auth.user.id, company_id: companyId, updated_at: now };
        if (patch.checklistHidden !== undefined) row.checklist_hidden = patch.checklistHidden;
        if (patch.checklistDoneSeen) row.checklist_done_seen_at = now;
        if (patch.settingsReviewed) row.settings_reviewed_at = now;
        const { error } = await this.db.from("home_state").upsert(row, { onConflict: "user_id,company_id" });
        return error ? fail("db_error", GENERIC_ERROR) : ok(null);
    }

    async myTimezone() {
        const { data: auth } = await this.db.auth.getUser();
        if (!auth.user) return null;
        const { data } = await this.db.from("profiles").select("timezone").eq("id", auth.user.id).maybeSingle();
        return (data as { timezone: string | null } | null)?.timezone ?? null;
    }
}
