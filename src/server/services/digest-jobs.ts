import { createHmac, timingSafeEqual } from "node:crypto";
import { todayIn } from "@/lib/time-zones";
import { localClock } from "@/server/domain/check-in";
import { type DigestAudience, WorkspaceConfig } from "@/server/domain/company";
import { DIGEST_SEND_TIME, digestDue, reminderDue, reminderText, resolveGovernance } from "@/server/domain/governance";
import { WorkCalendar } from "@/server/domain/plan";
import type { DigestSystemRepository, DigestWorkspace, EmailQueue } from "@/server/ports";
import { renderDigest, renderEmailSection } from "@/server/services/email-template";
import { type FactsDeps, buildFor, loadDigestFacts } from "@/server/services/governance-service";
import type { JobReport } from "@/server/services/job-runner";
import { PlanService } from "@/server/services/plan-service";

/** The unsubscribe link in every digest (M13.02): signed, so only the person it was sent to can use it. */
export class DigestLinks {
    constructor(private readonly secret: string | null) {}

    get available() {
        return !!this.secret;
    }

    private sign(companyId: string, userId: string) {
        return createHmac("sha256", this.secret ?? "")
            .update(`digests:${companyId}:${userId}`)
            .digest("base64url");
    }

    path(companyId: string, userId: string) {
        return `/digests/unsubscribe/${companyId}.${userId}.${this.sign(companyId, userId)}`;
    }

    verify(token: string): { companyId: string; userId: string } | null {
        const [companyId, userId, sig] = token.split(".");
        if (!this.secret || !companyId || !userId || !sig || !/^[0-9a-f-]{36}$/i.test(companyId) || !/^[0-9a-f-]{36}$/i.test(userId)) return null;
        const want = Buffer.from(this.sign(companyId, userId));
        const got = Buffer.from(sig);
        return want.length === got.length && timingSafeEqual(want, got) ? { companyId, userId } : null;
    }
}

type Due = { userId: string; email: string; name: string; audience: DigestAudience; scope: string; period: string; projectIds: string[] };

/**
 * Digests (Spec D M13.02), run by JobRunner every few minutes with the privileged client. Each person gets each
 * audience's digest once per period, in their own time zone: the team at the start of their working day, the
 * weekly ones on the report day at 16:00. A digest with nothing new is recorded and not sent.
 */
export class DigestJobs {
    constructor(
        private readonly system: DigestSystemRepository | null,
        private readonly facts: FactsDeps | null,
        private readonly queue: EmailQueue,
        private readonly links: DigestLinks,
        private readonly siteUrl: string,
        private readonly now: () => number = Date.now,
    ) {}

    async run(): Promise<JobReport> {
        if (!this.system?.available || !this.facts || !this.queue.durable)
            return { job: "send_digests", ran: false, detail: "Skipped: SUPABASE_SERVICE_ROLE_KEY is not set." };
        let sent = 0;
        let skipped = 0;
        let reminded = 0;
        for (const w of await this.system.workspaces()) {
            const r = await this.runWorkspace(w).catch(() => ({ sent: 0, skipped: 0 }));
            sent += r.sent;
            skipped += r.skipped;
            reminded += await this.remind(w).catch(() => 0);
        }
        return { job: "send_digests", ran: true, detail: `${sent} sent, ${skipped} with nothing new, ${reminded} client reminders.` };
    }

    /**
     * Reminder emails to the client user who owns an action (Ankit, 8 Dec 2026): before it is due, on the day, and once
     * when overdue, at the start of the client's working day. Escalation (M13.03) takes over after that.
     */
    async remind(w: DigestWorkspace): Promise<number> {
        const actions = await this.system!.openClientActions(w.company.id);
        if (!actions.length) return 0;
        const config = WorkspaceConfig.fromStored(w.company.settings);
        const { workingDays, holidays } = PlanService.calendarFor(w.company.settings);
        const projects = new Map(w.projects.map((p) => [p.id, p]));
        const owners = new Map(w.clientUsers.map((c) => [c.userId, c]));
        const [sent, clientHolidays] = await Promise.all([
            this.system!.remindersSent(actions.map((a) => a.id)),
            this.facts!.repo.clientHolidays([...projects.keys()]),
        ]);
        const start = config.workTime.workingHours.start;
        let count = 0;
        for (const a of actions) {
            const p = projects.get(a.projectId);
            const owner = owners.get(a.ownerId);
            if (!p || !owner) continue;
            const rules = resolveGovernance(p.governance, config.governance, p.planChanges).reminders;
            const local = localClock(this.now(), p.clientTimezone ?? w.company.timezone);
            if (local.minutes < Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5))) continue;
            const cal = new WorkCalendar(workingDays, [...holidays, ...(clientHolidays.get(p.id) ?? [])]);
            const kind = reminderDue(a, local.day, cal, rules, sent.get(a.id) ?? new Set());
            if (!kind || !(await this.system!.claimReminder(w.company.id, a.id, kind))) continue;
            const text = reminderText(kind, a.title, a.dueDate, p.name);
            const site = this.siteUrl.replace(/\/$/, "");
            const body = renderEmailSection({
                workspaceName: w.company.name,
                title: text.subject,
                body: text.body,
                actionLabel: "Open in the portal",
                actionUrl: `${site}/portal/projects/${p.id}?tab=actions`,
                reason: `${w.company.name} asked you for this on ${p.name}`,
            });
            const q = await this.queue.queue(w.company.id, {
                toEmail: owner.email,
                toUserId: owner.userId,
                notificationId: null,
                fromName: w.company.name,
                replyTo: null,
                subject: text.subject,
                html: body.html,
                textBody: body.text,
                createdBy: null,
            });
            if (q.ok) count++;
        }
        return count;
    }

    /** Who is due a digest now, and for which projects (exported for tests through `dueDigests`). */
    async runWorkspace(w: DigestWorkspace): Promise<{ sent: number; skipped: number }> {
        const due = dueDigests(w, this.now());
        if (!due.length) return { sent: 0, skipped: 0 };
        const last = await this.system!.lastRuns(w.company.id);
        const fresh = due.filter((d) => last.get(`${d.userId}|${d.audience}|${d.scope}`)?.period !== d.period);
        if (!fresh.length) return { sent: 0, skipped: 0 };
        const needed = new Set(fresh.flatMap((d) => d.projectIds));
        const defaults = WorkspaceConfig.fromStored(w.company.settings).governance;
        const facts = await loadDigestFacts(
            this.facts!,
            { settings: w.company.settings, timezone: w.company.timezone },
            w.projects
                .filter((p) => needed.has(p.id))
                .map((p) => {
                    const g = resolveGovernance(p.governance, defaults, p.planChanges);
                    return { ...p, escalation: { days: g.escalationDays, onlyBlocking: g.escalateOnlyBlocking } };
                }),
            this.now(),
        );
        const byId = new Map(facts.map((f) => [f.id, f]));
        const today = todayIn(w.company.timezone, this.now());
        let sent = 0;
        let skipped = 0;
        for (const d of fresh) {
            const projects = d.projectIds.map((id) => byId.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
            if (!projects.length) continue;
            const digest = buildFor(d.audience, d.userId, projects, today, w.company.name, w.checkIns.get(d.userId)?.has(d.period) ?? false);
            const previous = last.get(`${d.userId}|${d.audience}|${d.scope}`);
            const nothingNew = digest.empty || (previous?.sent && previous.signature === digest.signature);
            if (nothingNew) {
                await this.system!.saveRun(w.company.id, {
                    userId: d.userId,
                    audience: d.audience,
                    scope: d.scope,
                    period: d.period,
                    signature: digest.signature,
                    sent: false,
                });
                skipped++;
                continue;
            }
            // Save the run first: if two job runs overlap, the unique period stops a second email.
            const claimed = await this.system!.saveRun(w.company.id, {
                userId: d.userId,
                audience: d.audience,
                scope: d.scope,
                period: d.period,
                signature: digest.signature,
                sent: true,
            });
            if (!claimed) continue;
            const site = this.siteUrl.replace(/\/$/, "");
            const body = renderDigest(digest, {
                siteUrl: site,
                unsubscribeUrl: this.links.available ? `${site}${this.links.path(w.company.id, d.userId)}` : null,
                reason: REASONS[d.audience](w.company.name),
            });
            const queued = await this.queue.queue(w.company.id, {
                toEmail: d.email,
                toUserId: d.userId,
                notificationId: null,
                fromName: w.company.name,
                replyTo: null,
                subject: digest.subject,
                html: body.html,
                textBody: body.text,
                createdBy: null,
            });
            if (queued.ok) sent++;
        }
        return { sent, skipped };
    }
}

const REASONS: Record<DigestAudience, (w: string) => string> = {
    teamMembers: (w) => `you work on projects in ${w} and its team digest is daily`,
    clientProjectMembers: (w) => `you are a client contact on a project with ${w}`,
    leadership: (w) => `you are Internal Leadership in ${w}`,
    clientExecutives: (w) => `you are a Client Executive working with ${w}`,
};

/** Which digests are due right now in a workspace (M13.01, M13.02): per person, audience, scope and local period. */
export function dueDigests(w: DigestWorkspace, now: number): Due[] {
    const config = WorkspaceConfig.fromStored(w.company.settings);
    const { workingDays, holidays } = PlanService.calendarFor(w.company.settings);
    const workspaceCal = new WorkCalendar(workingDays, holidays);
    const rules = new Map(w.projects.map((p) => [p.id, resolveGovernance(p.governance, config.governance, p.planChanges)]));
    const live = w.projects.filter((p) => !rules.get(p.id)!.paused);
    const out: Due[] = [];
    const sendAt = (a: DigestAudience) => (DIGEST_SEND_TIME[a] === "start" ? config.workTime.workingHours.start : DIGEST_SEND_TIME[a]);
    const members = new Map(w.members.map((m) => [m.userId, m]));

    // Team Members: their projects, each with its own team setting; one email for all that are due.
    const teamOf = new Map<string, string[]>();
    for (const pm of w.projectMembers) if (pm.role !== "client") (teamOf.get(pm.userId) ?? teamOf.set(pm.userId, []).get(pm.userId)!).push(pm.projectId);
    for (const [userId, projectIds] of teamOf) {
        const m = members.get(userId);
        if (!m || w.unsubscribed.has(userId)) continue;
        const zone = m.timezone ?? w.company.timezone;
        const cal = m.workingDays ? new WorkCalendar(m.workingDays, holidays) : workspaceCal;
        const ids: string[] = [];
        let period: string | null = null;
        for (const p of live.filter((x) => projectIds.includes(x.id))) {
            const due = digestDue({ setting: rules.get(p.id)!.digests.teamMembers, now, zone, sendAt: sendAt("teamMembers"), calendar: cal });
            if (due) {
                ids.push(p.id);
                period = due.period;
            }
        }
        if (period && !w.leaveDays.get(userId)?.has(period))
            out.push({ userId, email: m.email, name: m.name, audience: "teamMembers", scope: "all", period, projectIds: ids });
    }

    // Client Project Members: one digest per project, in the client's time zone.
    for (const c of w.clientUsers) {
        if (c.executive || w.unsubscribed.has(c.userId)) continue;
        for (const p of live) {
            if (!w.projectMembers.some((pm) => pm.projectId === p.id && pm.userId === c.userId)) continue;
            const due = digestDue({
                setting: rules.get(p.id)!.digests.clientProjectMembers,
                now,
                zone: p.clientTimezone ?? w.company.timezone,
                sendAt: sendAt("clientProjectMembers"),
                calendar: workspaceCal,
            });
            if (due)
                out.push({
                    userId: c.userId,
                    email: c.email,
                    name: c.name,
                    audience: "clientProjectMembers",
                    scope: p.id,
                    period: due.period,
                    projectIds: [p.id],
                });
        }
    }

    // Internal Leadership: one email with every project whose leadership digest is due.
    for (const m of w.members.filter((x) => x.role === "leadership")) {
        if (w.unsubscribed.has(m.userId)) continue;
        const zone = m.timezone ?? w.company.timezone;
        const ids: string[] = [];
        let period: string | null = null;
        for (const p of live) {
            const due = digestDue({ setting: rules.get(p.id)!.digests.leadership, now, zone, sendAt: sendAt("leadership"), calendar: workspaceCal });
            if (due) {
                ids.push(p.id);
                period = due.period;
            }
        }
        if (period) out.push({ userId: m.userId, email: m.email, name: m.name, audience: "leadership", scope: "all", period, projectIds: ids });
    }

    // Client Executives (if turned on): one line per project of their organisation.
    for (const c of w.clientUsers.filter((x) => x.executive)) {
        if (w.unsubscribed.has(c.userId)) continue;
        const ids: string[] = [];
        let period: string | null = null;
        for (const p of live.filter((x) => x.clientOrgId === c.clientOrgId)) {
            const due = digestDue({
                setting: rules.get(p.id)!.digests.clientExecutives,
                now,
                zone: p.clientTimezone ?? w.company.timezone,
                sendAt: sendAt("clientExecutives"),
                calendar: workspaceCal,
            });
            if (due) {
                ids.push(p.id);
                period = due.period;
            }
        }
        if (period) out.push({ userId: c.userId, email: c.email, name: c.name, audience: "clientExecutives", scope: c.clientOrgId, period, projectIds: ids });
    }
    return out;
}

/** The unsubscribe link (M13.02): digests only; notifications about work assigned to you still arrive. */
export class DigestSubscriptions {
    constructor(
        private readonly links: DigestLinks,
        private readonly repo: Pick<DigestSystemRepository, "unsubscribe" | "resubscribe"> | null,
    ) {}

    valid(token: string) {
        return !!this.links.verify(token);
    }

    async set(token: string, subscribed: boolean): Promise<{ ok: boolean; message: string }> {
        const who = this.links.verify(token);
        if (!who) return { ok: false, message: "This link isn't valid. Use the link in your latest digest." };
        if (!this.repo) return { ok: false, message: "We couldn't change this right now. Try again later." };
        const done = subscribed ? await this.repo.resubscribe(who.companyId, who.userId) : await this.repo.unsubscribe(who.companyId, who.userId);
        if (!done) return { ok: false, message: "We couldn't save that. Try again." };
        return {
            ok: true,
            message: subscribed
                ? "You'll get digests again."
                : "You won't get digests from this workspace any more. Notifications about work assigned to you still arrive.",
        };
    }
}
