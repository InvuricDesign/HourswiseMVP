/**
 * Shared services: limits, AI service, notifications, change history, jobs.
 * Runs with in-memory fakes of the ports (npm test). No network, no database.
 */
import { z } from "zod";
import { DAY_SHORT, TIME, formatDay, formatMoment } from "../../lib/dates";
import { plainText, strayNumbers } from "../domain/grounding";
import { creditsFor, effectiveLimits, isAllowed, limitMessage } from "../domain/limits";
import type {
    AIProvider,
    AIResult,
    AIRunRecord,
    ChangeEntry,
    EmailQueue,
    EmailSender,
    EmailToQueue,
    JobsRepository,
    NotificationInput,
    NotificationRecord,
    NotificationRepository,
    OutgoingEmail,
    QueuedEmail,
    SystemNotificationEmail,
    WorkspacePlan,
} from "../ports";
import { ok } from "../result";
import { AIService } from "./ai-service";
import { ChangeHistoryService } from "./change-history-service";
import { JobRunner } from "./job-runner";
import { LimitsService } from "./limits-service";
import { NotificationService } from "./notification-service";

const assert = (c: boolean, m: string) => {
    if (!c) {
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

async function main() {
    // 15 Dec 2026: dates read the same on the server and in the browser (no hydration mismatch, one locale).
    assert(
        formatDay("2026-12-08") === "8 Dec 2026" && formatDay("2026-12-08T23:30:00Z", DAY_SHORT) === "8 Dec" && formatDay(null) === null,
        "a calendar day is the same day everywhere",
    );
    assert(formatMoment("2026-12-15T12:13:00Z", TIME, "Asia/Kolkata") === "5:43 pm", "a moment shows in the viewer's zone on a 12 hour clock");

    // Live AI check, 8 Dec 2026: AI wording must not add numbers, and text shown as written carries no Markdown.
    assert(
        strayNumbers("Moved to 21 Dec, about 65% for Rohan.", "M2: 2026-12-21 Rohan 190% to 115%").join() === "65",
        "a number AI worked out itself is caught; date parts count as given",
    );
    assert(
        plainText("**Why:** spring launch\n## New dates\n- M2: 21 Dec") === "Why: spring launch\nNew dates\n- M2: 21 Dec",
        "Markdown emphasis and headings are removed, list lines stay",
    );

    /* ---------------- limits (domain) ---------------- */
    const weights = { sizes: { small: 1, medium: 2, large: 5 }, default: "medium", features: { home_start_box: "small", plan_draft: "large" } };
    assert(
        creditsFor("home_start_box", "success", weights) === 1 && creditsFor("plan_draft", "success", weights) === 5,
        "M19.01: credits by the feature's size",
    );
    assert(creditsFor("risk_scan", "success", weights) === 2, "M19.01: a feature without a size uses the default size");
    assert(creditsFor("plan_draft", "partial", weights) === 5, "M19.01: a partial run costs the full amount");
    assert(
        creditsFor("plan_draft", "failed", weights) === 0 && creditsFor("plan_draft", "success", weights, true) === 0,
        "M19.01: failed and complimentary runs cost nothing",
    );
    const eff = effectiveLimits({ active_projects: 2, ai_credits_per_month: null }, { active_projects: 5, ai_credits_per_month: 100 });
    assert(eff.active_projects === 5 && eff.ai_credits_per_month === 100, "overrides apply on top of the plan");
    assert(effectiveLimits({ active_projects: 2 }, { active_projects: null }).active_projects === null, "an override can lift a limit");
    assert(isAllowed(2, 1, 1) && !isAllowed(2, 2, 1), "counted limit: 2 of 2 blocks the third");
    assert(isAllowed(10, 9.5, 0) && !isAllowed(10, 10, 0), "budget limit: allowed while anything is left");
    assert(isAllowed(null, 999, 1), "null means no limit");
    assert(limitMessage("active_projects", 2, 2, "Free") === "You're using 2 of 2 active projects on the Free plan.", "limit message matches the spec wording");

    /* ---------------- limits service ---------------- */
    let plan: WorkspacePlan | null = {
        planKey: "free",
        planName: "Free",
        limits: { active_projects: 2, ai_credits_per_month: 10 },
        aiEnabled: true,
        workspaceName: "Acme",
    };
    let usage: Record<string, number> = { active_projects: 2, ai_credits_per_month: 3 };
    const limits = new LimitsService({ planFor: async () => plan, usage: async () => usage, creditSettings: async () => weights });
    const projects = await limits.check("c1", "active_projects");
    assert(!projects.allowed && projects.message?.includes("2 of 2") === true, "project limit reached shows message");
    assert((await limits.check("c1", "ai_credits_per_month", 0)).allowed, "credits left: allowed");
    plan = null;
    assert((await limits.check("c1", "active_projects")).allowed, "plan unreadable: never locks people out");
    plan = { planKey: "free", planName: "Free", limits: { active_projects: 2, ai_credits_per_month: 10 }, aiEnabled: true, workspaceName: "Acme" };

    /* ---------------- AI service ---------------- */
    const runs: AIRunRecord[] = [];
    let calls = 0;
    let respond: () => AIResult<string> = () => ({ ok: true, data: '{"a":1}', model: "m", usage: { inputTokens: 1000, outputTokens: 500 } });
    let configured = true;
    const provider: AIProvider = {
        get isConfigured() {
            return configured;
        },
        askText: async () => {
            calls++;
            await new Promise((r) => setTimeout(r, 20));
            return respond();
        },
        askJSON: async <T>() => {
            calls++;
            await new Promise((r) => setTimeout(r, 20));
            const r = respond();
            return (r.ok ? { ...r, data: JSON.parse(r.data) } : r) as AIResult<T>;
        },
    };
    const ai = new AIService(provider, { record: async (r) => void runs.push(r) }, limits);
    const ctx = { companyId: "c1", userId: "u1", feature: "plan_draft", inputRef: "p1" };
    const schema = z.object({ a: z.number() });

    const first = await ai.askJSON(ctx, { system: "", prompt: "", schema });
    assert(first.ok && runs.length === 1 && runs[0].credits === 5 && runs[0].outcome === "success", "run recorded with credits: " + JSON.stringify(runs[0]));

    const [x, y] = await Promise.all([ai.askJSON(ctx, { system: "", prompt: "", schema }), ai.askJSON(ctx, { system: "", prompt: "", schema })]);
    assert(calls === 2 && x.ok && !y.ok && !y.ok && y.reason === "busy", "same action clicked twice: one run");

    plan = { ...plan, aiEnabled: false };
    const off = await ai.askJSON(ctx, { system: "", prompt: "", schema });
    assert(!off.ok && off.reason === "disabled" && calls === 2, "AI switched off: no call made");
    plan = { ...plan, aiEnabled: true };

    usage = { ...usage, ai_credits_per_month: 10 };
    const spent = await ai.askJSON(ctx, { system: "", prompt: "", schema });
    assert(!spent.ok && spent.reason === "out_of_credits" && calls === 2, "out of credits: no call made");
    assert(
        !spent.ok && spent.message.includes("10 of 10 AI credits") && spent.message.includes("continue manually"),
        "M19.03 AC: the AI step shows the limit message and manual work goes on",
    );
    const onboarding = await ai.askJSON({ ...ctx, companyId: null, complimentary: true, inputRef: null }, { system: "", prompt: "", schema });
    assert(onboarding.ok && runs.at(-1)?.complimentary === true, "complimentary onboarding AI still runs and is marked complimentary");
    usage = { ...usage, ai_credits_per_month: 3 };

    respond = () => ({ ok: false, reason: "cut_off", message: "cut", model: "m", usage: { inputTokens: 2000, outputTokens: 8000 } });
    const cut = await ai.askText({ ...ctx, inputRef: "p2" }, { system: "", prompt: "" });
    assert(!cut.ok && runs.at(-1)?.outcome === "partial" && runs.at(-1)?.reason === "cut_off", "failed run is logged with its reason");
    assert(runs.at(-1)?.credits === 5 && runs.at(-1)?.outputTokens === 8000, "M19.01: a partial run costs the full amount and keeps its real token count");

    configured = false;
    assert((await ai.status("c1")).available === false, "not configured: unavailable");
    configured = true;

    const brokenRecorder = new AIService(
        provider,
        {
            record: async () => {
                throw new Error("db down");
            },
        },
        limits,
    );
    respond = () => ({ ok: true, data: "hi", model: "m", usage: { inputTokens: 1, outputTokens: 1 } });
    assert((await brokenRecorder.askText({ ...ctx, inputRef: "p3" }, { system: "", prompt: "" })).ok, "recording failure never breaks the result");

    /* ---------------- notifications ---------------- */
    const members = new Set(["u1", "u2"]);
    const created: NotificationRecord[] = [];
    const queue: (QueuedEmail & { groupKey: string | null })[] = [];
    const marks: { id: string; status: string }[] = [];
    let now = Date.parse("2027-01-04T09:00:00Z");
    const repo: NotificationRepository = {
        create: async (_c, items: NotificationInput[]) => {
            const out = items
                .filter((i) => members.has(i.userId))
                .map((i, n) => ({
                    id: `n${created.length + n}`,
                    userId: i.userId,
                    projectId: i.projectId ?? null,
                    type: i.type,
                    title: i.title,
                    body: i.body ?? null,
                    link: i.link ?? null,
                    inApp: i.inApp ?? true,
                    readAt: null,
                    createdAt: "",
                }));
            created.push(...out);
            return out;
        },
        recipientEmails: async (_c, ids) => ids.map((id) => ({ userId: id, email: `${id}@acme.test`, fullName: id })),
        inbox: async () => created,
        unreadCount: async () => created.filter((n) => !n.readAt).length,
        markRead: async () => undefined,
    };
    const systemNotifications: SystemNotificationEmail[] = [];
    const emailQueue: EmailQueue = {
        durable: true,
        // Mirrors the queue_email database function: merge into a pending email in the window, else wait out the window.
        queue: async (_c, e: EmailToQueue) => {
            const pending = queue.find((q) => q.groupKey && q.groupKey === e.groupKey && q.status === "pending" && Date.parse(q.sendAfter) > now);
            if (pending) {
                pending.html += e.html;
                pending.subject = e.groupSubject ?? pending.subject;
                return ok(pending);
            }
            const lastSent = queue
                .filter((q) => q.groupKey && q.groupKey === e.groupKey && q.status !== "pending")
                .map((q) => Date.parse(q.sendAfter))
                .sort()
                .at(-1);
            const sendAfter = lastSent && lastSent > now - 15 * 60_000 ? lastSent + 15 * 60_000 : now;
            const q = { ...e, groupKey: e.groupKey ?? null, id: `e${queue.length}`, sendAfter: new Date(sendAfter).toISOString(), status: "pending" };
            queue.push(q);
            return ok(q);
        },
        mark: async (id, status) => {
            marks.push({ id, status });
            const q = queue.find((e) => e.id === id);
            if (q) q.status = status;
        },
        due: async () => queue.filter((q) => q.status === "pending" && Date.parse(q.sendAfter) <= now),
    };
    const sent: OutgoingEmail[] = [];
    let failNext = false;
    const sender: EmailSender = {
        kind: "provider",
        send: async (e) => {
            if (failNext) {
                failNext = false;
                return { ok: false, error: { code: "rejected", message: "Mailbox does not exist" } };
            }
            sent.push(e);
            return ok({ providerId: "re_1" });
        },
    };
    const notifications = new NotificationService(repo, emailQueue, sender, "https://app.hourswise.test", () => now);
    const from = { companyId: "c1", workspaceName: "Acme Studio", replyTo: "pm@acme.test" };
    const event = {
        type: "task_assigned",
        recipients: ["u2", "u2", "outsider"],
        projectId: "p1",
        title: "You own Design review",
        link: "/projects/p1/plan",
        reason: "you were made the owner of this task",
        inApp: true,
        email: true,
    };

    const r1 = await notifications.notify(from, event);
    assert(r1.notified === 1 && r1.emailed === 1 && sent.length === 1, "outsider skipped, duplicate recipient collapsed, first email sent at once");
    assert(sent[0].fromName === "Acme Studio" && sent[0].replyTo === "pm@acme.test", "sender name is the workspace, replies go to the PM");
    assert(
        sent[0].html.includes("https://app.hourswise.test/projects/p1/plan") && sent[0].text.includes("You're receiving this because you were made the owner"),
        "email links to the exact item and says why",
    );

    now += 5 * 60_000;
    await notifications.notify(from, { ...event, title: "You own QA" });
    now += 60_000;
    await notifications.notify(from, { ...event, title: "You own Launch" });
    assert(
        sent.length === 1 && queue.length === 2 && queue[1].html.includes("QA") && queue[1].html.includes("Launch"),
        "burst within 15 minutes grouped into one waiting email",
    );

    // The scheduled job sends it once the window closes.
    let purged = 0;
    const jobs: JobsRepository = {
        notificationsNeedingEmail: async () => systemNotifications.splice(0),
        markNotificationEmailed: async () => undefined,
        purgeUnverifiedAccounts: async () => ++purged,
        purgeDeletedWorkspaces: async () => 0,
        purgeOldDrafts: async () => 0,
        purgeDeletedDocuments: async () => 0,
        purgeDeletedProjects: async () => 0,
        purgeOldAssistantMessages: async () => 0,
    };
    const runner = new JobRunner(jobs, emailQueue, sender, "https://app.hourswise.test", () => now);
    await runner.runAll();
    assert(sent.length === 1, "job waits while the window is open");
    now += 15 * 60_000;
    const report = await runner.runAll();
    const due = report.find((r) => r.job === "send_due_emails");
    assert(sent.length === 2 && due?.detail.startsWith("1 due: 1 sent") === true, "job sends the grouped email after the window: " + due?.detail);
    assert(purged === 2 && report.some((r) => r.job === "purge_unverified_accounts" && r.ran), "job removes accounts never verified");

    systemNotifications.push({
        id: "n9",
        companyId: "c1",
        companyName: "Acme Studio",
        userId: "u1",
        email: "admin@acme.test",
        title: "Priya asked to join your workspace",
        body: "priya@acme.test",
        link: "/people?tab=requests",
        type: "join_request",
    });
    now += 60 * 60_000;
    await runner.runAll();
    assert(
        sent.at(-1)?.subject === "Priya asked to join your workspace" && sent.at(-1)?.html.includes("/people?tab=requests") === true,
        "system notifications that ask for email are emailed by the job",
    );

    failNext = true;
    now += 60 * 60_000;
    await notifications.notify(from, { ...event, projectId: "p9" });
    assert(marks.at(-1)?.status === "bounced", "a rejected email is marked bounced, never assumed delivered");

    const fallback: EmailQueue = { durable: false, queue: emailQueue.queue, mark: async () => undefined, due: async () => [] };
    const skipped = await new JobRunner(null, fallback, sender, "https://app.hourswise.test").runAll();
    assert(
        skipped.every((r) => !r.ran && r.detail.includes("SUPABASE_SERVICE_ROLE_KEY")),
        "jobs skip with a clear reason when the key is missing",
    );

    /* ---------------- change history ---------------- */
    const logged: ChangeEntry[] = [];
    const history = new ChangeHistoryService({ record: async (e) => void logged.push(...e), forRecord: async () => [] });
    await history.recordPatch(
        { companyId: "c1", projectId: "p1", changedBy: "u1" },
        "plan_item",
        "i1",
        { title: "Design", endDate: "2027-01-08", ownerName: null },
        { title: "Design", endDate: "2027-01-15", ownerName: undefined },
    );
    assert(
        logged.length === 1 && logged[0].field === "endDate" && logged[0].oldValue === "2027-01-08" && logged[0].newValue === "2027-01-15",
        "only changed fields are logged, with from and to",
    );
    await history.recordPatch(
        { companyId: "c1", projectId: "p1", changedBy: "u1", viaAi: true },
        "project",
        "p1",
        { deliverables: ["a"] },
        { deliverables: ["a", "b"] },
    );
    assert(logged.at(-1)?.viaAi === true && logged.at(-1)?.field === "deliverables", "AI changes are marked as AI");
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
