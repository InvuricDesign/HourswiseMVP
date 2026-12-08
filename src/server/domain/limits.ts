/**
 * Plan limits and AI credits (Product Definition 4, 8.9, 11). Pure rules, no I/O.
 * Limits are data: a plan is a list of limit keys and values; null means no limit.
 */

export const LIMIT_KEYS = ["active_projects", "ai_credits_per_month", "internal_members", "client_users", "storage_gb", "file_size_mb"] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

/** The share of a limit at which Admins are warned (M19.03). */
export const NEAR_LIMIT = 0.8;

/**
 * AI credit weights (M19.01, decision 1): each feature has a size and each size a number of credits. Both are
 * settings (app_settings "ai_credits"); the database prices every run from them. Success and partial runs cost
 * the full amount, failed and complimentary runs nothing.
 */
export type CreditSettings = { sizes: Record<string, number>; default: string; features: Record<string, string> };
export function creditsFor(feature: string, outcome: "success" | "partial" | "failed", settings: CreditSettings | null, complimentary = false): number {
    if (complimentary || outcome === "failed" || !settings) return 0;
    return settings.sizes[settings.features[feature] ?? settings.default] ?? 1;
}

/** Near (80%) or at a limit; file size is a ceiling per file, not a total, so it never warns. */
export function limitLevel(key: string, used: number, limit: number | null): "ok" | "near" | "reached" {
    if (limit === null || key === "file_size_mb") return "ok";
    if (limit <= 0 || used >= limit) return "reached";
    return used >= limit * NEAR_LIMIT ? "near" : "ok";
}

/** The plan's limits with the workspace's overrides applied on top (an override may lift a limit with null). */
export function effectiveLimits(planLimits: Record<string, unknown>, overrides: Record<string, unknown>): Record<string, number | null> {
    const out: Record<string, number | null> = {};
    for (const [key, value] of Object.entries({ ...planLimits, ...overrides })) {
        out[key] = typeof value === "number" && Number.isFinite(value) ? value : null;
    }
    return out;
}

/**
 * Is one more of this allowed? For counted things (projects) pass how many are being added;
 * for a budget (credits) pass 0, meaning "allowed while anything is left".
 */
export function isAllowed(limit: number | null | undefined, used: number, adding: number): boolean {
    if (limit === null || limit === undefined) return true;
    return adding > 0 ? used + adding <= limit : used < limit;
}

export const LIMIT_LABELS: Record<LimitKey, { one: string; many: string }> = {
    active_projects: { one: "active project", many: "active projects" },
    ai_credits_per_month: { one: "AI credit this month", many: "AI credits this month" },
    internal_members: { one: "team member", many: "team members" },
    client_users: { one: "client user", many: "client users" },
    storage_gb: { one: "GB of storage", many: "GB of storage" },
    file_size_mb: { one: "MB per file", many: "MB per file" },
};

/** "You're using 2 of 2 active projects on the Free plan." */
export function limitMessage(key: LimitKey, used: number, limit: number, planName: string): string {
    const label = LIMIT_LABELS[key];
    if (key === "ai_credits_per_month")
        return `Your workspace has used ${Number(used.toFixed(2))} of ${limit} AI credits for this period on the ${planName} plan. You can continue manually.`;
    return `You're using ${Number(used.toFixed(3))} of ${limit} ${limit === 1 ? label.one : label.many} on the ${planName} plan.`;
}

/** What someone can do at a limit (M19.03): before payments, Request an upgrade; for projects, also archive or close one. */
export function limitOptions(key: LimitKey): string {
    if (key === "active_projects") return "Archive or close a project to make room, or request an upgrade.";
    if (key === "ai_credits_per_month") return "Credits reset at the start of the next period. An Admin or PM can request an upgrade.";
    return "An Admin or PM can request an upgrade.";
}
