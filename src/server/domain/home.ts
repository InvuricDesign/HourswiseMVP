import { z } from "zod";

/** Home (Spec A, M04): the rules that need no database. */

export type HomeProject = {
    id: string;
    name: string;
    kind: "client" | "internal";
    status: string;
    clientName: string | null;
    clientOrgId: string | null;
    startDate: string | null;
    endDate: string | null;
    updatedAt: string;
    myRole: "pm" | "member" | "client" | null;
    pmNames: string[];
    memberCount: number;
    contactCount: number;
    documentCount: number;
    hasScope: boolean;
    hasBaseline: boolean;
    nextMilestone: { title: string; date: string } | null;
    /** Client users on the project or invited to it (setup item, M05.03). */
    clientPeople: number;
    setupMarks: { no_documents?: boolean; no_checkins?: boolean };
    healthSettings?: unknown;
    /** Check-ins on for the project (setup item, M05.03). */
    checkInsOn?: boolean;
};

/* ------------------------------------ Health ------------------------------------ */

export type Health = "off_track" | "at_risk" | "on_track" | "no_data";

/**
 * How health is worked out is Spec B (M05.05); Home only displays it. Until then, and always without an
 * approved baseline, a project shows Not enough data, never On track (M04.05).
 */
export const healthOf = (p: Pick<HomeProject, "hasBaseline">, computed?: Health | null): Health => (p.hasBaseline && computed ? computed : "no_data");

const HEALTH_RANK: Record<Health, number> = { off_track: 0, at_risk: 1, no_data: 2, on_track: 3 };

/** Worst first; ties by the most recently updated (M04.05). */
export function sortWorstFirst<T extends { health: Health; updatedAt: string }>(cards: T[]): T[] {
    return [...cards].sort((a, b) => HEALTH_RANK[a.health] - HEALTH_RANK[b.health] || b.updatedAt.localeCompare(a.updatedAt));
}

/* ------------------------------- Needs your attention ------------------------------- */

/** M04.03 item types, in the order they are listed. */
export const ATTENTION_TYPES = [
    "escalation",
    "project_health",
    "milestone_missed",
    "red_blocker",
    "blocker_new",
    "request_rejected",
    "client_action_overdue",
    "client_waiting",
    "checkins_missed",
    "checkin_question",
    "checkin_due",
    "action_overdue",
    "change_deferred",
    "coordination_gap",
    "stale_tasks",
    "unassigned",
    "overload",
    "leave_due_work",
    "risk_overdue",
    "setup",
    "join_request",
    "plan_limit",
] as const;
export type AttentionType = (typeof ATTENTION_TYPES)[number];

/** Only suggestions can be dismissed; everything can be snoozed until tomorrow (M04.03). */
export const DISMISSIBLE: ReadonlySet<AttentionType> = new Set(["escalation", "stale_tasks", "checkin_question", "coordination_gap"]);

export type AttentionItem = {
    /** Stable per situation, so a snooze sticks to it. */
    key: string;
    type: AttentionType;
    title: string;
    detail: string | null;
    projectId: string | null;
    projectName: string | null;
    /** When it started waiting, for "waiting 3 days" and the order within a type. */
    since: string;
    action: { label: string; href: string };
    /** Higher is worse. An item snoozed or dismissed at a lower level comes back (a blocker turning red). */
    level: number;
};

export type Snooze = { key: string; snoozedUntil: string | null; dismissedAt: string | null; level: number };

/** Hide snoozed and dismissed items unless they got worse, then order by type and how long they have waited. */
export function arrangeAttention(items: AttentionItem[], snoozes: Snooze[], now = new Date()): AttentionItem[] {
    const byKey = new Map(snoozes.map((s) => [s.key, s]));
    const order = new Map(ATTENTION_TYPES.map((t, i) => [t, i]));
    return items
        .filter((item) => {
            const s = byKey.get(item.key);
            if (!s || item.level > s.level) return true;
            if (s.dismissedAt) return false;
            return !(s.snoozedUntil && new Date(s.snoozedUntil) > now);
        })
        .sort((a, b) => order.get(a.type)! - order.get(b.type)! || a.since.localeCompare(b.since));
}

/** At most 7 show on Home; "Show all 12" opens the rest (M04.03). */
export const ATTENTION_SHOWN = 7;

/** The start of tomorrow in the person's time zone, as a UTC instant: when a snoozed item returns. */
export function startOfNextDay(timeZone: string, now = new Date()): Date {
    // What the wall clock in that zone reads at a given instant, written as if it were UTC.
    const wall = (instant: number) => {
        const f = new Intl.DateTimeFormat("en-CA", {
            timeZone,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hourCycle: "h23",
        });
        const p = Object.fromEntries(f.formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
        return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    };
    const today = new Date(wall(now.getTime()));
    const midnight = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1);
    // Subtract the zone's offset; take the offset again at the result in case it changed overnight (daylight saving).
    const first = midnight - (wall(now.getTime()) - Math.floor(now.getTime() / 1000) * 1000);
    return new Date(midnight - (wall(first) - first));
}

export const waitingFor = (since: string, now = new Date()) => {
    const days = Math.floor((now.getTime() - new Date(since).getTime()) / 86400000);
    return days <= 0 ? "Today" : days === 1 ? "Waiting 1 day" : `Waiting ${days} days`;
};

/** "3 things need you today across 2 projects" (M04.01). */
export function greetingLine(items: Pick<AttentionItem, "projectId">[]) {
    if (items.length === 0) return "Nothing needs you right now.";
    const projects = new Set(items.map((i) => i.projectId).filter(Boolean)).size;
    const things = items.length === 1 ? "1 thing needs you today" : `${items.length} things need you today`;
    return projects > 1 ? `${things} across ${projects} projects.` : projects === 1 ? `${things} on 1 project.` : `${things}.`;
}

/* --------------------------------- Getting started --------------------------------- */

export type ChecklistFacts = {
    hasProject: boolean;
    planApproved: boolean;
    teamInvited: boolean;
    clientInvited: boolean;
    /** Daily check-ins arrive with Spec C (M08); until then this item stays open. */
    checkInsOn: boolean;
    settingsReviewed: boolean;
};

export type ChecklistItem = { id: string; title: string; description: string; done: boolean; href: string; action: string };

/** M04.02: five items in order, a sixth for Admins. Team Members and Internal Leadership never see it. */
export function checklistFor(role: "admin" | "pm" | "member" | "leadership", facts: ChecklistFacts, firstProjectId: string | null): ChecklistItem[] | null {
    if (role === "member" || role === "leadership") return null;
    const items: ChecklistItem[] = [
        {
            id: "project",
            title: "Create your first project",
            description: "Upload an SOW or set it up manually.",
            done: facts.hasProject,
            href: "/projects/new",
            action: "Create project",
        },
        {
            id: "plan",
            title: "Draft and approve the plan",
            description: "Phases, milestones and tasks, approved as the baseline.",
            done: facts.planApproved,
            href: firstProjectId ? `/projects/${firstProjectId}/plan` : "/projects/new",
            action: "Open plan",
        },
        {
            id: "team",
            title: "Invite your team",
            description: "They answer check-ins from a link.",
            done: facts.teamInvited,
            href: "/people?invite=1",
            action: "Invite",
        },
        {
            id: "client",
            title: "Add your client and invite them to the portal",
            description: "They see status and what you need from them.",
            done: facts.clientInvited,
            href: "/clients",
            action: "Open clients",
        },
        {
            id: "checkins",
            title: "Turn on daily check-ins",
            description: "A short daily update from each Team Member.",
            done: facts.checkInsOn,
            href: firstProjectId ? `/projects/${firstProjectId}` : "/settings?tab=check-ins",
            action: "Set up",
        },
    ];
    if (role === "admin") {
        items.push({
            id: "settings",
            title: "Review workspace settings",
            description: "Working days, holidays, AI and defaults.",
            done: facts.settingsReviewed,
            href: "/settings",
            action: "Review",
        });
    }
    return items;
}

/* ---------------------------------- The start box ---------------------------------- */

export type Named = { id: string; name: string };

export type StartIntent =
    | { kind: "create"; name: string; clientName: string | null }
    | { kind: "open"; project: Named }
    | { kind: "question"; topic: "blocked" | "summary" | "due" | "plan"; project: Named }
    | { kind: "choose"; topic: "blocked" | "summary" | "due" | "plan" | "open"; projects: Named[] }
    | { kind: "invite"; emails: string }
    | { kind: "no_create" }
    | { kind: "unknown_project" }
    | { kind: "beyond" }
    | { kind: "search"; text: string };

const norm = (s: string) =>
    s
        .toLowerCase()
        .replace(/[’']/g, "")
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .replace(/\s+/g, " ")
        .trim();

const ABOUT_HOURSWISE =
    /\b(project|projects|plan|plans|task|tasks|client|clients|blocker|blocked|check ?in|check ?ins|report|reports|invite|team|milestone|milestones|due|deadline|status|summar|people|baseline|risk|scope)/;

/** Projects whose name the text mentions; a full name beats a partial one. */
function mentioned(text: string, projects: Named[]): Named[] {
    const t = ` ${norm(text)} `;
    const full = projects.filter((p) => t.includes(` ${norm(p.name)} `));
    if (full.length) {
        // "Flick Connect" mentioned: don't also offer "Flick".
        const longest = Math.max(...full.map((p) => norm(p.name).length));
        return full.filter((p) => norm(p.name).length === longest || !full.some((q) => q !== p && norm(q.name).includes(norm(p.name))));
    }
    // A distinctive first word ("Flick") that starts several project names.
    const words = new Set(
        norm(text)
            .split(" ")
            .filter((w) => w.length >= 4),
    );
    return projects.filter((p) => words.has(norm(p.name).split(" ")[0]));
}

/** The words after "on", "for", "about" or "in" in a question: the project the person named. */
const namedAfter = (text: string) => {
    const m = norm(text).match(/\b(?:on|for|about|in|of)\s+(?:the\s+)?(.+?)(?:\s+project)?$/);
    return m?.[1]?.trim() ?? null;
};

/**
 * What the person typed in the start box (M04.01), worked out without AI: typed text never uses AI
 * (decision of 4 Dec 2026). It only knows projects the person can see; nothing about others is revealed.
 */
export function understandStart(raw: string, ctx: { projects: Named[]; clients: Named[]; canCreate: boolean }): StartIntent {
    const text = raw.trim().slice(0, 500);
    const t = norm(text);
    if (!t) return { kind: "search", text: "" };

    // Start an action: "create a project for Flick website redesign", "new project Moonglow catalogue".
    const create = t.match(
        /^(?:please\s+)?(?:create|new|start|set up|setup|make|add)\s+(?:a\s+)?(?:new\s+)?(?:client\s+|internal\s+)?project\b\s*(?:for|called|named|about|:)?\s*(.*)$/,
    );
    if (create && !ctx.canCreate) return { kind: "no_create" };
    if (create) {
        const rest = text.slice(text.length - create[1].length).trim() || create[1];
        const client = [...ctx.clients].sort((a, b) => b.name.length - a.name.length).find((c) => norm(rest).startsWith(norm(c.name)));
        return { kind: "create", name: rest.slice(0, 160), clientName: client?.name ?? null };
    }

    const invite = t.match(/^invite\s+(.+)$/);
    if (invite && ctx.canCreate) return { kind: "invite", emails: text.replace(/^invite\s+/i, "") };

    const topic: "blocked" | "summary" | "due" | "plan" | null = /\b(blocked|blocker|blockers|stuck|waiting)\b/.test(t)
        ? "blocked"
        : /\b(summar\w*|status|update|how is|hows|how are)\b/.test(t)
          ? "summary"
          : /\b(due|deadline|this week|next milestone|milestone)\b/.test(t)
            ? "due"
            : /\b(draft|plan)\b/.test(t)
              ? "plan"
              : null;

    const found = mentioned(text, ctx.projects);
    if (found.length > 1) return { kind: "choose", topic: topic ?? "open", projects: found.slice(0, 3) };
    if (found.length === 1) return topic ? { kind: "question", topic, project: found[0] } : { kind: "open", project: found[0] };

    // A question about a project by name, but none the person can see has that name.
    if (topic && namedAfter(text)) return { kind: "unknown_project" };
    if (!ABOUT_HOURSWISE.test(t) && t.split(" ").length >= 3) return { kind: "beyond" };
    return { kind: "search", text };
}

/** Suggestion chips under the start box, from the person's state (M04.01). */
export function startChips(ctx: { canCreate: boolean; canInvite: boolean; projects: (Named & { hasBaseline?: boolean; isPm?: boolean })[] }) {
    const chips: { label: string; text: string }[] = [];
    if (ctx.projects.length === 0) {
        if (ctx.canCreate) chips.push({ label: "Create a project", text: "Create a project" });
        if (ctx.canInvite) chips.push({ label: "Invite your team", text: "invite" });
        return chips;
    }
    if (ctx.canCreate) chips.push({ label: "Create a project", text: "Create a project" });
    const needsPlan = ctx.projects.find((p) => p.isPm && !p.hasBaseline);
    if (needsPlan && ctx.canCreate) chips.push({ label: `Draft a plan for ${needsPlan.name}`, text: `Draft a plan for ${needsPlan.name}` });
    const first = ctx.projects[0];
    chips.push({ label: `What's blocked on ${first.name}?`, text: `What's blocked on ${first.name}?` });
    chips.push({ label: `Summarise ${first.name}`, text: `Summarise ${first.name}` });
    return chips.slice(0, 4);
}

/* ------------------------------ AI on top of the rules ------------------------------ */

/**
 * AI only helps where the rules can't place a sentence (decision of 8 Dec 2026: AI on top, to make things
 * faster). A short search word or a clear request never calls AI.
 */
export const needsAi = (intent: StartIntent, text: string) => {
    const words = text.trim().split(/\s+/).length;
    // A long sentence that merely contains a project name asks something the rules didn't catch.
    return intent.kind === "beyond" || (intent.kind === "search" && words >= 3) || (intent.kind === "open" && words >= 5);
};

/** What the AI may answer: a kind and names, never data. */
export const aiStartSchema = z.object({
    kind: z.enum(["create", "open", "question", "invite", "beyond", "unclear"]),
    topic: z.enum(["blocked", "summary", "due", "plan"]).nullable().optional(),
    projects: z.array(z.string().max(200)).max(5).optional().default([]),
    name: z.string().max(160).nullable().optional(),
    client: z.string().max(160).nullable().optional(),
});
export type AiStart = z.infer<typeof aiStartSchema>;

/**
 * Turn the AI's answer into an intent, trusting only names the person can see: a project the AI names that
 * isn't on their list becomes "I can't see a project called that"; it can never reveal or invent one.
 */
export function fromAiStart(ai: AiStart, ctx: { projects: Named[]; clients: Named[]; canCreate: boolean }, text: string): StartIntent {
    const byName = new Map(ctx.projects.map((p) => [norm(p.name), p] as const));
    const named = (ai.projects ?? []).map((n) => byName.get(norm(n)));
    const known = named.filter((p): p is Named => Boolean(p));
    const unknown = named.length > known.length;
    switch (ai.kind) {
        case "create": {
            if (!ctx.canCreate) return { kind: "no_create" };
            const name = (ai.name ?? "").trim();
            if (!name) return { kind: "search", text };
            const client = ai.client ? ctx.clients.find((c) => norm(c.name) === norm(ai.client!)) : undefined;
            return { kind: "create", name: name.slice(0, 160), clientName: client?.name ?? (ai.client?.trim() || null) };
        }
        case "open":
        case "question": {
            if (unknown && known.length === 0) return { kind: "unknown_project" };
            const topic = ai.kind === "question" ? (ai.topic ?? "summary") : null;
            if (known.length > 1) return { kind: "choose", topic: topic ?? "open", projects: known.slice(0, 3) };
            if (known.length === 1) return topic ? { kind: "question", topic, project: known[0] } : { kind: "open", project: known[0] };
            return { kind: "search", text };
        }
        case "invite":
            return ctx.canCreate ? { kind: "invite", emails: "" } : { kind: "search", text };
        case "beyond":
            return { kind: "beyond" };
        default:
            return known.length > 1 ? { kind: "choose", topic: "open", projects: known.slice(0, 3) } : { kind: "search", text };
    }
}

export const START_BOX_SYSTEM = `You read one request typed into the start box of Hourswise, a project management app, and classify it.
Answer only with JSON: {"kind": "create" | "open" | "question" | "invite" | "beyond" | "unclear", "topic": "blocked" | "summary" | "due" | "plan" | null, "projects": [names], "name": string | null, "client": string | null}.
- create: they want to start a new project. "name" is the project name in their words; "client" is the client if one is named.
- open: they want to go to a project. question: they ask about a project; "topic" is blocked (blockers, stuck, waiting), summary (status, how it is going), due (deadlines, milestones, this week) or plan (draft or change the plan).
- invite: they want to invite people. beyond: the request has nothing to do with running projects in Hourswise.
- unclear: you can't tell.
- "projects" lists project names exactly as written in the list you are given. If they name a project that is not in the list, put their words in "projects" anyway; never guess a different project.
Never add anything else.`;
