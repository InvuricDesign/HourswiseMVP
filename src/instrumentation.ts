/**
 * Local development scheduler: calls the jobs route every 2 minutes so grouped emails go out
 * without a cloud scheduler. When deployed, the host scheduler calls the same route.
 */
export async function register() {
    if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "development") return;
    const secret = process.env.JOBS_SECRET;
    if (!secret) return;
    const base = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
    const tick = () => fetch(`${base}/api/jobs/run`, { method: "POST", headers: { authorization: `Bearer ${secret}` } }).catch(() => undefined);
    setInterval(tick, 120_000).unref?.();
}
