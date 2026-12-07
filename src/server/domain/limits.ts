/**
 * Plan limits and AI credits (Product Definition 4, 8.9, 11). Pure rules, no I/O.
 * Limits are data: a plan is a list of limit keys and values; null means no limit.
 */

export const LIMIT_KEYS = ["active_projects", "ai_credits_per_month", "internal_seats", "file_size_mb"] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

/** Credits for one AI run. Output costs more than input, so it is weighted 4 to 1. */
export function creditsFor(inputTokens: number, outputTokens: number): number {
    const raw = (Math.max(0, inputTokens) + 4 * Math.max(0, outputTokens)) / 10_000;
    return Math.round(raw * 100) / 100;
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
    internal_seats: { one: "seat", many: "seats" },
    file_size_mb: { one: "MB per file", many: "MB per file" },
};

/** "You're using 2 of 2 active projects on the Free plan." */
export function limitMessage(key: LimitKey, used: number, limit: number, planName: string): string {
    const label = LIMIT_LABELS[key];
    if (key === "ai_credits_per_month") return "Your workspace has used this month's AI credits. You can continue manually.";
    return `You're using ${used} of ${limit} ${limit === 1 ? label.one : label.many} on the ${planName} plan.`;
}
