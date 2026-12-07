import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { RateLimiter } from "@/server/ports";

/** Rate limits kept in the database, so they hold across server instances. Fails open: never locks people out by error. */
export class SupabaseRateLimiter implements RateLimiter {
    constructor(private readonly db: SupabaseClient) {}

    async hit(key: string, max: number, windowSeconds: number, consume = true) {
        const { data, error } = await this.db.rpc("rate_limit", { p_key: key, p_max: max, p_window_seconds: windowSeconds, p_consume: consume });
        if (error || !data) return { allowed: true, retryAfter: 0 };
        const r = data as { allowed: boolean; retry_after: number };
        return { allowed: r.allowed, retryAfter: Number(r.retry_after) || 0 };
    }

    async clear(key: string) {
        await this.db.rpc("clear_rate_limit", { p_key: key });
    }
}
