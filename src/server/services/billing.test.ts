/**
 * Spec D M19: plans, usage and upgrades. The database side (what counts as an active project, the credit period,
 * pricing runs from the settings, staff only plan changes with a log, upgrade requests) is checked in
 * supabase/checks/20261223090000_plans_usage.sql.
 */
import { limitLevel, limitMessage, limitOptions } from "../domain/limits";
import type { BillingRepository, EmailSender, OutgoingEmail, WorkspacePlan } from "../ports";
import { fail, ok } from "../result";
import { BillingService } from "./billing-service";
import { LimitedStorage } from "./limited-storage";
import { LimitsService } from "./limits-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

assert(limitLevel("active_projects", 1, 2) === "ok" && limitLevel("active_projects", 2, 2) === "reached", "M19.03: at 100% the limit is reached");
assert(limitLevel("ai_credits_per_month", 80, 100) === "near" && limitLevel("ai_credits_per_month", 79, 100) === "ok", "M19.03: the warning starts at 80%");
assert(limitLevel("file_size_mb", 99, 50) === "ok" && limitLevel("storage_gb", 5, null) === "ok", "file size and no limit never warn");
assert(limitOptions("active_projects").includes("Archive or close a project"), "M19.03: for projects the options include archive or close");
assert(
    limitMessage("ai_credits_per_month", 100, 100, "Free").includes("100 of 100 AI credits") &&
        limitOptions("ai_credits_per_month").includes("request an upgrade"),
    "M19.03: the AI message says what is used and what to do",
);

void (async () => {
    let plan: WorkspacePlan | null = {
        planKey: "free",
        planName: "Free",
        limits: { active_projects: 2, ai_credits_per_month: 100, internal_members: null, client_users: null, storage_gb: 1, file_size_mb: 50 },
        aiEnabled: true,
        workspaceName: "Acme",
    };
    let usage: Record<string, number> = { active_projects: 2, ai_credits_per_month: 85, internal_members: 4, client_users: 1, storage_gb: 0.4 };
    const limits = new LimitsService({ planFor: async () => plan, usage: async () => usage });

    const blocked = await limits.check("c1", "active_projects");
    assert(
        !blocked.allowed && blocked.message!.includes("2 of 2 active projects") && blocked.message!.includes("request an upgrade"),
        "M19.01 AC: a third project is blocked with the limit, the use and the options",
    );

    const sent: OutgoingEmail[] = [];
    const email: EmailSender = { kind: "log", send: async (e) => (sent.push(e), ok({ providerId: null })) };
    const requests: { key: string | null; note: string | null }[] = [];
    let staff = false;
    const changes: { plan: string; overrides: Record<string, number | null>; reason: string }[] = [];
    const repo: BillingRepository = {
        aiUsage: async () => ({ periodStart: "2026-12-04", nextReset: "2027-01-04", periods: [], byFeature: [], byProject: [] }),
        planChanges: async () => [],
        lastUpgradeRequest: async () => null,
        requestUpgrade: async (_c, key, note) => {
            if (requests.some((r) => r.key === key)) return fail("already_sent", "A request for this was sent in the last day.");
            requests.push({ key, note });
            return ok({ id: "r1" });
        },
        isStaff: async () => staff,
        plans: async () => [{ key: "free", name: "Free", limits: {} }],
        staffWorkspaces: async () => (staff ? [] : null),
        staffSetPlan: async (_c, p, overrides, reason) => (changes.push({ plan: p, overrides, reason }), ok(null)),
    };
    const billing = new BillingService(repo, limits, email, { address: "support@hourswise.com", fromName: "Hourswise", siteUrl: "http://x" });
    const admin = { user: { id: "u1", email: "ankit@x.co", fullName: "Ankit" }, company: { id: "c1", name: "Acme", role: "admin" } } as never;

    const view = await billing.view(admin);
    const line = (k: string) => view!.limits.find((l) => l.key === k)!;
    assert(view!.planName === "Free" && view!.ai?.nextReset === "2027-01-04", "M19.02: plan name and next reset date");
    assert(line("active_projects").remaining === 0 && line("active_projects").level === "reached", "M19.02: each limit with used and remaining");
    assert(line("ai_credits_per_month").level === "near" && line("storage_gb").remaining === 0.6, "M19.02: near limits are flagged, remaining worked out");
    assert(line("internal_members").remaining === null && line("client_users").limit === null, "M19.01: unlimited keys show no remaining");

    const asked = await billing.requestUpgrade(admin, "active_projects", "Three new clients next month");
    assert(asked.ok && asked.data.message.includes("will be in touch"), "M19.03: the Admin is told someone will be in touch");
    assert(
        sent.length === 1 && sent[0].to === "support@hourswise.com" && sent[0].replyTo === "ankit@x.co",
        "M19.03: the request goes to the Hourswise team, replies go to the requester",
    );
    assert(sent[0].text.includes("Active projects: 2 of 2") && sent[0].text.includes("Three new clients"), "M19.03: with the workspace's usage and the note");
    assert(!(await billing.requestUpgrade(admin, "active_projects", null)).ok && sent.length === 1, "a second request the same day is not sent again");

    assert((await billing.staffView(null)) === null, "M19.01.S2: the Hourswise admin is for staff only");
    staff = true;
    assert((await billing.staffView(null)) !== null, "M19.01.S2: staff see workspaces");
    assert(!(await billing.setPlan("c1", "free", { ai_credits_per_month: 500 }, " ")).ok, "M19.01.S2: a plan change needs a reason");
    assert(!(await billing.setPlan("c1", "free", { seats: 5 } as never, "x")).ok, "M19.01.S2: only known limit keys");
    assert(!(await billing.setPlan("c1", "free", { active_projects: -1 }, "x")).ok, "M19.01.S2: limits are 0 or more");
    const set = await billing.setPlan("c1", "free", { ai_credits_per_month: 500, client_users: null }, "Early tester");
    assert(
        set.ok && changes[0].overrides.ai_credits_per_month === 500 && changes[0].reason === "Early tester",
        "M19.01.S2: staff give 500 AI credits with a reason",
    );

    // Storage: every upload asks the limits service.
    let uploaded = 0;
    const inner = {
        upload: async () => (uploaded++, ok({ path: "p", fileName: "f", mimeType: "x", sizeBytes: 1 })),
        download: async () => fail("x", "x"),
        list: async () => [],
        remove: async () => ok(null),
        signedUrl: async () => ok("u"),
    } as never;
    const storage = new LimitedStorage(inner, limits);
    const small = new File([new Uint8Array(10)], "a.pdf");
    assert((await storage.upload("c1", "x", small)).ok && uploaded === 1, "M19.01: uploads within storage go through");
    usage = { ...usage, storage_gb: 1 };
    const full = await storage.upload("c1", "x", small);
    assert(!full.ok && uploaded === 1 && full.error.message.includes("GB of storage"), "M19.03: at the storage limit new uploads are blocked with a message");
    plan = null;
    assert((await storage.upload("c1", "x", small)).ok, "plan unreadable: uploads never locked");

    console.log(failed ? `${failed} billing check(s) failed` : "all billing checks passed");
})();
