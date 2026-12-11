import { createHash, createHmac, randomUUID } from "node:crypto";
import { todayIn } from "@/lib/time-zones";
import {
    type CheckInAnswer,
    type CheckInStatus,
    type DaySummaryLine,
    type FeedEntry,
    type FeedType,
    MAX_REMINDERS,
    type StaleFlag,
    arrangeFeed,
    checkAnswer,
    checkInAnswerSchema,
    checkInSettingsFor,
    daySummarySchema,
    dueCheckIns,
    localClock,
    missedNow,
    missedTwiceInARow,
    openForAnswers,
    projectCheckInSchema,
    readStaleSettings,
    reminderDue,
    staleFlags,
    summaryFacts,
    summaryLines,
    zonedInstant,
} from "@/server/domain/check-in";
import { type CompanyRecord, WEEKDAYS, WorkspaceConfig } from "@/server/domain/company";
import { addDays, toDay } from "@/server/domain/plan";
import type { AuthUser } from "@/server/domain/user";
import type { CheckInPart, CheckInRepository, CheckInRow, CheckInSystemRepository, CheckInTask, DaySummaryRecord, ItemActivity } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
import type { JobReport } from "@/server/services/job-runner";
import type { NotificationEvent, NotificationSender } from "@/server/services/notification-service";
import { PlanService } from "@/server/services/plan-service";

type Ctx = { user: AuthUser; company: CompanyRecord };
type Notifier = { notify(from: NotificationSender, event: NotificationEvent): Promise<unknown> };
type History = Pick<ChangeHistoryService, "recordPatch">;

const nameOf = (u: AuthUser) => u.fullName ?? u.email;
const sender = ({ user, company }: Ctx): NotificationSender => ({ companyId: company.id, workspaceName: company.name, replyTo: user.email, actorId: user.id });
const systemSender = (company: { id: string; name: string }): NotificationSender => ({
    companyId: company.id,
    workspaceName: company.name,
    replyTo: null,
    actorId: null,
});

export const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
const dateLabel = (day: string) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/**
 * The check-in email link (M08.03): derived from the check-in id with a server secret, so a reminder
 * can carry the same link without it ever being stored. Only its hash is kept in the database.
 */
export class CheckInLinks {
    constructor(private readonly secret: string | null) {}

    get available() {
        return !!this.secret;
    }

    token(checkInId: string) {
        return createHmac("sha256", this.secret ?? "")
            .update(`check-in:${checkInId}`)
            .digest("base64url");
    }

    path(checkInId: string) {
        return `/check-in/${this.token(checkInId)}`;
    }

    static hash(token: string) {
        return createHash("sha256").update(token).digest("hex");
    }
}

/* ======================================= Views ======================================= */

type CheckInTaskView = {
    id: string;
    title: string;
    type: string;
    status: string;
    percent: number | null;
    endDate: string | null;
    overdue: boolean;
    reassignedTo: string | null;
};

export type CheckInView = {
    id: string;
    day: string;
    dayLabel: string;
    status: CheckInStatus;
    late: boolean;
    noChange: boolean;
    submittedAt: string | null;
    open: boolean;
    closedMessage: string | null;
    personName: string;
    workspaceName: string;
    viaLink: boolean;
    projects: {
        projectId: string;
        name: string;
        questions: { id: string; text: string; blocker: boolean }[];
        answers: Record<string, string>;
        askPm: string | null;
        pmReply: string | null;
        blockerCount: number;
        tasks: CheckInTaskView[];
        teammates: { userId: string; name: string }[];
    }[];
};

export type ResponseRow = {
    checkInId: string;
    userId: string;
    name: string;
    status: CheckInStatus;
    late: boolean;
    noChange: boolean;
    submittedAt: string | null;
    reminders: number;
    lastRemindedAt: string | null;
    answers: { question: string; answer: string }[];
    askPm: string | null;
    pmReply: string | null;
    projectId: string;
    blockers: number;
};

export type ResponsesView = {
    day: string;
    dayLabel: string;
    rows: ResponseRow[];
    counts: { submitted: number; pending: number; missed: number };
    lastRemindedAt: string | null;
    canRemind: boolean;
};

export type CheckInSettingsView = {
    enabled: boolean;
    excluded: string[];
    ownQuestions: boolean;
    questions: { id: string; text: string; blocker: boolean }[];
    workspaceQuestions: { id: string; text: string; blocker: boolean }[];
    timing: string;
    team: { userId: string; name: string; role: "pm" | "member" }[];
    canEdit: boolean;
};

export type FeedView = {
    entries: (FeedEntry & { personName: string | null })[];
    people: { userId: string; name: string }[];
    from: string;
    to: string;
    summaries: { day: string; dayLabel: string; lines: DaySummaryLine[] }[];
};

const timingText = (config: WorkspaceConfig) => {
    const c = config.checkIns;
    const days =
        c.days.length === 7
            ? "every day"
            : c.days.length === 5 && c.days.every((d) => WEEKDAYS.indexOf(d) < 5)
              ? "Monday to Friday"
              : c.days.map((d) => d.charAt(0).toUpperCase() + d.slice(1)).join(", ");
    return `Sent at ${c.sendTime} in each person's own time zone, ${days}. A reminder follows after ${c.reminderHours} hour${c.reminderHours === 1 ? "" : "s"}.`;
};

/** Builds what the check-in page shows from the stored check-in and the tasks as they are now. */
async function buildView(
    repo: Pick<CheckInRepository, "tasks" | "teammates">,
    checkIn: CheckInRow,
    parts: CheckInPart[],
    who: { personName: string; workspaceName: string; viaLink: boolean },
    now: number,
): Promise<CheckInView> {
    const ids = [...new Set(parts.flatMap((p) => p.taskIds))];
    const [tasks, teams] = await Promise.all([repo.tasks(ids), repo.teammates(parts.map((p) => p.projectId))]);
    const byId = new Map<string, CheckInTask>(tasks.map((t) => [t.id, t]));
    const open = openForAnswers(checkIn, now, who.viaLink);
    return {
        id: checkIn.id,
        day: checkIn.day,
        dayLabel: dayLabel(checkIn.day),
        status: checkIn.status,
        late: checkIn.late,
        noChange: checkIn.noChange,
        submittedAt: checkIn.submittedAt,
        open,
        closedMessage: open ? null : "This check-in has closed. Sign in to update your tasks.",
        personName: who.personName,
        workspaceName: who.workspaceName,
        viaLink: who.viaLink,
        projects: parts.map((p) => ({
            projectId: p.projectId,
            name: p.projectName,
            questions: p.questions,
            answers: p.answers,
            askPm: p.askPm,
            pmReply: p.pmReply ?? null,
            blockerCount: p.blockerIds.length,
            teammates: (teams.get(p.projectId) ?? []).filter((m) => m.userId !== checkIn.userId).map((m) => ({ userId: m.userId, name: m.name })),
            tasks: p.taskIds
                .map((id) => byId.get(id))
                .filter((t): t is CheckInTask => !!t)
                .map((t) => ({
                    id: t.id,
                    title: t.title,
                    type: t.type,
                    status: t.status,
                    percent: t.percentComplete,
                    endDate: t.endDate,
                    overdue: !!t.endDate && t.endDate < checkIn.day && t.status !== "done",
                    reassignedTo: t.ownerId !== checkIn.userId ? (t.ownerName ?? "someone else") : null,
                })),
        })),
    };
}

/** Drops updates for tasks that were reassigned since the check-in was sent, then checks the rest. */
function prepareAnswer(raw: unknown, parts: CheckInPart[], tasks: CheckInTask[], userId: string): Result<CheckInAnswer> {
    const parsed = checkInAnswerSchema.safeParse(raw);
    if (!parsed.success) return fail("invalid", parsed.error.issues[0]?.message ?? "Check your answers and try again.");
    const listed = new Set(parts.flatMap((p) => p.taskIds));
    const mine = new Map(tasks.filter((t) => t.ownerId === userId && listed.has(t.id)).map((t) => [t.id, t.projectId]));
    const answer: CheckInAnswer = { ...parsed.data, tasks: parsed.data.noChange ? [] : parsed.data.tasks.filter((t) => mine.has(t.itemId)) };
    const problem = checkAnswer(answer, { projects: new Set(parts.map((p) => p.projectId)), tasks: mine });
    return problem ? fail("invalid", problem) : ok(answer);
}

/* ======================================= Service ======================================= */

/**
 * Daily check-ins as people use them (Spec C, M08.02 to M08.06): answering (signed in or from the
 * email link), the PM's responses and reminders, the progress feed, check-in settings and stale tasks.
 */
export class CheckInService {
    constructor(
        private readonly repo: CheckInRepository,
        private readonly notifications: Notifier,
        private readonly history: History,
        private readonly links: CheckInLinks,
        /** The email link path: privileged access, used only after the link is checked. */
        private readonly system: { repo: CheckInSystemRepository; notifications: Notifier } | null,
        private readonly now: () => number = Date.now,
    ) {}

    /* ------------------------------ Answering (M08.03) ------------------------------ */

    async mine(ctx: Ctx): Promise<CheckInView | null> {
        const latest = await this.repo.latestFor(ctx.company.id, ctx.user.id);
        if (!latest || !latest.parts.length) return null;
        return buildView(
            this.repo,
            latest.checkIn,
            latest.parts,
            { personName: nameOf(ctx.user), workspaceName: ctx.company.name, viaLink: false },
            this.now(),
        );
    }

    async byLink(token: string): Promise<CheckInView | null> {
        if (!this.system?.repo.available || !token || token.length > 100) return null;
        const found = await this.system.repo.byToken(CheckInLinks.hash(token));
        if (!found || !found.parts.length) return null;
        return buildView(
            this.system.repo,
            found.checkIn,
            found.parts,
            { personName: found.personName, workspaceName: found.companyName, viaLink: true },
            this.now(),
        );
    }

    async submit(ctx: Ctx, checkInId: string, raw: unknown): Promise<Result<{ first: boolean }>> {
        const latest = await this.repo.latestFor(ctx.company.id, ctx.user.id);
        if (!latest || latest.checkIn.id !== checkInId) return fail("closed", "This check-in has closed. Update your tasks from My work.");
        const tasks = await this.repo.tasks([...new Set(latest.parts.flatMap((p) => p.taskIds))]);
        const answer = prepareAnswer(raw, latest.parts, tasks, ctx.user.id);
        if (!answer.ok) return answer;
        const saved = await this.repo.submit(checkInId, answer.data);
        if (!saved.ok) return saved;
        await this.afterSubmit(this.notifications, { id: ctx.company.id, name: ctx.company.name }, nameOf(ctx.user), ctx.user.id, latest.parts, saved.data);
        return ok({ first: saved.data.first });
    }

    async submitByLink(token: string, raw: unknown): Promise<Result<{ first: boolean }>> {
        if (!this.system?.repo.available) return fail("closed", "This check-in has closed. Sign in to update your tasks.");
        const found = await this.system.repo.byToken(CheckInLinks.hash(String(token ?? "").slice(0, 100)));
        if (!found) return fail("closed", "This check-in has closed. Sign in to update your tasks.");
        if (!openForAnswers(found.checkIn, this.now(), true)) return fail("closed", "This check-in has closed. Sign in to update your tasks.");
        const tasks = await this.system.repo.tasks([...new Set(found.parts.flatMap((p) => p.taskIds))]);
        const answer = prepareAnswer(raw, found.parts, tasks, found.checkIn.userId);
        if (!answer.ok) return answer;
        const saved = await this.system.repo.submit(found.checkIn.id, answer.data);
        if (!saved.ok) return saved;
        await this.afterSubmit(
            this.system.notifications,
            { id: found.checkIn.companyId, name: found.companyName },
            found.personName,
            found.checkIn.userId,
            found.parts,
            saved.data,
        );
        return ok({ first: saved.data.first });
    }

    /** Blockers and questions reach the project's PMs (M08.03, M10.01). */
    private async afterSubmit(
        notifier: Notifier,
        company: { id: string; name: string },
        personName: string,
        userId: string,
        parts: CheckInPart[],
        outcome: { blockers: { id: string; projectId: string; title: string; waitingOn: string; itemTitle: string }[]; asked: string[] },
    ) {
        if (!outcome.blockers.length && !outcome.asked.length) return;
        const pms = this.system ? await this.system.repo.projectPms(parts.map((p) => p.projectId)) : new Map<string, string[]>();
        const from: NotificationSender = { companyId: company.id, workspaceName: company.name, replyTo: null, actorId: userId };
        for (const b of outcome.blockers) {
            const to = (pms.get(b.projectId) ?? []).filter((u) => u !== userId);
            if (!to.length) continue;
            await notifier.notify(from, {
                type: "blocker_raised",
                recipients: to,
                projectId: b.projectId,
                title: `${personName} is blocked on ${b.itemTitle}`,
                body: `${b.title}${b.waitingOn === "client" ? ". Waiting on the client." : ""}`,
                link: `/projects/${b.projectId}/risks?item=${b.id}`,
                reason: "you're the PM of this project",
                inApp: true,
                email: true,
            });
        }
        for (const projectId of outcome.asked) {
            const to = (pms.get(projectId) ?? []).filter((u) => u !== userId);
            if (!to.length) continue;
            await notifier.notify(from, {
                type: "check_in_question",
                recipients: to,
                projectId,
                title: `${personName} asked you a question in their check-in`,
                link: `/projects/${projectId}/progress?tab=check-ins`,
                reason: "you're the PM of this project",
                inApp: true,
                email: false,
            });
        }
    }

    /* ------------------------------ Responses and reminders (M08.04) ------------------------------ */

    async responses(company: CompanyRecord, projectId: string, day: string | null): Promise<ResponsesView> {
        const today = todayIn(company.timezone ?? null, this.now());
        const d = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : today;
        const list = await this.repo.forProject(projectId, d);
        const names = await this.repo.names(list.map((r) => r.checkIn.userId));
        const rows: ResponseRow[] = list
            .map(({ checkIn, part }) => {
                const q = new Map(part.questions.map((x) => [x.id, x.text]));
                return {
                    checkInId: checkIn.id,
                    userId: checkIn.userId,
                    name: names.get(checkIn.userId) ?? "A teammate",
                    status: checkIn.status,
                    late: checkIn.late,
                    noChange: checkIn.noChange,
                    submittedAt: checkIn.submittedAt,
                    reminders: checkIn.reminders,
                    lastRemindedAt: checkIn.lastRemindedAt,
                    answers: Object.entries(part.answers)
                        .filter(([, v]) => v.trim())
                        .map(([k, v]) => ({ question: q.get(k) ?? "Answer", answer: v })),
                    askPm: part.askPm,
                    pmReply: part.pmReply ?? null,
                    projectId: part.projectId,
                    blockers: part.blockerIds.length,
                };
            })
            .sort((a, b) => a.name.localeCompare(b.name));
        const pending = rows.filter((r) => r.status === "pending");
        const reminded = rows
            .map((r) => r.lastRemindedAt)
            .filter((x): x is string => !!x)
            .sort();
        return {
            day: d,
            dayLabel: dateLabel(d),
            rows,
            counts: {
                submitted: rows.filter((r) => r.status === "submitted").length,
                pending: pending.length,
                missed: rows.filter((r) => r.status === "missed").length,
            },
            lastRemindedAt: reminded.at(-1) ?? null,
            canRemind: d === today && pending.some((r) => r.reminders < MAX_REMINDERS),
        };
    }

    /** Remind all pending: one more reminder each, never more than 2 per check-in (M08.04). */
    async remindPending(ctx: Ctx, projectId: string): Promise<Result<{ sent: number }>> {
        const today = todayIn(ctx.company.timezone ?? null, this.now());
        const list = (await this.repo.forProject(projectId, today)).filter((r) => r.checkIn.status === "pending" && !r.checkIn.closedAt);
        if (!list.length) return fail("none", "Everyone has answered.");
        let sent = 0;
        for (const { checkIn } of list) {
            const noted = await this.repo.noteReminder(checkIn.id);
            if (!noted.ok) continue;
            await this.sendReminder(this.notifications, sender(ctx), checkIn, `${nameOf(ctx.user)} is waiting for your check-in`);
            sent++;
        }
        return sent ? ok({ sent }) : fail("limit", "Everyone pending has had 2 reminders already.");
    }

    private async sendReminder(notifier: Notifier, from: NotificationSender, checkIn: CheckInRow, title: string) {
        await notifier.notify(from, {
            type: "check_in_reminder",
            recipients: [checkIn.userId],
            title,
            body: `Your check-in for ${dayLabel(checkIn.day)} takes under 2 minutes.`,
            link: "/check-in",
            reason: "you take part in daily check-ins",
            inApp: true,
            email: false,
        });
        if (this.links.available)
            await notifier.notify(from, {
                type: "check_in_reminder",
                recipients: [checkIn.userId],
                title,
                body: `Your check-in for ${dayLabel(checkIn.day)} takes under 2 minutes. You don't need to sign in.`,
                link: this.links.path(checkIn.id),
                actionLabel: "Answer check-in",
                reason: "you take part in daily check-ins",
                inApp: false,
                email: true,
            });
    }

    /* ------------------------------ Settings (M08.02) ------------------------------ */

    async settingsView(company: CompanyRecord, projectId: string, canEdit: boolean): Promise<CheckInSettingsView> {
        const config = WorkspaceConfig.fromStored(company.settings);
        const [raw, teams] = await Promise.all([this.repo.settings(projectId), this.repo.teammates([projectId])]);
        const s = checkInSettingsFor(raw, config.checkIns);
        const team = teams.get(projectId) ?? [];
        return {
            enabled: s.enabled,
            excluded: s.excluded,
            ownQuestions: s.ownQuestions,
            questions: s.questions,
            workspaceQuestions: config.checkIns.questions,
            timing: timingText(config),
            team,
            canEdit,
        };
    }

    async saveSettings(ctx: Ctx, projectId: string, input: unknown): Promise<Result<null>> {
        const parsed = projectCheckInSchema.safeParse(input);
        if (!parsed.success) return fail("invalid", parsed.error.issues[0]?.message ?? "Check the settings and try again.");
        const saved = await this.repo.saveSettings(projectId, parsed.data);
        if (!saved.ok) return saved;
        await this.history.recordPatch(
            { companyId: ctx.company.id, projectId, changedBy: ctx.user.id },
            "project",
            projectId,
            { checkIns: saved.data.before },
            { checkIns: parsed.data },
        );
        return ok(null);
    }

    /* ------------------------------ Feed and summary (M08.05) ------------------------------ */

    async feed(
        company: CompanyRecord,
        projectId: string,
        filter: { personId?: string | null; types?: FeedType[]; from?: string | null; to?: string | null },
        isPm: boolean,
    ): Promise<FeedView> {
        const today = todayIn(company.timezone ?? null, this.now());
        const to = filter.to && /^\d{4}-\d{2}-\d{2}$/.test(filter.to) && filter.to <= today ? filter.to : today;
        const from = filter.from && /^\d{4}-\d{2}-\d{2}$/.test(filter.from) && filter.from <= to ? filter.from : addDays(to, -6);
        const span = toDay(to) - toDay(from);
        const start = span > 92 ? addDays(to, -92) : from;
        const zone = company.timezone ?? null;
        const raw = await this.repo.feed(
            projectId,
            new Date(zonedInstant(start, "00:00", zone)).toISOString(),
            new Date(zonedInstant(addDays(to, 1), "00:00", zone)).toISOString(),
        );
        const names = await this.repo.names(raw.map((e) => e.personId).filter((x): x is string => !!x));
        const entries = arrangeFeed(raw, { personId: filter.personId, types: filter.types }).map((e) => ({
            ...e,
            personName: e.personId ? (names.get(e.personId) ?? "A teammate") : null,
        }));
        const days: string[] = [];
        for (let d = to; d >= start && days.length < 14; d = addDays(d, -1)) days.push(d);
        const summaries = isPm
            ? (await this.repo.daySummaries(projectId, days)).filter((s): s is DaySummaryRecord & { lines: DaySummaryLine[] } => !!s.lines?.length)
            : [];
        return {
            entries,
            people: [...names].map(([userId, name]) => ({ userId, name })).sort((a, b) => a.name.localeCompare(b.name)),
            from: start,
            to,
            summaries: summaries.sort((a, b) => b.day.localeCompare(a.day)).map((s) => ({ day: s.day, dayLabel: dateLabel(s.day), lines: s.lines })),
        };
    }

    /* ------------------------------ Stale tasks (M08.06) ------------------------------ */

    activity(projectIds: string[]): Promise<Map<string, ItemActivity>> {
        return this.repo.activity(projectIds);
    }

    async staleAction(ctx: Ctx, itemId: string, action: "nudge" | "on_track", note: string | null): Promise<Result<null>> {
        const r = await this.repo.staleAction(itemId, action, note?.trim() || null);
        if (!r.ok) return r;
        if (action === "nudge" && r.data.ownerId && r.data.ownerId !== ctx.user.id)
            await this.notifications.notify(sender(ctx), {
                type: "task_nudge",
                recipients: [r.data.ownerId],
                projectId: r.data.projectId,
                title: `${nameOf(ctx.user)} asked for an update on ${r.data.title}`,
                body: "Set its status or percent so the project stays current.",
                link: `/my-work`,
                reason: "you own this task",
                inApp: true,
                email: true,
            });
        return ok(null);
    }
}

/** Stale flags for a project's plan, from its health settings (M08.06). */
export function staleFor(
    items: readonly { id: string; type: string; status: string; startDate: string | null }[],
    activity: ReadonlyMap<string, ItemActivity>,
    healthSettings: unknown,
    companySettings: unknown,
    today: string,
): StaleFlag[] {
    return staleFlags(items, activity, readStaleSettings(healthSettings), PlanService.calendarFor(companySettings).calendar, today);
}

/* ======================================= Scheduled jobs ======================================= */

const SUMMARY_SYSTEM = [
    "You write a PM's end of day summary for one project, from the day's activity feed.",
    "Write 5 to 8 short lines in plain English: what was finished, what started, new blockers, what slipped, who didn't check in.",
    "Use only the numbered facts. Put the numbers of the facts each line is based on in refs. Never invent names, tasks or numbers.",
    "Say what happened; don't predict, judge risk or add advice.",
    "No dashes. No headings. Each line one sentence.",
].join("\n");

/**
 * The check-in jobs (Product Definition 11, JobRunner): send each person's check-in at their time,
 * remind after the delay, mark Missed at the end of their day, and write the end of day summaries.
 */
export class CheckInJobs {
    constructor(
        private readonly repo: CheckInSystemRepository,
        private readonly notifications: Notifier,
        private readonly links: CheckInLinks,
        private readonly ai: Pick<AIService, "askJSON"> | null,
        private readonly now: () => number = Date.now,
    ) {}

    async runAll(): Promise<JobReport[]> {
        if (!this.repo.available || !this.links.available) {
            const detail = "Skipped: SUPABASE_SERVICE_ROLE_KEY is not set.";
            return ["send_check_ins", "check_in_reminders", "missed_check_ins", "end_of_day_summaries"].map((job) => ({ job, ran: false, detail }));
        }
        const workspaces = await this.repo.workspaces();
        return [await this.send(workspaces), await this.remindAndMiss(workspaces), await this.summaries(workspaces)].flat();
    }

    async send(workspaces: Awaited<ReturnType<CheckInSystemRepository["workspaces"]>>): Promise<JobReport> {
        let sent = 0;
        for (const w of workspaces) {
            const config = WorkspaceConfig.fromStored(w.company.settings);
            const { workingDays, holidays } = PlanService.calendarFor(w.company.settings);
            const due = dueCheckIns({
                now: this.now(),
                defaults: config.checkIns,
                workingHours: config.workTime.workingHours,
                workspaceDays: workingDays,
                holidays,
                companyZone: w.company.timezone,
                people: w.people,
                projects: w.projects,
                tasks: w.tasks,
                leave: w.leave,
                existing: w.existing,
            });
            for (const plan of due) {
                const id = randomUUID();
                const created = await this.repo.create(w.company.id, plan, id, CheckInLinks.hash(this.links.token(id)));
                if (!created) continue;
                sent++;
                const names = plan.projects.map((p) => w.projects.find((x) => x.id === p.projectId)?.name).filter(Boolean);
                const from = systemSender(w.company);
                await this.notifications.notify(from, {
                    type: "check_in",
                    recipients: [plan.userId],
                    title: `Your check-in for ${dayLabel(plan.day)}`,
                    body: names.join(", "),
                    link: "/check-in",
                    reason: "you take part in daily check-ins",
                    inApp: true,
                    email: false,
                });
                await this.notifications.notify(from, {
                    type: "check_in",
                    recipients: [plan.userId],
                    title: `Your check-in for ${dayLabel(plan.day)}`,
                    body: `Takes under 2 minutes: your tasks on ${names.join(", ")} are already filled in. You don't need to sign in.`,
                    link: this.links.path(created),
                    actionLabel: "Answer check-in",
                    reason: "you take part in daily check-ins",
                    inApp: false,
                    email: true,
                });
            }
        }
        return { job: "send_check_ins", ran: true, detail: `${sent} sent.` };
    }

    async remindAndMiss(workspaces: Awaited<ReturnType<CheckInSystemRepository["workspaces"]>>): Promise<JobReport[]> {
        const now = this.now();
        const companies = new Map(workspaces.map((w) => [w.company.id, w.company]));
        const pending = await this.repo.pending();
        const missed = pending.filter((c) => missedNow(c, now)).map((c) => c.id);
        await this.repo.markMissed(missed);
        let reminded = 0;
        for (const c of pending) {
            if (missed.includes(c.id)) continue;
            const company = companies.get(c.companyId);
            const hours = company ? WorkspaceConfig.fromStored(company.settings).checkIns.reminderHours : 3;
            if (!company || !reminderDue(c, hours, now)) continue;
            const noted = await this.repo.noteReminder(c.id);
            if (!noted.ok) continue;
            reminded++;
            const from = systemSender(company);
            await this.notifications.notify(from, {
                type: "check_in_reminder",
                recipients: [c.userId],
                title: `Reminder: your check-in for ${dayLabel(c.day)}`,
                link: "/check-in",
                reason: "you take part in daily check-ins",
                inApp: true,
                email: false,
            });
            await this.notifications.notify(from, {
                type: "check_in_reminder",
                recipients: [c.userId],
                title: `Reminder: your check-in for ${dayLabel(c.day)}`,
                body: "It takes under 2 minutes. You don't need to sign in.",
                link: this.links.path(c.id),
                actionLabel: "Answer check-in",
                reason: "you take part in daily check-ins",
                inApp: false,
                email: true,
            });
        }
        return [
            { job: "check_in_reminders", ran: true, detail: `${reminded} reminded.` },
            { job: "missed_check_ins", ran: true, detail: `${missed.length} marked missed.` },
        ];
    }

    /** Once per project per working day, at the end of the day, only when something moved (M08.05). */
    async summaries(workspaces: Awaited<ReturnType<CheckInSystemRepository["workspaces"]>>): Promise<JobReport> {
        let written = 0;
        let viaAi = 0;
        const now = this.now();
        for (const w of workspaces) {
            const config = WorkspaceConfig.fromStored(w.company.settings);
            const { calendar } = PlanService.calendarFor(w.company.settings);
            const end = Number(config.workTime.workingHours.end.slice(0, 2)) * 60 + Number(config.workTime.workingHours.end.slice(3, 5));
            for (const p of w.projects) {
                const zone = p.timezone ?? w.company.timezone;
                const local = localClock(now, zone);
                if (local.minutes < end || !calendar.isWorkingDay(toDay(local.day))) continue;
                if (await this.repo.hasSummary(p.id, local.day)) continue;
                const entries = arrangeFeed(
                    await this.repo.feed(p.id, new Date(zonedInstant(local.day, "00:00", zone)).toISOString(), new Date(now).toISOString()),
                ).reverse();
                if (!entries.length) {
                    // Nothing moved: nothing generated and no credit used; noted so it isn't checked again today.
                    await this.repo.saveSummary(w.company.id, { projectId: p.id, day: local.day, lines: null, byAi: false, entryCount: 0 });
                    continue;
                }
                let lines: DaySummaryLine[] | null = null;
                if (this.ai) {
                    const names = await this.repo.names(entries.map((e) => e.personId).filter((x): x is string => !!x));
                    const res = await this.ai.askJSON(
                        { companyId: w.company.id, userId: null, feature: "end_of_day_summary", inputRef: `${p.id}:${local.day}`, projectId: p.id },
                        {
                            system: SUMMARY_SYSTEM,
                            prompt: `Project: ${p.name}\nDay: ${dateLabel(local.day)}\nFacts:\n${summaryFacts(entries, names)}`,
                            schema: daySummarySchema,
                            maxTokens: 800,
                        },
                    );
                    if (res.ok) {
                        lines = summaryLines(res.data, entries);
                        if (!lines.length) lines = null;
                    }
                }
                if (!(await this.repo.saveSummary(w.company.id, { projectId: p.id, day: local.day, lines, byAi: !!lines, entryCount: entries.length })))
                    continue;
                written++;
                if (lines) viaAi++;
                const pms = (await this.repo.projectPms([p.id])).get(p.id) ?? [];
                if (pms.length)
                    await this.notifications.notify(systemSender(w.company), {
                        type: "end_of_day_summary",
                        recipients: pms,
                        projectId: p.id,
                        title: `End of day on ${p.name}`,
                        body: lines ? lines[0].text : `${entries.length} update${entries.length === 1 ? "" : "s"} today.`,
                        link: `/projects/${p.id}/progress?tab=feed&from=${local.day}&to=${local.day}`,
                        reason: "you're the PM of this project",
                        inApp: true,
                        email: false,
                    });
            }
        }
        return { job: "end_of_day_summaries", ran: true, detail: `${written} written, ${viaAi} by AI.` };
    }
}

/** For Home (M04.03): who missed twice in a row, per project. */
export function missedTwice(
    recent: { userId: string; projectId: string; day: string; status: CheckInStatus }[],
): { userId: string; projectId: string; lastDay: string }[] {
    const groups = new Map<string, { userId: string; projectId: string; day: string; status: CheckInStatus }[]>();
    for (const r of recent)
        (groups.get(`${r.projectId}:${r.userId}`) ?? groups.set(`${r.projectId}:${r.userId}`, []).get(`${r.projectId}:${r.userId}`)!).push(r);
    const out: { userId: string; projectId: string; lastDay: string }[] = [];
    for (const list of groups.values())
        if (missedTwiceInARow(list)) {
            const last = [...list].sort((a, b) => b.day.localeCompare(a.day))[0];
            out.push({ userId: last.userId, projectId: last.projectId, lastDay: last.day });
        }
    return out;
}
