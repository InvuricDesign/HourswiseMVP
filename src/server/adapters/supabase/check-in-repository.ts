import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { LeaveEntry } from "@/server/domain/availability";
import type { CheckInAnswer, CheckInQuestion, FeedEntry, PlannedCheckIn } from "@/server/domain/check-in";
import type {
    CheckInPart,
    CheckInRepository,
    CheckInRow,
    CheckInSubmitOutcome,
    CheckInSystemRepository,
    CheckInTask,
    CheckInWorkspace,
    DaySummaryRecord,
    ItemActivity,
} from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import { namesOf } from "./execution-repositories";

const CHECK_IN_COLUMNS =
    "id, company_id, user_id, day, status, late, no_change, sent_at, due_by, link_expires_at, reminders, last_reminded_at, submitted_at, updated_at, closed_at";

type CheckInDbRow = {
    id: string;
    company_id: string;
    user_id: string;
    day: string;
    status: CheckInRow["status"];
    late: boolean;
    no_change: boolean;
    sent_at: string;
    due_by: string;
    link_expires_at: string;
    reminders: number;
    last_reminded_at: string | null;
    submitted_at: string | null;
    updated_at: string | null;
    closed_at: string | null;
};

const toCheckIn = (r: CheckInDbRow): CheckInRow => ({
    id: r.id,
    companyId: r.company_id,
    userId: r.user_id,
    day: r.day,
    status: r.status,
    late: r.late,
    noChange: r.no_change,
    sentAt: r.sent_at,
    dueBy: r.due_by,
    linkExpiresAt: r.link_expires_at,
    reminders: r.reminders,
    lastRemindedAt: r.last_reminded_at,
    submittedAt: r.submitted_at,
    updatedAt: r.updated_at,
    closedAt: r.closed_at,
});

const PART_COLUMNS = "check_in_id, project_id, questions, task_ids, answers, ask_pm, ask_pm_at, pm_reply, blocker_ids, projects(name)";
type PartDbRow = {
    check_in_id: string;
    project_id: string;
    questions: unknown;
    task_ids: string[] | null;
    answers: Record<string, unknown> | null;
    ask_pm: string | null;
    ask_pm_at: string | null;
    pm_reply?: string | null;
    blocker_ids: string[] | null;
    projects: { name: string } | null;
};

const toPart = (r: PartDbRow): CheckInPart => ({
    checkInId: r.check_in_id,
    projectId: r.project_id,
    projectName: r.projects?.name ?? "A project",
    questions: Array.isArray(r.questions) ? (r.questions as CheckInQuestion[]) : [],
    taskIds: r.task_ids ?? [],
    answers: Object.fromEntries(Object.entries(r.answers ?? {}).filter(([, v]) => typeof v === "string")) as Record<string, string>,
    askPm: r.ask_pm,
    askPmAt: r.ask_pm_at,
    pmReply: r.pm_reply ?? null,
    blockerIds: r.blocker_ids ?? [],
});

const STATUS_WORDS: Record<string, string> = {
    not_started: "Not started",
    in_progress: "In progress",
    done: "Done",
    blocked: "Blocked",
    cancelled: "Cancelled",
};
const SOURCE_WORDS: Record<string, string> = {
    task: "from the task",
    my_work: "from My work",
    check_in: "from a check-in",
    pm: "by the PM",
    plan: "in the plan",
    integration: "from a connected tool",
};

/**
 * Check-ins in Supabase. The same class serves a signed in person (their client, row level security
 * decides what they see) and the scheduled jobs and email link (the privileged client).
 */
export class SupabaseCheckInRepository implements CheckInRepository, CheckInSystemRepository {
    constructor(
        private readonly db: SupabaseClient,
        readonly available = true,
    ) {}

    /* ------------------------------ Person ------------------------------ */

    private async parts(checkInIds: string[]): Promise<CheckInPart[]> {
        if (!checkInIds.length) return [];
        const { data } = await this.db.from("check_in_projects").select(PART_COLUMNS).in("check_in_id", checkInIds);
        return ((data ?? []) as unknown as PartDbRow[]).map(toPart).sort((a, b) => a.projectName.localeCompare(b.projectName));
    }

    async latestFor(companyId: string, userId: string) {
        const { data } = await this.db
            .from("check_ins")
            .select(CHECK_IN_COLUMNS)
            .eq("company_id", companyId)
            .eq("user_id", userId)
            .order("day", { ascending: false })
            .limit(1)
            .maybeSingle();
        if (!data) return null;
        const checkIn = toCheckIn(data as CheckInDbRow);
        return { checkIn, parts: await this.parts([checkIn.id]) };
    }

    async tasks(ids: string[]): Promise<CheckInTask[]> {
        if (!ids.length) return [];
        const { data } = await this.db
            .from("plan_items")
            .select("id, project_id, title, type, status, percent_complete, end_date, owner_id")
            .in("id", ids)
            .is("review", null);
        const rows = (data ?? []) as {
            id: string;
            project_id: string;
            title: string;
            type: string;
            status: string;
            percent_complete: number | null;
            end_date: string | null;
            owner_id: string | null;
        }[];
        const names = await this.names(rows.map((r) => r.owner_id).filter((x): x is string => !!x));
        return rows.map((r) => ({
            id: r.id,
            projectId: r.project_id,
            title: r.title,
            type: r.type,
            status: r.status,
            percentComplete: r.percent_complete,
            endDate: r.end_date,
            ownerId: r.owner_id,
            ownerName: r.owner_id ? (names.get(r.owner_id) ?? null) : null,
        }));
    }

    async submit(checkInId: string, answer: CheckInAnswer): Promise<Result<CheckInSubmitOutcome>> {
        const { data, error } = await this.db.rpc("submit_check_in", { p_check_in: checkInId, p_answer: answer });
        const r = data as {
            ok: boolean;
            reason?: string;
            user_id?: string;
            company_id?: string;
            first?: boolean;
            blockers?: { id: string; project_id: string; title: string; waiting_on: string; item_title: string }[];
            updated?: { id: string; project_id: string; title: string; status: string }[];
            asked?: string[];
        } | null;
        if (error || !r) return fail("save_failed", "We couldn't send your check-in. Your answers are saved. Try again.");
        if (!r.ok) {
            if (r.reason === "closed") return fail("closed", "This check-in has closed. Sign in to update your tasks.");
            return fail("not_found", "We couldn't find this check-in.");
        }
        return ok({
            userId: r.user_id!,
            companyId: r.company_id!,
            first: r.first === true,
            blockers: (r.blockers ?? []).map((b) => ({ id: b.id, projectId: b.project_id, title: b.title, waitingOn: b.waiting_on, itemTitle: b.item_title })),
            updated: (r.updated ?? []).map((u) => ({ id: u.id, projectId: u.project_id, title: u.title, status: u.status })),
            asked: r.asked ?? [],
        });
    }

    async forProject(projectId: string, day: string) {
        const { data } = await this.db
            .from("check_in_projects")
            .select(`${PART_COLUMNS}, check_ins!inner(${CHECK_IN_COLUMNS})`)
            .eq("project_id", projectId)
            .eq("check_ins.day", day);
        return ((data ?? []) as unknown as (PartDbRow & { check_ins: CheckInDbRow })[]).map((r) => ({ checkIn: toCheckIn(r.check_ins), part: toPart(r) }));
    }

    async recent(projectIds: string[], sinceDay: string) {
        if (!projectIds.length) return [];
        const { data } = await this.db
            .from("check_in_projects")
            .select("project_id, check_ins!inner(user_id, day, status)")
            .in("project_id", projectIds)
            .gte("check_ins.day", sinceDay);
        return ((data ?? []) as unknown as { project_id: string; check_ins: { user_id: string; day: string; status: CheckInRow["status"] } }[]).map((r) => ({
            userId: r.check_ins.user_id,
            projectId: r.project_id,
            day: r.check_ins.day,
            status: r.check_ins.status,
        }));
    }

    async questions(projectIds: string[], since: string) {
        if (!projectIds.length) return [];
        const { data } = await this.db
            .from("check_in_projects")
            .select("check_in_id, project_id, ask_pm, ask_pm_at, pm_reply, replied_at, check_ins!inner(user_id)")
            .in("project_id", projectIds)
            .not("ask_pm", "is", null)
            .gte("ask_pm_at", since);
        return (
            (data ?? []) as unknown as {
                check_in_id: string;
                project_id: string;
                ask_pm: string;
                ask_pm_at: string;
                pm_reply: string | null;
                replied_at: string | null;
                check_ins: { user_id: string };
            }[]
        ).map((r) => ({
            checkInId: r.check_in_id,
            projectId: r.project_id,
            userId: r.check_ins.user_id,
            askPm: r.ask_pm,
            askPmAt: r.ask_pm_at,
            pmReply: r.pm_reply,
            repliedAt: r.replied_at,
        }));
    }

    async noteReminder(checkInId: string) {
        const { data, error } = await this.db.rpc("note_check_in_reminder", { p_check_in: checkInId });
        const r = data as { ok: boolean; reason?: string; user_id?: string; company_id?: string; reminders?: number } | null;
        if (error || !r) return fail("save_failed", "We couldn't send the reminder. Try again.");
        if (!r.ok) return fail(r.reason ?? "failed", r.reason === "limit" ? "They've had 2 reminders already." : "They've answered already.");
        return ok({ userId: r.user_id!, companyId: r.company_id!, reminders: r.reminders ?? 1 });
    }

    async settings(projectId: string) {
        const { data } = await this.db.from("projects").select("check_in_settings").eq("id", projectId).maybeSingle();
        return (data as { check_in_settings: unknown } | null)?.check_in_settings ?? null;
    }

    async saveSettings(projectId: string, settings: unknown) {
        const { data, error } = await this.db.rpc("set_check_in_settings", { p_project: projectId, p_settings: settings });
        const r = data as { ok: boolean; reason?: string; before?: unknown } | null;
        if (error || !r) return fail("save_failed", "We couldn't save the check-in settings. Try again.");
        if (!r.ok) return fail(r.reason ?? "failed", "Only the project's PM or an Admin can change check-ins.");
        return ok({ before: r.before ?? null });
    }

    async staleAction(itemId: string, action: "nudge" | "on_track", note: string | null) {
        const { data, error } = await this.db.rpc("stale_action", { p_item: itemId, p_action: action, p_note: note });
        const r = data as { ok: boolean; reason?: string; project_id?: string; company_id?: string; owner_id?: string | null; title?: string } | null;
        if (error || !r) return fail("save_failed", "That didn't work. Try again.");
        if (!r.ok)
            return fail(r.reason ?? "failed", r.reason === "no_owner" ? "This task has no owner to nudge." : "Only the project's PM or an Admin can do this.");
        return ok({ projectId: r.project_id!, companyId: r.company_id!, ownerId: r.owner_id ?? null, title: r.title ?? "" });
    }

    async activity(projectIds: string[]) {
        const out = new Map<string, ItemActivity>();
        if (!projectIds.length) return out;
        const { data } = await this.db
            .from("plan_items")
            .select("id, created_at, progress_updated_at, stale_reset_at, stale_reset_note, nudged_at")
            .in("project_id", projectIds)
            .is("review", null)
            .in("status", ["in_progress", "not_started"]);
        for (const r of (data ?? []) as {
            id: string;
            created_at: string;
            progress_updated_at: string | null;
            stale_reset_at: string | null;
            stale_reset_note: string | null;
            nudged_at: string | null;
        }[]) {
            const last = [r.created_at, r.progress_updated_at, r.stale_reset_at]
                .filter((x): x is string => !!x)
                .sort()
                .pop()!;
            out.set(r.id, {
                lastActivityAt: last,
                nudgedAt: r.nudged_at,
                resetNote: r.stale_reset_at && r.stale_reset_at === last ? r.stale_reset_note : null,
            });
        }
        return out;
    }

    async feed(projectId: string, fromIso: string, toIso: string): Promise<FeedEntry[]> {
        const range = <T extends { gte: (c: string, v: string) => T; lt: (c: string, v: string) => T }>(q: T, col: string) =>
            q.gte(col, fromIso).lt(col, toIso);
        const [updates, checkIns, opened, closed, docs] = await Promise.all([
            range(
                this.db
                    .from("task_updates")
                    .select("id, plan_item_id, updated_by, source, status, percent_complete, previous_status, created_at, plan_items(title)")
                    .eq("project_id", projectId),
                "created_at",
            ).limit(500),
            range(
                this.db
                    .from("check_in_projects")
                    .select("check_in_id, answers, ask_pm, blocker_ids, check_ins!inner(user_id, day, submitted_at, no_change, late)")
                    .eq("project_id", projectId),
                "check_ins.submitted_at",
            ).limit(500),
            range(
                this.db.from("project_risks").select("id, type, title, created_by, opened_at").eq("project_id", projectId).eq("type", "blocker"),
                "opened_at",
            ).limit(200),
            range(
                this.db
                    .from("project_risks")
                    .select("id, type, title, status, owner_id, closed_at")
                    .eq("project_id", projectId)
                    .eq("type", "blocker")
                    .in("status", ["resolved", "accepted", "closed"]),
                "closed_at",
            ).limit(200),
            range(this.db.from("documents").select("id, title, created_by, created_at").eq("project_id", projectId).is("deleted_at", null), "created_at").limit(
                200,
            ),
        ]);
        const out: FeedEntry[] = [];
        for (const u of (updates.data ?? []) as unknown as {
            id: string;
            plan_item_id: string;
            updated_by: string | null;
            source: string;
            status: string;
            percent_complete: number | null;
            previous_status: string | null;
            created_at: string;
            plan_items: { title: string } | null;
        }[]) {
            const pct = (u.status === "in_progress" || u.status === "blocked") && u.percent_complete !== null ? ` at ${u.percent_complete}%` : "";
            out.push({
                id: `u:${u.id}`,
                type: "progress",
                at: u.created_at,
                personId: u.updated_by,
                text: `${u.plan_items?.title ?? "A task"}: ${STATUS_WORDS[u.status] ?? u.status}${pct}`,
                detail: `${u.previous_status ? `Was ${STATUS_WORDS[u.previous_status] ?? u.previous_status}, ` : ""}${SOURCE_WORDS[u.source] ?? u.source}`,
                link: `/projects/${projectId}/plan?item=${u.plan_item_id}`,
                source: u.source,
            });
        }
        for (const c of (checkIns.data ?? []) as unknown as {
            check_in_id: string;
            answers: Record<string, unknown> | null;
            ask_pm: string | null;
            blocker_ids: string[] | null;
            check_ins: { user_id: string; day: string; submitted_at: string; no_change: boolean; late: boolean };
        }[]) {
            const first = Object.values(c.answers ?? {}).find((v): v is string => typeof v === "string" && v.trim().length > 0);
            const extras = [
                c.check_ins.late ? "late" : null,
                c.blocker_ids?.length ? `${c.blocker_ids.length} blocker${c.blocker_ids.length > 1 ? "s" : ""}` : null,
                c.ask_pm ? "a question for the PM" : null,
            ].filter(Boolean);
            out.push({
                id: `c:${c.check_in_id}`,
                type: "check_in",
                at: c.check_ins.submitted_at,
                personId: c.check_ins.user_id,
                text: c.check_ins.no_change ? "Checked in: no change today" : `Checked in${extras.length ? ` (${extras.join(", ")})` : ""}`,
                detail: first ? first.slice(0, 200) : null,
                link: `/projects/${projectId}/progress?tab=check-ins&day=${c.check_ins.day}`,
            });
        }
        for (const r of (opened.data ?? []) as { id: string; title: string; created_by: string | null; opened_at: string }[])
            out.push({
                id: `b:${r.id}`,
                type: "blocker_raised",
                at: r.opened_at,
                personId: r.created_by,
                text: `Blocker raised: ${r.title}`,
                detail: null,
                link: `/projects/${projectId}/risks?item=${r.id}`,
            });
        for (const r of (closed.data ?? []) as { id: string; title: string; status: string; closed_at: string }[])
            out.push({
                id: `r:${r.id}`,
                type: "blocker_resolved",
                at: r.closed_at,
                personId: null,
                text: `Blocker ${r.status === "accepted" ? "accepted" : "resolved"}: ${r.title}`,
                detail: null,
                link: `/projects/${projectId}/risks?item=${r.id}`,
            });
        for (const d of (docs.data ?? []) as { id: string; title: string; created_by: string | null; created_at: string }[])
            out.push({
                id: `d:${d.id}`,
                type: "document",
                at: d.created_at,
                personId: d.created_by,
                text: `Document added: ${d.title}`,
                detail: null,
                link: `/projects/${projectId}/documents/${d.id}`,
            });
        return out;
    }

    async daySummaries(projectId: string, days: string[]): Promise<DaySummaryRecord[]> {
        if (!days.length) return [];
        const { data } = await this.db
            .from("project_day_summaries")
            .select("project_id, day, lines, by_ai, entry_count, created_at")
            .eq("project_id", projectId)
            .in("day", days);
        return ((data ?? []) as { project_id: string; day: string; lines: unknown; by_ai: boolean; entry_count: number; created_at: string }[]).map((r) => ({
            projectId: r.project_id,
            day: r.day,
            lines: Array.isArray(r.lines) ? (r.lines as DaySummaryRecord["lines"]) : null,
            byAi: r.by_ai,
            entryCount: r.entry_count,
            createdAt: r.created_at,
        }));
    }

    names(ids: string[]) {
        return namesOf(this.db, ids);
    }

    async teammates(projectIds: string[]) {
        const out = new Map<string, { userId: string; name: string; role: "pm" | "member" }[]>();
        if (!projectIds.length) return out;
        const { data } = await this.db.from("project_members").select("project_id, user_id, role").in("project_id", projectIds).in("role", ["pm", "member"]);
        const rows = (data ?? []) as { project_id: string; user_id: string; role: "pm" | "member" }[];
        const names = await this.names(rows.map((r) => r.user_id));
        for (const r of rows)
            (out.get(r.project_id) ?? out.set(r.project_id, []).get(r.project_id)!).push({
                userId: r.user_id,
                name: names.get(r.user_id) ?? "A teammate",
                role: r.role,
            });
        return out;
    }

    /* ------------------------------ Scheduled jobs (privileged client) ------------------------------ */

    async workspaces(): Promise<CheckInWorkspace[]> {
        const { data: projects } = await this.db
            .from("projects")
            .select(
                "id, name, company_id, timezone, check_in_settings, health_settings, project_members(user_id, role), companies!inner(id, name, timezone, settings, company_holidays(day))",
            )
            .is("archived_at", null)
            .is("deleted_at", null)
            .neq("status", "closed");
        type P = {
            id: string;
            name: string;
            company_id: string;
            timezone: string | null;
            check_in_settings: unknown;
            health_settings: unknown;
            project_members: { user_id: string; role: string }[] | null;
            companies: { id: string; name: string; timezone: string | null; settings: unknown; company_holidays: { day: string }[] | null };
        };
        const rows = (projects ?? []) as unknown as P[];
        if (!rows.length) return [];
        const byCompany = new Map<string, P[]>();
        for (const p of rows) (byCompany.get(p.company_id) ?? byCompany.set(p.company_id, []).get(p.company_id)!).push(p);

        const companyIds = [...byCompany.keys()];
        const userIds = [
            ...new Set(rows.flatMap((p) => (p.project_members ?? []).filter((m) => m.role === "pm" || m.role === "member").map((m) => m.user_id))),
        ];
        const since = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
        const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
        const [tasks, avail, profiles, leave, existing] = await Promise.all([
            this.db
                .from("plan_items")
                .select("id, project_id, owner_id, title, type, status, end_date")
                .in(
                    "project_id",
                    rows.map((p) => p.id),
                )
                .is("review", null)
                .not("status", "in", "(done,cancelled)")
                .not("owner_id", "is", null),
            this.db.from("member_availability").select("company_id, user_id, working_days, timezone").in("company_id", companyIds),
            userIds.length ? this.db.from("profiles").select("id, timezone").in("id", userIds) : Promise.resolve({ data: [] }),
            this.db
                .from("leave_entries")
                .select("id, company_id, user_id, from_date, to_date, half_day, kind, note, created_by")
                .in("company_id", companyIds)
                .lte("from_date", soon)
                .gte("to_date", since),
            this.db.from("check_ins").select("company_id, user_id, day").in("company_id", companyIds).gte("day", since),
        ]);
        const profileZone = new Map(((profiles.data ?? []) as { id: string; timezone: string | null }[]).map((p) => [p.id, p.timezone]));
        const out: CheckInWorkspace[] = [];
        for (const [companyId, list] of byCompany) {
            const c = list[0].companies;
            const members = new Set(list.flatMap((p) => (p.project_members ?? []).filter((m) => m.role === "pm" || m.role === "member").map((m) => m.user_id)));
            const availability = new Map(
                ((avail.data ?? []) as { company_id: string; user_id: string; working_days: number[] | null; timezone: string | null }[])
                    .filter((a) => a.company_id === companyId)
                    .map((a) => [a.user_id, a]),
            );
            const projectIds = new Set(list.map((p) => p.id));
            const had = new Map<string, Set<string>>();
            for (const e of (existing.data ?? []) as { company_id: string; user_id: string; day: string }[])
                if (e.company_id === companyId) (had.get(e.user_id) ?? had.set(e.user_id, new Set()).get(e.user_id)!).add(e.day);
            out.push({
                company: {
                    id: c.id,
                    name: c.name,
                    timezone: c.timezone,
                    settings: { ...((c.settings as object) ?? {}), holidays: (c.company_holidays ?? []).map((h) => h.day).sort() },
                },
                projects: list.map((p) => ({
                    id: p.id,
                    name: p.name,
                    settings: p.check_in_settings,
                    timezone: p.timezone,
                    healthSettings: p.health_settings,
                    members: (p.project_members ?? [])
                        .filter((m) => m.role === "pm" || m.role === "member")
                        .map((m) => ({ userId: m.user_id, role: m.role as "pm" | "member" })),
                })),
                people: [...members].map((userId) => ({
                    userId,
                    timeZone: availability.get(userId)?.timezone ?? profileZone.get(userId) ?? null,
                    workingDays: availability.get(userId)?.working_days ?? null,
                })),
                tasks: (
                    (tasks.data ?? []) as {
                        id: string;
                        project_id: string;
                        owner_id: string;
                        title: string;
                        type: string;
                        status: string;
                        end_date: string | null;
                    }[]
                )
                    .filter((t) => projectIds.has(t.project_id))
                    .map((t) => ({
                        id: t.id,
                        projectId: t.project_id,
                        ownerId: t.owner_id,
                        title: t.title,
                        type: t.type,
                        status: t.status,
                        endDate: t.end_date,
                    })),
                leave: (
                    (leave.data ?? []) as {
                        id: string;
                        company_id: string;
                        user_id: string;
                        from_date: string;
                        to_date: string;
                        half_day: boolean;
                        kind: LeaveEntry["kind"];
                        note: string | null;
                        created_by: string | null;
                    }[]
                )
                    .filter((l) => l.company_id === companyId)
                    .map((l) => ({
                        id: l.id,
                        userId: l.user_id,
                        fromDate: l.from_date,
                        toDate: l.to_date,
                        halfDay: l.half_day,
                        kind: l.kind,
                        note: l.note,
                        createdBy: l.created_by,
                    })),
                existing: had,
            });
        }
        return out;
    }

    async create(companyId: string, plan: PlannedCheckIn, id: string, tokenHash: string) {
        const { data, error } = await this.db.rpc("create_check_in", {
            p: {
                id,
                company_id: companyId,
                user_id: plan.userId,
                day: plan.day,
                due_by: new Date(plan.dueBy).toISOString(),
                link_expires_at: new Date(plan.linkExpiresAt).toISOString(),
                token_hash: tokenHash,
                projects: plan.projects.map((p) => ({ project_id: p.projectId, questions: p.questions, task_ids: p.taskIds })),
            },
        });
        return error ? null : ((data as string | null) ?? null);
    }

    async pending() {
        const { data } = await this.db.from("check_ins").select(CHECK_IN_COLUMNS).eq("status", "pending").is("closed_at", null).limit(2000);
        return ((data ?? []) as CheckInDbRow[]).map(toCheckIn);
    }

    async markMissed(ids: string[]) {
        if (ids.length) await this.db.from("check_ins").update({ status: "missed" }).in("id", ids).eq("status", "pending");
    }

    async byToken(tokenHash: string) {
        const { data } = await this.db.from("check_ins").select(`${CHECK_IN_COLUMNS}, companies(name)`).eq("token_hash", tokenHash).maybeSingle();
        if (!data) return null;
        const row = data as unknown as CheckInDbRow & { companies: { name: string } | null };
        const checkIn = toCheckIn(row);
        const [parts, names] = await Promise.all([this.parts([checkIn.id]), this.names([checkIn.userId])]);
        return { checkIn, parts, personName: names.get(checkIn.userId) ?? "a teammate", companyName: row.companies?.name ?? "Hourswise" };
    }

    async hasSummary(projectId: string, day: string) {
        const { data } = await this.db.from("project_day_summaries").select("day").eq("project_id", projectId).eq("day", day).maybeSingle();
        return !!data;
    }

    async saveSummary(companyId: string, s: Omit<DaySummaryRecord, "createdAt">) {
        const { error } = await this.db
            .from("project_day_summaries")
            .insert({ project_id: s.projectId, company_id: companyId, day: s.day, lines: s.lines, by_ai: s.byAi, entry_count: s.entryCount });
        return !error;
    }

    async projectPms(projectIds: string[]) {
        const out = new Map<string, string[]>();
        if (!projectIds.length) return out;
        const { data } = await this.db.from("project_members").select("project_id, user_id").in("project_id", projectIds).eq("role", "pm");
        for (const r of (data ?? []) as { project_id: string; user_id: string }[])
            (out.get(r.project_id) ?? out.set(r.project_id, []).get(r.project_id)!).push(r.user_id);
        return out;
    }
}
