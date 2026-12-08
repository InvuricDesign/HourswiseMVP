import { type CreditSettings, type LimitKey, isAllowed, limitMessage, limitOptions } from "@/server/domain/limits";
import type { LimitsRepository } from "@/server/ports";

export type LimitCheck = {
    allowed: boolean;
    key: LimitKey;
    limit: number | null;
    used: number;
    planName: string;
    /** Plain message for the person when not allowed: what the limit is, what is used, and the options (M19.03). */
    message: string | null;
};

export type UsageSummary = {
    planName: string;
    aiEnabled: boolean;
    items: { key: string; limit: number | null; used: number }[];
};

/**
 * The one limits service (Product Definition 8.9, 11): answers "is this allowed for this
 * workspace right now?" before any limited action. No limit is checked anywhere else.
 */
export class LimitsService {
    constructor(private readonly repo: LimitsRepository) {}

    async check(companyId: string, key: LimitKey, adding = 1): Promise<LimitCheck> {
        const [plan, usage] = await Promise.all([this.repo.planFor(companyId), this.repo.usage(companyId)]);
        // If the plan can't be read, don't lock people out of their work: allow and let the next check catch it.
        if (!plan) return { allowed: true, key, limit: null, used: 0, planName: "", message: null };
        const limit = plan.limits[key] ?? null;
        const used = usage[key] ?? 0;
        const allowed = isAllowed(limit, used, adding);
        return {
            allowed,
            key,
            limit,
            used,
            planName: plan.planName,
            message: allowed || limit === null ? null : `${limitMessage(key, used, limit, plan.planName)} ${limitOptions(key)}`,
        };
    }

    async summary(companyId: string): Promise<UsageSummary | null> {
        const [plan, usage] = await Promise.all([this.repo.planFor(companyId), this.repo.usage(companyId)]);
        if (!plan) return null;
        const keys = new Set([...Object.keys(plan.limits), ...Object.keys(usage)]);
        return {
            planName: plan.planName,
            aiEnabled: plan.aiEnabled,
            items: [...keys].map((key) => ({ key, limit: plan.limits[key] ?? null, used: usage[key] ?? 0 })),
        };
    }

    plan(companyId: string) {
        return this.repo.planFor(companyId);
    }

    /** AI credit weights, cached for the request. */
    private settings: Promise<CreditSettings | null> | null = null;
    creditSettings(): Promise<CreditSettings | null> {
        this.settings ??= this.repo.creditSettings ? this.repo.creditSettings().catch(() => null) : Promise.resolve(null);
        return this.settings;
    }
}
