import { createHash } from "node:crypto";
import { currentZoneName } from "@/lib/time-zones";
import { todayIn } from "@/lib/time-zones";
import { dueDuringLeave, leaveLabel } from "@/server/domain/availability";
import { type CompanyRecord, WorkspaceConfig } from "@/server/domain/company";
import { readHealthSettings } from "@/server/domain/health";
import {
    ATTENTION_SHOWN,
    type AttentionItem,
    type ChecklistItem,
    DISMISSIBLE,
    type Health,
    type HomeProject,
    START_BOX_SYSTEM,
    type StartIntent,
    aiStartSchema,
    arrangeAttention,
    checklistFor,
    fromAiStart,
    greetingLine,
    healthOf,
    needsAi,
    sortWorstFirst,
    startChips,
    startOfNextDay,
    understandStart,
} from "@/server/domain/home";
import { LIMIT_LABELS, type LimitKey } from "@/server/domain/limits";
import { addDays } from "@/server/domain/plan";
import type { PlanSnapshot } from "@/server/domain/plan";
import { pendingSetup, setupItems } from "@/server/domain/project";
import type {
    AvailabilityRepository,
    CheckInRepository,
    ClientRepository,
    HomeRepository,
    PeopleRepository,
    PlanRepository,
    RiskRepository,
} from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import { missedTwice, staleFor } from "@/server/services/check-in-service";
import { RiskService } from "@/server/services/execution-services";
import type { HealthService } from "@/server/services/health-service";
import type { AIService } from "./ai-service";
import type { LimitsService } from "./limits-service";

export type HomeRole = "admin" | "pm" | "member" | "leadership";

export type PortfolioCard = {
    id: string;
    name: string;
    clientName: string | null;
    health: Health;
    pmNames: string[];
    nextMilestone: { title: string; date: string } | null;
    redItems: number;
    /** Percent done against the baseline and percent planned by today (M04.05); null without a baseline. */
    progress: { actual: number | null; planned: number | null } | null;
    updatedAt: string;
    mine: boolean;
    status: string;
};

export type HomeView = {
    role: HomeRole;
    greeting: string;
    attention: AttentionItem[];
    attentionShown: number;
    checklist: { items: ChecklistItem[]; justCompleted: boolean } | null;
    portfolio: PortfolioCard[];
    chips: { label: string; text: string }[];
    projects: { id: string; name: string }[];
    clients: { id: string; name: string }[];
    summaries: Record<string, ProjectSummary>;
    /** Internal Leadership: escalations sent to clients in the last 7 days (M04.03, M13.03); null for other roles. */
    escalations: { id: string; projectId: string; projectName: string; message: string; sentAt: string; round: number }[] | null;
};

/** What the start box can say about a project without the Project Assistant (Spec B, M05.07). */
export type ProjectSummary = {
    status: string;
    dates: string | null;
    nextMilestone: { title: string; date: string } | null;
    setupLeft: number;
    teamSize: number;
    pmNames: string[];
    /** Open blockers the person can see (start box "What's blocked on X?", M04.01); null when the register can't be read. */
    blockers?: { id: string; title: string; waitingOn: string | null; openedAt: string }[] | null;
};

const PLAN_NEAR = 0.8;

/** Setup items from the Home read, worked out by the same rule as the project overview (M05.03). */
const setupLeft = (p: HomeProject) =>
    pendingSetup(
        setupItems(p.id, p.kind, {
            hasStart: Boolean(p.startDate),
            documents: p.documentCount,
            team: p.memberCount,
            clientPeople: p.clientPeople,
            hasBaseline: p.hasBaseline,
            marks: p.setupMarks,
            checkInsOn: p.checkInsOn,
        }),
    );

/**
 * Home (Spec A, M04): what needs this person today. Items whose data arrives with later modules
 * (escalations, blockers, check-ins, tasks) join the same list when those modules ship; the order and
 * snooze rules are already in place.
 */
export class HomeService {
    constructor(
        private readonly home: HomeRepository,
        private readonly people: PeopleRepository,
        private readonly clients: ClientRepository,
        private readonly limits: LimitsService,
        private readonly ai: AIService,
        /** Calculated health (Spec B M05.05); without it Home shows Not enough data. */
        private readonly health: Pick<HealthService, "forProjects"> | null = null,
        /** Spec C: red blockers, overdue register items and due work during leave join Needs your attention. */
        private readonly execution: {
            risks: Pick<RiskRepository, "mine">;
            availability: Pick<AvailabilityRepository, "leave">;
            plans: Pick<PlanRepository, "loadMany">;
            /** Spec C Part 2: missed check-ins, questions for the PM and stale tasks. */
            checkIns?: Pick<CheckInRepository, "recent" | "questions" | "activity" | "names">;
            /** Spec C Part 3: overloads and unowned work in the next 4 weeks. */
            capacity?: { attentionFor(company: CompanyRecord, led: { id: string; name: string }[]): Promise<AttentionItem[]> };
            /** Spec C Part 4: overdue action items and coordination gaps. */
            coordination?: { attentionFor(company: CompanyRecord, led: { id: string; name: string }[]): Promise<AttentionItem[]> };
            /** Spec D M13: escalations sent since a time, for Internal Leadership's Home. */
            escalations?(projectIds: string[], since: string): Promise<import("@/server/ports").EscalationRecord[]>;
            /** Spec C Part 5: deferred change requests whose revisit date has come (M11.03). */
            changes?: {
                deferredDue(
                    projectIds: string[],
                    today: string,
                ): Promise<{ id: string; projectId: string; number: number; title: string; deferUntil: string }[]>;
            };
        } | null = null,
    ) {}

    /** Items from execution (Spec C): computed on view, never stored. */
    private async executionItems(company: CompanyRecord, projects: HomeProject[], userId: string | null): Promise<AttentionItem[]> {
        if (!this.execution || !userId) return [];
        const out: AttentionItem[] = [];
        const today = todayIn(company.timezone ?? null);
        const byId = new Map(projects.map((p) => [p.id, p]));
        const led = projects.filter((p) => p.myRole === "pm" && p.status !== "closed");
        const [open, leave] = await Promise.all([
            this.execution.risks.mine(company.id),
            led.length ? this.execution.availability.leave(company.id, { from: today, to: addDaysIso(today, 30) }) : Promise.resolve([]),
        ]);
        const relevant = open.filter(
            (r) => byId.has(r.projectId) && (r.ownerId === userId || r.createdBy === userId || byId.get(r.projectId)!.myRole === "pm"),
        );
        const ci = this.execution.checkIns;
        const planIds = [
            ...new Set([...relevant.filter((r) => r.type === "blocker").map((r) => r.projectId), ...(leave.length || ci ? led.map((p) => p.id) : [])]),
        ];
        const plans: Map<string, PlanSnapshot> = planIds.length ? await this.execution.plans.loadMany(planIds) : new Map();
        // Type 2: red blockers on my projects, or that I own.
        for (const projectId of new Set(relevant.filter((r) => r.type === "blocker").map((r) => r.projectId))) {
            const p = byId.get(projectId)!;
            const assessed = RiskService.assess(
                relevant.filter((r) => r.projectId === projectId && r.type === "blocker"),
                plans.get(projectId) ?? { items: [], dependencies: [] },
                company.settings,
                today,
                readHealthSettings(p.healthSettings).redBlockerDays,
            );
            for (const b of assessed.filter((x) => x.red))
                out.push({
                    key: `red_blocker:${b.id}`,
                    type: "red_blocker",
                    title: b.title,
                    detail: `Blocked ${b.daysOpen} working day${b.daysOpen === 1 ? "" : "s"}${b.linked[0] ? `, holding up ${b.linked[0].title}` : ""}${b.delay?.onCriticalPath ? " on the critical path" : ""}.`,
                    projectId,
                    projectName: p.name,
                    since: b.openedAt,
                    action: { label: "Open", href: `/projects/${projectId}/risks?item=${b.id}` },
                    level: 2,
                });
            // Team Member version (M04.03): blockers I raised that are still open, before they turn red.
            if (p.myRole !== "pm")
                for (const b of assessed.filter((x) => !x.red && x.createdBy === userId))
                    out.push({
                        key: `blocker_mine:${b.id}`,
                        type: "blocker_new",
                        title: `Your blocker is still open: ${b.title}`,
                        detail:
                            b.waitingOn === "client" ? "Waiting on the client." : b.waitingOn === "teammate" ? "Waiting on a teammate." : "The PM can see it.",
                        projectId,
                        projectName: p.name,
                        since: b.openedAt,
                        action: { label: "Open", href: `/projects/${projectId}/risks?item=${b.id}` },
                        level: 1,
                    });
            // New blockers on projects I lead, before they turn red (a check-in blocker waiting on the client, J9).
            if (p.myRole === "pm")
                for (const b of assessed.filter((x) => !x.red && x.daysOpen <= 2 && x.status === "open"))
                    out.push({
                        key: `blocker_new:${b.id}`,
                        type: "blocker_new",
                        title: `New blocker: ${b.title}`,
                        detail:
                            `${b.linked[0] ? `On ${b.linked[0].title}. ` : ""}${b.waitingOn === "client" ? "Waiting on the client." : b.waitingOn === "teammate" ? "Waiting on a teammate." : ""}`.trim() ||
                            null,
                        projectId,
                        projectName: p.name,
                        since: b.openedAt,
                        action: { label: "Open", href: `/projects/${projectId}/risks?item=${b.id}` },
                        level: 1,
                    });
        }
        // Open items past their target date (M10.03).
        for (const r of relevant.filter((x) => x.targetDate && x.targetDate < today))
            out.push({
                key: `risk_overdue:${r.id}`,
                type: "risk_overdue",
                title: `${r.title} is past its target date`,
                detail: `Target was ${r.targetDate}.`,
                projectId: r.projectId,
                projectName: byId.get(r.projectId)!.name,
                since: r.targetDate!,
                action: { label: "Open", href: `/projects/${r.projectId}/risks?item=${r.id}` },
                level: 1,
            });
        // Due work during someone's leave, on projects I lead (M12.01).
        for (const e of leave) {
            for (const p of led) {
                const due = dueDuringLeave(e, plans.get(p.id)?.items ?? []);
                if (!due.length) continue;
                out.push({
                    key: `leave:${e.id}:${p.id}`,
                    type: "leave_due_work",
                    title: `${due.length} task${due.length > 1 ? "s are" : " is"} due while their owner is away ${leaveLabel(e)}`,
                    detail: due.map((d) => d.title).join(", "),
                    projectId: p.id,
                    projectName: p.name,
                    since: e.fromDate,
                    action: { label: "Reassign", href: `/projects/${p.id}/plan?item=${due[0].id}` },
                    level: due.length,
                });
            }
        }
        if (ci && led.length) out.push(...(await this.checkInItems(ci, company, led, plans, today).catch(() => [])));
        if (this.execution.changes && led.length) {
            const names = new Map(led.map((p) => [p.id, p.name]));
            for (const c of await this.execution.changes
                .deferredDue(
                    led.map((p) => p.id),
                    today,
                )
                .catch(() => []))
                out.push({
                    key: `change_deferred:${c.id}:${c.deferUntil}`,
                    type: "change_deferred",
                    title: `CR-${String(c.number).padStart(2, "0")} ${c.title} is due for another look`,
                    detail: `Deferred until ${c.deferUntil}`,
                    projectId: c.projectId,
                    projectName: names.get(c.projectId) ?? null,
                    since: c.deferUntil,
                    action: { label: "Open", href: `/projects/${c.projectId}/changes/${c.id}` },
                    level: 1,
                });
        }
        if (this.execution.coordination && led.length)
            out.push(
                ...(await this.execution.coordination
                    .attentionFor(
                        company,
                        led.map((p) => ({ id: p.id, name: p.name })),
                    )
                    .catch(() => [])),
            );
        if (this.execution.capacity && led.length)
            out.push(
                ...(await this.execution.capacity
                    .attentionFor(
                        company,
                        led.map((p) => ({ id: p.id, name: p.name })),
                    )
                    .catch(() => [])),
            );
        return out;
    }

    /** Missed check-ins two days running, questions in check-ins, and stale tasks, on projects I lead (M08.04, M08.06). */
    private async checkInItems(
        ci: NonNullable<NonNullable<HomeService["execution"]>["checkIns"]>,
        company: CompanyRecord,
        led: HomeProject[],
        plans: Map<string, PlanSnapshot>,
        today: string,
    ): Promise<AttentionItem[]> {
        const out: AttentionItem[] = [];
        const ids = led.map((p) => p.id);
        const byId = new Map(led.map((p) => [p.id, p]));
        const [recent, questions, activity] = await Promise.all([
            ci.recent(ids, addDays(today, -10)),
            ci.questions(ids, new Date(Date.now() - 7 * 86_400_000).toISOString()),
            ci.activity(ids),
        ]);
        const missed = missedTwice(recent);
        const names = await ci.names([...missed.map((m) => m.userId), ...questions.map((q) => q.userId)]);
        for (const m of missed)
            out.push({
                key: `checkins_missed:${m.projectId}:${m.userId}:${m.lastDay}`,
                type: "checkins_missed",
                title: `${names.get(m.userId) ?? "A teammate"} missed their check-in two days running`,
                detail: null,
                projectId: m.projectId,
                projectName: byId.get(m.projectId)!.name,
                since: m.lastDay,
                action: { label: "See check-ins", href: `/projects/${m.projectId}/progress?tab=check-ins` },
                level: 1,
            });
        for (const q of questions.filter((x) => !x.repliedAt))
            out.push({
                key: `checkin_question:${q.checkInId}:${q.projectId}`,
                type: "checkin_question",
                title: `${names.get(q.userId) ?? "A teammate"} asked: ${q.askPm.length > 90 ? `${q.askPm.slice(0, 90)}...` : q.askPm}`,
                detail: "From their check-in.",
                projectId: q.projectId,
                projectName: byId.get(q.projectId)!.name,
                since: q.askPmAt,
                action: { label: "See check-in", href: `/projects/${q.projectId}/progress?tab=check-ins` },
                level: 1,
            });
        for (const p of led) {
            const items = plans.get(p.id)?.items.filter((i) => i.review === null) ?? [];
            const flags = staleFor(items, activity, p.healthSettings, company.settings, today);
            if (!flags.length) continue;
            const titles = new Map(items.map((i) => [i.id, i.title]));
            out.push({
                key: `stale_tasks:${p.id}`,
                type: "stale_tasks",
                title: `${flags.length} task${flags.length > 1 ? "s have" : " has"} gone quiet`,
                detail:
                    flags
                        .slice(0, 3)
                        .map((f) => titles.get(f.itemId))
                        .join(", ") + (flags.length > 3 ? ` and ${flags.length - 3} more` : ""),
                projectId: p.id,
                projectName: p.name,
                since: today,
                action: { label: "Review", href: `/projects/${p.id}/plan?item=${flags[0].itemId}` },
                level: flags.length,
            });
        }
        return out;
    }

    /**
     * The start box (M04.01): the rules answer first, instantly and at no cost. Only a sentence they can't
     * place goes to AI, within 5 seconds, with nothing but the names of projects and clients the person can see.
     * AI unavailable or slow: the rules' answer stands (search). Nothing is created; actions open a screen to review.
     */
    async understand(user: { id: string }, company: CompanyRecord, raw: string, canCreate: boolean): Promise<{ intent: StartIntent; byAi: boolean }> {
        const text = String(raw ?? "")
            .trim()
            .slice(0, 500);
        const [projects, clients] = await Promise.all([this.home.projects(company.id), this.clients.list(company.id)]);
        const ctx = {
            projects: projects.map((p) => ({ id: p.id, name: p.name })),
            clients: clients.filter((c) => !c.archivedAt).map((c) => ({ id: c.id, name: c.name })),
            canCreate,
        };
        const ruled = understandStart(text, ctx);
        if (!needsAi(ruled, text)) return { intent: ruled, byAi: false };

        const answer = await this.ai.askJSON(
            {
                companyId: company.id,
                userId: user.id,
                feature: "home_start_box",
                // The same sentence twice in a row is one run.
                inputRef: createHash("sha256").update(text.toLowerCase()).digest("hex").slice(0, 16),
            },
            {
                system: START_BOX_SYSTEM,
                prompt: [
                    `Projects this person can see: ${ctx.projects.map((p) => p.name).join("; ") || "none"}`,
                    `Clients: ${ctx.clients.map((c) => c.name).join("; ") || "none"}`,
                    `They ${canCreate ? "can" : "cannot"} create projects.`,
                    `Request: ${text}`,
                ].join("\n"),
                maxTokens: 300,
                timeoutMs: 5000,
                schema: aiStartSchema,
            },
        );
        if (!answer.ok) return { intent: ruled.kind === "beyond" ? ruled : { kind: "search", text }, byAi: false };
        return { intent: fromAiStart(answer.data, ctx, text), byAi: true };
    }

    /** Needs attention for one project (M05.05): the same items as Home, this project only. Setup has its own card there. */
    async attentionFor(company: CompanyRecord, projectId: string, opts: { isPm: boolean; userId?: string }): Promise<AttentionItem[]> {
        const v = await this.view(company, { isPm: opts.isPm, canCreate: false, showChecklist: false, userId: opts.userId });
        return v.attention.filter((a) => a.projectId === projectId && a.type !== "setup");
    }

    async view(
        company: CompanyRecord,
        opts: {
            isPm: boolean;
            canCreate: boolean;
            showChecklist?: boolean;
            now?: Date;
            userId?: string;
            /** Today's check-in when it still waits for an answer (M04.03 Team Member version). */
            checkInDue?: { dayLabel: string; missed: boolean } | null;
        },
    ): Promise<HomeView> {
        const now = opts.now ?? new Date();
        const role: HomeRole = company.role === "member" ? (opts.isPm ? "pm" : "member") : company.role;
        const isAdmin = role === "admin";
        const [projects, snoozes, facts, directory, usage, clients] = await Promise.all([
            this.home.projects(company.id),
            this.home.snoozes(company.id),
            role === "admin" || role === "pm" ? this.home.checklist(company.id) : Promise.resolve(null),
            isAdmin ? this.people.directory(company.id) : Promise.resolve(null),
            isAdmin ? this.limits.summary(company.id) : Promise.resolve(null),
            this.clients.list(company.id),
        ]);

        const items: AttentionItem[] = [];
        // Type 8: outstanding setup items, on projects this person leads.
        for (const p of projects.filter((x) => x.myRole === "pm" && x.status !== "closed")) {
            const left = setupLeft(p);
            if (left.length === 0) continue;
            items.push({
                key: `setup:${p.id}`,
                type: "setup",
                title: left.length === 1 ? left[0].title : `${left.length} setup items left`,
                detail: left.length === 1 ? left[0].description : left.map((i) => i.title).join(", "),
                projectId: p.id,
                projectName: p.name,
                since: p.updatedAt,
                action: { label: "Complete", href: `/projects/${p.id}` },
                level: left.length,
            });
        }
        // Type 9: join requests, Admins only.
        for (const r of directory?.requests.filter((x) => x.status === "pending") ?? []) {
            items.push({
                key: `join:${r.id}`,
                type: "join_request",
                title: `${r.name ?? r.email} asked to join`,
                detail: r.name ? r.email : null,
                projectId: null,
                projectName: null,
                since: r.createdAt,
                action: { label: "Review", href: "/people" },
                level: 1,
            });
        }
        // Type 10: plan limit near or reached, Admins only.
        for (const u of usage?.items ?? []) {
            if (u.limit === null || u.limit <= 0 || u.key === "file_size_mb" || u.used < u.limit * PLAN_NEAR) continue;
            const labels = LIMIT_LABELS[u.key as LimitKey];
            const reached = u.used >= u.limit;
            items.push({
                key: `limit:${u.key}`,
                type: "plan_limit",
                title: reached
                    ? `Your ${usage!.planName} plan's ${labels?.many ?? u.key} limit is reached`
                    : `Close to your ${usage!.planName} plan's ${labels?.many ?? u.key} limit`,
                detail: `${Number(u.used.toFixed(2))} of ${u.limit} used.`,
                projectId: null,
                projectName: null,
                since: now.toISOString(),
                action: { label: "View usage", href: "/settings?tab=plan" },
                level: reached ? 2 : 1,
            });
        }
        const openRisks = this.execution ? await this.execution.risks.mine(company.id).catch(() => null) : null;
        const open = projects.filter((p) => p.status !== "closed");
        const baselined = open.filter((p) => p.hasBaseline);
        const computed = this.health && baselined.length ? await this.health.forProjects(baselined, company).catch(() => null) : null;
        items.push(...(await this.executionItems(company, projects, opts.userId ?? null).catch(() => [])));
        if (opts.checkInDue)
            items.push({
                key: `checkin_due:${opts.checkInDue.dayLabel}`,
                type: "checkin_due",
                title: opts.checkInDue.missed
                    ? `Your check-in for ${opts.checkInDue.dayLabel} was missed`
                    : `Your check-in for ${opts.checkInDue.dayLabel} is waiting`,
                detail: opts.checkInDue.missed ? "You can still answer it." : "It takes under 2 minutes.",
                projectId: null,
                projectName: null,
                since: now.toISOString(),
                action: { label: "Answer check-in", href: "/check-in" },
                level: opts.checkInDue.missed ? 2 : 1,
            });
        // Internal Leadership (M04.03): projects off track or at risk, and missed milestones, across the portfolio.
        if (role === "leadership")
            for (const p of open) {
                const h = computed?.get(p.id);
                if (!h) continue;
                if (h.level === "off_track" || h.level === "at_risk")
                    items.push({
                        key: `project_health:${p.id}`,
                        type: "project_health",
                        title: `${p.name} is ${h.level === "off_track" ? "off track" : "at risk"}`,
                        detail: h.reasons[0]?.text ?? null,
                        projectId: p.id,
                        projectName: p.name,
                        since: p.updatedAt,
                        action: { label: "Open", href: `/projects/${p.id}` },
                        level: h.level === "off_track" ? 2 : 1,
                    });
                for (const m of h.nextMilestones.filter((x) => x.state === "late"))
                    items.push({
                        key: `milestone_missed:${m.id}`,
                        type: "milestone_missed",
                        title: `Milestone missed: ${m.title}`,
                        detail: `Was due ${m.date}${m.baselineDate && m.baselineDate !== m.date ? `, agreed for ${m.baselineDate}` : ""}.`,
                        projectId: p.id,
                        projectName: p.name,
                        since: m.date,
                        action: { label: "Open the plan", href: `/projects/${p.id}/plan?item=${m.id}` },
                        level: 2,
                    });
            }
        const attention = arrangeAttention(items, snoozes, now);
        const names = new Map(projects.map((p) => [p.id, p.name]));
        const escalations =
            role === "leadership" && this.execution?.escalations
                ? (
                      await this.execution
                          .escalations(
                              open.map((p) => p.id),
                              new Date(now.getTime() - 7 * 86_400_000).toISOString(),
                          )
                          .catch(() => [])
                  )
                      .filter((e) => e.kind === "client")
                      .map((e) => ({
                          id: e.id,
                          projectId: e.projectId,
                          projectName: names.get(e.projectId) ?? "",
                          message: e.message,
                          sentAt: e.sentAt,
                          round: e.round,
                      }))
                : null;

        // Getting started (M04.02): per person; hidden, done and seen, or shown again from the Help menu.
        let checklist: HomeView["checklist"] = null;
        if (facts) {
            const firstPm = projects.find((p) => p.myRole === "pm" || isAdmin);
            const checkInsOn = WorkspaceConfig.fromStored(company.settings).checkIns.enabled || projects.some((p) => p.checkInsOn);
            const list = checklistFor(role, { ...facts, checkInsOn }, firstPm?.id ?? null);
            if (list) {
                const allDone = list.every((i) => i.done);
                if (opts.showChecklist) {
                    if (facts.hidden) await this.home.setState(company.id, { checklistHidden: false });
                    checklist = { items: list, justCompleted: false };
                } else if (allDone && !facts.doneSeen) {
                    // "You're all set" shows once, then the card is gone.
                    await this.home.setState(company.id, { checklistDoneSeen: true });
                    checklist = { items: list, justCompleted: true };
                } else if (!facts.hidden && !allDone) {
                    checklist = { items: list, justCompleted: false };
                }
            }
        }

        const portfolio = sortWorstFirst(
            open.map((p) => ({
                id: p.id,
                name: p.name,
                clientName: p.clientName,
                health: healthOf(p, computed?.get(p.id)?.level ?? null),
                pmNames: p.pmNames,
                nextMilestone: p.nextMilestone,
                redItems: computed?.get(p.id)?.redItems ?? 0,
                progress: computed?.get(p.id) ? { actual: computed.get(p.id)!.progress.actual, planned: computed.get(p.id)!.progress.planned } : null,
                updatedAt: p.updatedAt,
                mine: p.myRole === "pm" || p.myRole === "member",
                status: p.status,
            })),
        );

        const summaries = Object.fromEntries(
            projects.map((p) => [
                p.id,
                {
                    status: p.status,
                    dates: p.startDate || p.endDate ? `${p.startDate ?? "?"} to ${p.endDate ?? "?"}` : null,
                    nextMilestone: p.nextMilestone,
                    setupLeft: setupLeft(p).length,
                    teamSize: p.memberCount,
                    pmNames: p.pmNames,
                    blockers: openRisks
                        ? openRisks
                              .filter((r) => r.projectId === p.id && r.type === "blocker")
                              .map((r) => ({ id: r.id, title: r.title, waitingOn: r.waitingOn, openedAt: r.openedAt }))
                        : null,
                },
            ]),
        );

        return {
            role,
            greeting: greetingLine(attention),
            attention,
            attentionShown: ATTENTION_SHOWN,
            checklist,
            portfolio,
            chips: startChips({
                canCreate: opts.canCreate,
                canInvite: isAdmin || role === "pm",
                projects: projects
                    .filter((p) => p.status !== "closed")
                    .map((p) => ({ id: p.id, name: p.name, hasBaseline: p.hasBaseline, isPm: p.myRole === "pm" })),
            }),
            projects: projects.map((p) => ({ id: p.id, name: p.name })),
            clients: clients.filter((c) => !c.archivedAt).map((c) => ({ id: c.id, name: c.name })),
            summaries,
            escalations,
        };
    }

    /** Snooze until tomorrow starts in the person's time zone, or dismiss a suggestion (M04.03). */
    async snooze(company: CompanyRecord, key: string, level: number, dismiss: boolean, now = new Date()): Promise<Result<{ until: string | null }>> {
        if (!/^[a-z_]+:[A-Za-z0-9_-]{1,80}$/.test(key)) return fail("invalid", "We couldn't find that item. Refresh and try again.");
        const type = key.split(":")[0];
        if (dismiss && !DISMISSIBLE.has(type as never)) return fail("not_dismissible", "This item can be snoozed until tomorrow, not dismissed.");
        const zone = currentZoneName((await this.home.myTimezone()) ?? company.timezone ?? "UTC");
        const until = dismiss ? null : startOfNextDay(zone, now);
        const saved = await this.home.snooze(company.id, key, until, dismiss, Math.max(1, Math.floor(level) || 1));
        return saved.ok ? ok({ until: until?.toISOString() ?? null }) : saved;
    }

    hideChecklist(companyId: string) {
        return this.home.setState(companyId, { checklistHidden: true });
    }

    /** Admins open Settings: Review workspace settings ticks itself. */
    settingsReviewed(companyId: string) {
        return this.home.setState(companyId, { settingsReviewed: true });
    }
}

const addDaysIso = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
