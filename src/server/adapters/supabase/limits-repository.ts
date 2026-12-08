import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { type CreditSettings, effectiveLimits } from "@/server/domain/limits";
import type { LimitsRepository, WorkspacePlan } from "@/server/ports";

type Row = {
    name: string;
    plan_key: string;
    limit_overrides: Record<string, unknown> | null;
    ai_enabled: boolean;
    plans: { name: string; limits: Record<string, unknown> } | null;
};

export class SupabaseLimitsRepository implements LimitsRepository {
    constructor(private readonly db: SupabaseClient) {}

    async planFor(companyId: string): Promise<WorkspacePlan | null> {
        // One joined read: the workspace, its plan and its overrides.
        const { data, error } = await this.db
            .from("companies")
            .select("name, plan_key, limit_overrides, ai_enabled, plans(name, limits)")
            .eq("id", companyId)
            .maybeSingle();
        if (error || !data) return null;
        const row = data as unknown as Row;
        return {
            planKey: row.plan_key,
            planName: row.plans?.name ?? row.plan_key,
            limits: effectiveLimits(row.plans?.limits ?? {}, row.limit_overrides ?? {}),
            aiEnabled: row.ai_enabled,
            workspaceName: row.name,
        };
    }

    async usage(companyId: string): Promise<Record<string, number>> {
        const { data, error } = await this.db.rpc("workspace_usage", { target_company: companyId });
        if (error || !data) return {};
        return Object.fromEntries(Object.entries(data as Record<string, unknown>).map(([k, v]) => [k, Number(v) || 0]));
    }

    async creditSettings(): Promise<CreditSettings | null> {
        const { data } = await this.db.from("app_settings").select("value").eq("key", "ai_credits").maybeSingle();
        const v = (data as { value: CreditSettings } | null)?.value;
        return v && v.sizes && v.features ? v : null;
    }
}
