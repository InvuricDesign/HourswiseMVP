import type { CompanyRecord } from "@/server/domain/company";
import { LIMIT_KEYS, type LimitKey, limitLevel } from "@/server/domain/limits";
import type { AuthUser } from "@/server/domain/user";
import type { AiUsage, BillingRepository, EmailSender, PlanChange, StaffWorkspace } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { LimitsService } from "@/server/services/limits-service";

type Ctx = { user: AuthUser; company: CompanyRecord };

export type PlanLimitLine = { key: LimitKey; limit: number | null; used: number; remaining: number | null; level: "ok" | "near" | "reached" };
export type PlanUsageView = {
    planName: string;
    limits: PlanLimitLine[];
    ai: AiUsage | null;
    changes: PlanChange[];
    lastRequest: { at: string; limitKey: string | null } | null;
};

const LIMIT_NAMES: Record<LimitKey, string> = {
    active_projects: "Active projects",
    ai_credits_per_month: "AI credits",
    internal_members: "Team members",
    client_users: "Client users",
    storage_gb: "Storage (GB)",
    file_size_mb: "Largest file (MB)",
};
export const limitName = (k: string) => LIMIT_NAMES[k as LimitKey] ?? k;
const round = (n: number) => Math.round(n * 1000) / 1000;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Plans, usage and upgrades (Spec D M19). Limit checks stay in LimitsService (the one place that says yes or no);
 * this service shows the plan and usage, sends upgrade requests to the Hourswise team, and lets Hourswise staff
 * change a workspace's plan and overrides with a logged reason. Payments come later and only change which plan
 * a workspace points to.
 */
export class BillingService {
    constructor(
        private readonly repo: BillingRepository,
        private readonly limits: LimitsService,
        private readonly email: EmailSender,
        private readonly support: { address: string; fromName: string; siteUrl: string },
    ) {}

    /** M19.02: plan, each limit with used and remaining, the next reset, AI credits by feature and project, last 3 periods. */
    async view(ctx: Ctx): Promise<PlanUsageView | null> {
        const [summary, ai, changes, lastRequest] = await Promise.all([
            this.limits.summary(ctx.company.id),
            ctx.company.role === "admin" ? this.repo.aiUsage(ctx.company.id) : Promise.resolve(null),
            ctx.company.role === "admin" ? this.repo.planChanges(ctx.company.id) : Promise.resolve([]),
            this.repo.lastUpgradeRequest(ctx.company.id).catch(() => null),
        ]);
        if (!summary) return null;
        const byKey = new Map(summary.items.map((i) => [i.key, i]));
        return {
            planName: summary.planName,
            limits: LIMIT_KEYS.map((key) => {
                const i = byKey.get(key) ?? { limit: null, used: 0 };
                return {
                    key,
                    limit: i.limit,
                    used: round(i.used),
                    remaining: i.limit === null || key === "file_size_mb" ? null : round(Math.max(0, i.limit - i.used)),
                    level: limitLevel(key, i.used, i.limit),
                };
            }),
            ai,
            changes,
            lastRequest,
        };
    }

    /** M19.03: Request an upgrade goes to the Hourswise team with the workspace's usage; the person is told someone will be in touch. */
    async requestUpgrade(ctx: Ctx, limitKey: string | null, note: string | null): Promise<Result<{ message: string }>> {
        const key = limitKey && (LIMIT_KEYS as readonly string[]).includes(limitKey) ? limitKey : null;
        const text = note?.trim().slice(0, 2000) || null;
        const saved = await this.repo.requestUpgrade(ctx.company.id, key, text);
        if (!saved.ok) return saved;
        const summary = await this.limits.summary(ctx.company.id);
        const lines = (summary?.items ?? [])
            .filter((i) => LIMIT_NAMES[i.key as LimitKey])
            .map((i) => `${limitName(i.key)}: ${round(i.used)} of ${i.limit ?? "no limit"}`);
        const who = ctx.user.fullName ?? ctx.user.email;
        const subject = `Upgrade request: ${ctx.company.name}${key ? ` (${limitName(key)})` : ""}`;
        const body = [
            `${who} (${ctx.user.email}) asked to upgrade ${ctx.company.name} on the ${summary?.planName ?? "current"} plan.`,
            key ? `Limit: ${limitName(key)}.` : null,
            text ? `Note: ${text}` : null,
            "Usage now:",
            ...lines,
            `Workspace id: ${ctx.company.id}`,
        ].filter((l): l is string => !!l);
        // The request is saved either way; the email is how the Hourswise team hears about it.
        await this.email
            .send({
                to: this.support.address,
                fromName: this.support.fromName,
                replyTo: ctx.user.email,
                subject,
                text: body.join("\n"),
                html: body.map((l) => `<p style="margin:0 0 8px;font-size:14px;color:#101828">${esc(l)}</p>`).join(""),
            })
            .catch(() => null);
        return ok({ message: "Request sent. Someone from Hourswise will be in touch by email." });
    }

    /* ------------------------------ Hourswise team (M19.01.S2) ------------------------------ */

    isStaff() {
        return this.repo.isStaff();
    }

    async staffView(
        query: string | null,
    ): Promise<{ workspaces: StaffWorkspace[]; plans: { key: string; name: string; limits: Record<string, number | null> }[] } | null> {
        if (!(await this.repo.isStaff())) return null;
        const [workspaces, plans] = await Promise.all([this.repo.staffWorkspaces(query?.trim() || null), this.repo.plans()]);
        return workspaces ? { workspaces, plans } : null;
    }

    async staffHistory(companyId: string) {
        if (!(await this.repo.isStaff())) return [];
        return this.repo.planChanges(companyId);
    }

    /** Overrides: a number sets the limit, null means no limit, a key left out uses the plan's value. */
    async setPlan(companyId: string, planKey: string, overrides: Record<string, number | null>, reason: string): Promise<Result<null>> {
        if (!reason.trim()) return fail("reason_needed", "Say why you are changing the plan.");
        for (const [k, v] of Object.entries(overrides)) {
            if (!(LIMIT_KEYS as readonly string[]).includes(k)) return fail("invalid", `${k} isn't a limit.`);
            if (v !== null && (!Number.isFinite(v) || v < 0)) return fail("invalid", `${limitName(k)} must be 0 or more, or blank for no limit.`);
        }
        return this.repo.staffSetPlan(companyId, planKey, overrides, reason.trim());
    }
}
