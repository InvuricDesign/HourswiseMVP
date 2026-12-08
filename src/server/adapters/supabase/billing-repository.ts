import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { AiUsage, BillingRepository, PlanChange, StaffWorkspace } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

const GENERIC = "Something went wrong. Try again.";
const REASONS: Record<string, string> = {
    not_allowed: "Only an Admin or a PM can do that.",
    already_sent: "A request for this was sent in the last day. The Hourswise team will be in touch.",
    reason_needed: "Say why you are changing the plan.",
    invalid: "Check the plan and the limits: each limit is a number, or blank for no limit.",
    not_found: "We couldn't find that workspace.",
};
const nums = (o: unknown): Record<string, number> =>
    Object.fromEntries(Object.entries((o as Record<string, unknown>) ?? {}).map(([k, v]) => [k, Number(v) || 0]));
const limits = (o: unknown): Record<string, number | null> =>
    Object.fromEntries(Object.entries((o as Record<string, unknown>) ?? {}).map(([k, v]) => [k, typeof v === "number" ? v : null]));

/** Plans, usage history, upgrade requests and staff plan changes (Spec D M19), through database functions. */
export class SupabaseBillingRepository implements BillingRepository {
    constructor(private readonly db: SupabaseClient) {}

    async aiUsage(companyId: string): Promise<AiUsage | null> {
        const { data, error } = await this.db.rpc("workspace_ai_usage", { target_company: companyId });
        if (error || !data) return null;
        const d = data as Record<string, unknown>;
        return {
            periodStart: d.periodStart as string,
            nextReset: d.nextReset as string,
            periods: ((d.periods as Record<string, unknown>[]) ?? []).map((p) => ({
                start: p.start as string,
                end: p.end as string,
                credits: Number(p.credits) || 0,
            })),
            byFeature: ((d.byFeature as Record<string, unknown>[]) ?? []).map((f) => ({
                feature: f.feature as string,
                credits: Number(f.credits) || 0,
                runs: Number(f.runs) || 0,
            })),
            byProject: ((d.byProject as Record<string, unknown>[]) ?? []).map((p) => ({
                projectId: (p.projectId as string) ?? null,
                name: (p.name as string) ?? null,
                credits: Number(p.credits) || 0,
            })),
        };
    }

    async planChanges(companyId: string): Promise<PlanChange[]> {
        const { data } = await this.db
            .from("plan_changes_log")
            .select("id, old_plan, new_plan, old_overrides, new_overrides, reason, created_at, changed_by")
            .eq("company_id", companyId)
            .order("created_at", { ascending: false })
            .limit(20);
        const rows = (data as Record<string, unknown>[] | null) ?? [];
        const ids = [...new Set(rows.map((r) => r.changed_by as string).filter(Boolean))];
        const { data: people } = ids.length ? await this.db.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
        const names = new Map(((people as { id: string; full_name: string | null; email: string }[] | null) ?? []).map((p) => [p.id, p]));
        return rows.map((r) => {
            const by = names.get(r.changed_by as string) ?? null;
            return {
                id: r.id as string,
                oldPlan: (r.old_plan as string) ?? null,
                newPlan: r.new_plan as string,
                oldOverrides: limits(r.old_overrides),
                newOverrides: limits(r.new_overrides),
                reason: r.reason as string,
                by: by ? (by.full_name ?? by.email) : null,
                at: r.created_at as string,
            };
        });
    }

    async lastUpgradeRequest(companyId: string) {
        const { data } = await this.db
            .from("upgrade_requests")
            .select("created_at, limit_key")
            .eq("company_id", companyId)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
        const r = data as { created_at: string; limit_key: string | null } | null;
        return r ? { at: r.created_at, limitKey: r.limit_key } : null;
    }

    async requestUpgrade(companyId: string, limitKey: string | null, note: string | null): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db.rpc("request_upgrade", { p_company: companyId, p_limit: limitKey, p_note: note });
        const a = data as { ok: boolean; reason?: string; id?: string } | null;
        if (error || !a) return fail("failed", GENERIC);
        return a.ok ? ok({ id: a.id! }) : fail(a.reason ?? "failed", REASONS[a.reason ?? ""] ?? GENERIC);
    }

    async isStaff(): Promise<boolean> {
        const { data } = await this.db.rpc("is_hourswise_staff");
        return data === true;
    }

    async plans() {
        const { data } = await this.db.from("plans").select("key, name, limits").order("created_at");
        return ((data as { key: string; name: string; limits: unknown }[] | null) ?? []).map((p) => ({ key: p.key, name: p.name, limits: limits(p.limits) }));
    }

    async staffWorkspaces(query: string | null): Promise<StaffWorkspace[] | null> {
        const { data, error } = await this.db.rpc("staff_workspaces", { p_query: query });
        if (error || !Array.isArray(data)) return null;
        return (data as Record<string, unknown>[]).map((w) => ({
            id: w.id as string,
            name: w.name as string,
            planKey: w.planKey as string,
            overrides: limits(w.overrides),
            createdAt: w.createdAt as string,
            deleted: !!w.deleted,
            usage: nums(w.usage),
        }));
    }

    async staffSetPlan(companyId: string, planKey: string, overrides: Record<string, number | null>, reason: string): Promise<Result<null>> {
        const { data, error } = await this.db.rpc("staff_set_plan", { p_company: companyId, p_plan: planKey, p_overrides: overrides, p_reason: reason });
        const a = data as { ok: boolean; reason?: string } | null;
        if (error || !a) return fail("failed", GENERIC);
        return a.ok ? ok(null) : fail(a.reason ?? "failed", REASONS[a.reason ?? ""] ?? GENERIC);
    }
}
