import { z } from "zod";
import type { ClientKind, Question, SubjectType } from "@/server/domain/client-action";
import { type PlanDependency, type PlanItem, WorkCalendar, toDay } from "@/server/domain/plan";

/**
 * Team coordination (Spec C M09.01, M09.02, M09.04, M09.05): the rules that need no database.
 * Coordination gaps are rule based in the MVP; AI only extracts actions and decisions from meeting notes.
 */

/* ------------------------------------ Log and actions ------------------------------------ */

export type Attendee = { userId: string | null; name: string };

export type LogEntry = {
    id: string;
    projectId: string;
    kind: "meeting" | "decision";
    meetingId: string | null;
    title: string;
    occurredOn: string;
    attendees: Attendee[];
    notes: string | null;
    decidedBy: string | null;
    decidedByUserId: string | null;
    context: string | null;
    sourceDocumentId: string | null;
    sourceLink: string | null;
    clientVisible: boolean;
    origin: "manual" | "apply_now" | "meeting_notes";
    createdBy: string | null;
    createdAt: string;
    updatedAt: string;
    links: { planItemIds: string[]; riskIds: string[]; documentIds: string[]; changeRequestIds?: string[] };
};

export const ACTION_STATUSES = ["open", "waiting", "done", "cancelled"] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];
export const ACTION_STATUS_LABELS: Record<ActionStatus, string> = { open: "Open", waiting: "Waiting for confirmation", done: "Done", cancelled: "Cancelled" };

export type ActionItem = {
    id: string;
    projectId: string;
    title: string;
    ownerId: string | null;
    ownerName: string | null;
    dueDate: string | null;
    status: ActionStatus;
    source: "manual" | "meeting" | "task" | "risk" | "check_in" | "next_step" | "gaps" | "change_request" | "baseline" | "sign_off" | "closure";
    logEntryId: string | null;
    planItemId: string | null;
    riskId: string | null;
    sourceQuote: string | null;
    completedAt: string | null;
    createdBy: string | null;
    createdAt: string;
    /** Spec D M14: what kind of action it is (client actions); internal actions are "task". */
    kind?: ClientKind;
    details?: string | null;
    questions?: Question[];
    answers?: string[] | null;
    subjectType?: SubjectType | null;
    subjectId?: string | null;
    subjectVersion?: number | null;
    summary?: string | null;
    response?: "approved" | "acknowledged" | "rejected" | null;
    responseReason?: string | null;
    respondedBy?: string | null;
    respondedAt?: string | null;
    sharedLink?: string | null;
    clientNote?: string | null;
    documentIds?: string[];
    submittedAt?: string | null;
    confirmedAt?: string | null;
    /** Escalation (Spec D M13.03): last sent and how many times. */
    escalatedAt?: string | null;
    escalationRound?: number;
    /** A note from the client after an escalation ("Following up today"). */
    clientFollowUp?: string | null;
    clientFollowUpAt?: string | null;
    /** Owned by a client user: a client action in their portal (kept by the database). */
    forClient?: boolean;
};

export function checkEntry(e: { kind: string; title: string; occurredOn: string; notes?: string | null; sourceLink?: string | null }): string | null {
    if (!e.title.trim()) return e.kind === "decision" ? "Say what was decided." : "Give the meeting a title.";
    if (e.title.length > 200) return "Keep the title under 200 characters.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.occurredOn)) return "Pick the date.";
    if ((e.notes ?? "").length > 50000) return "The notes are too long. Keep them under 50,000 characters.";
    const link = e.sourceLink?.trim();
    if (link && !/^\/[^/\\]/.test(link) && !/^https?:\/\//i.test(link)) return "Use a full web address (https://...) for the source.";
    return null;
}

/** Search the log (M09.01): every word must appear in the entry's title, notes, decision maker or context. */
export function matchesSearch(e: Pick<LogEntry, "title" | "notes" | "decidedBy" | "context">, query: string): boolean {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const hay = [e.title, e.notes, e.decidedBy, e.context].filter(Boolean).join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
}

/* ------------------------------------ Meeting notes (M09.02, AI) ------------------------------------ */

export const extractionSchema = z.object({
    actions: z
        .array(
            z.object({
                title: z.string().min(1).max(300),
                owner: z.string().max(200).nullable().default(null),
                due: z.string().nullable().default(null),
                quote: z.string().min(1).max(1000),
            }),
        )
        .max(40)
        .default([]),
    decisions: z
        .array(z.object({ text: z.string().min(1).max(500), quote: z.string().min(1).max(1000) }))
        .max(30)
        .default([]),
});
export type Extraction = z.infer<typeof extractionSchema>;

export type SuggestedAction = { title: string; ownerId: string | null; ownerName: string | null; dueDate: string | null; quote: string };
export type SuggestedDecision = { text: string; quote: string };

const squash = (s: string) =>
    s
        .toLowerCase()
        .replace(/[‘’“”"'`]/g, "")
        .replace(/\s+/g, " ")
        .trim();

/** Owners are matched to project members by name: full name, then a first name only one member has. Unknown names stay as text. */
export function matchOwner(name: string | null, members: readonly { userId: string; name: string }[]): string | null {
    const n = name?.trim().toLowerCase();
    if (!n) return null;
    const full = members.filter((m) => m.name.trim().toLowerCase() === n);
    if (full.length === 1) return full[0].userId;
    const first = members.filter((m) => m.name.trim().toLowerCase().split(/\s+/)[0] === n.split(/\s+/)[0]);
    return first.length === 1 ? first[0].userId : null;
}

/**
 * Checks what AI found against the notes: an item whose quote isn't in the notes is dropped (it would be invented),
 * a due date must be a real date, and owners are matched to members by name.
 */
export function checkExtraction(
    raw: Extraction,
    notes: string,
    members: readonly { userId: string; name: string }[],
): { actions: SuggestedAction[]; decisions: SuggestedDecision[]; dropped: number } {
    const text = squash(notes);
    let dropped = 0;
    const quoted = (q: string) => {
        const ok = text.includes(squash(q));
        if (!ok) dropped++;
        return ok;
    };
    const actions = raw.actions
        .filter((a) => quoted(a.quote))
        .map((a) => {
            const ownerId = matchOwner(a.owner, members);
            const due = a.due && /^\d{4}-\d{2}-\d{2}$/.test(a.due) && !Number.isNaN(Date.parse(`${a.due}T00:00:00Z`)) ? a.due : null;
            return {
                title: a.title.trim(),
                ownerId,
                ownerName: ownerId ? (members.find((m) => m.userId === ownerId)?.name ?? null) : a.owner?.trim() || null,
                dueDate: due,
                quote: a.quote.trim(),
            };
        });
    const decisions = raw.decisions.filter((d) => quoted(d.quote)).map((d) => ({ text: d.text.trim(), quote: d.quote.trim() }));
    return { actions, decisions, dropped };
}

/* ------------------------------------ Priority Board (M09.04) ------------------------------------ */

export const BOARD_COLUMNS = ["now", "next", "later"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];
export const BOARD_LABELS: Record<BoardColumn, string> = { now: "Now", next: "Next", later: "Later" };

export type Placement = { itemKind: "task" | "action"; itemId: string; column: BoardColumn; rank: number };

export type BoardCard = {
    kind: "task" | "action";
    id: string;
    projectId: string;
    title: string;
    ownerId: string | null;
    ownerName: string | null;
    dueDate: string | null;
    status: string;
    overdue: boolean;
    blocked: boolean;
    critical: boolean;
    /** The PM put it here; the rules don't move it. */
    placed: boolean;
    column: BoardColumn;
};

/**
 * Where each card goes (M09.04). The PM's placement wins (and is marked Overdue if it turns overdue). Otherwise:
 * overdue, blocked work others wait on, and critical path work in Now; due within 5 working days in Next; the rest Later.
 * Within a column, the PM's cards in their order come first, then the rest by due date.
 */
export function arrangeBoard(input: {
    tasks: readonly Pick<PlanItem, "id" | "title" | "type" | "status" | "ownerId" | "endDate" | "review">[];
    dependencies: readonly Pick<PlanDependency, "predecessorId" | "successorId">[];
    critical: ReadonlySet<string>;
    actions: readonly Pick<ActionItem, "id" | "title" | "status" | "ownerId" | "ownerName" | "dueDate">[];
    placements: readonly Placement[];
    names: ReadonlyMap<string, string>;
    projectId: string;
    today: string;
    cal: WorkCalendar;
}): Record<BoardColumn, BoardCard[]> {
    const placed = new Map(input.placements.map((p) => [`${p.itemKind}:${p.itemId}`, p]));
    const hasDependents = new Set(input.dependencies.map((d) => d.predecessorId));
    let horizon = toDay(input.today);
    for (let n = 0; n < 5;) {
        horizon++;
        if (input.cal.isWorkingDay(horizon)) n++;
    }
    const auto = (c: { overdue: boolean; blocked: boolean; withDependents: boolean; critical: boolean; due: string | null }): BoardColumn =>
        c.overdue || (c.blocked && c.withDependents) || c.critical ? "now" : c.due && toDay(c.due) <= horizon ? "next" : "later";
    const cards: (BoardCard & { rank: number | null })[] = [];
    for (const t of input.tasks) {
        if (t.type !== "task" || t.review !== null || t.status === "done" || t.status === "cancelled") continue;
        const overdue = !!t.endDate && t.endDate < input.today;
        const p = placed.get(`task:${t.id}`);
        const blocked = t.status === "blocked";
        cards.push({
            kind: "task",
            id: t.id,
            projectId: input.projectId,
            title: t.title,
            ownerId: t.ownerId,
            ownerName: t.ownerId ? (input.names.get(t.ownerId) ?? null) : null,
            dueDate: t.endDate,
            status: t.status,
            overdue,
            blocked,
            critical: input.critical.has(t.id),
            placed: !!p,
            column: p?.column ?? auto({ overdue, blocked, withDependents: hasDependents.has(t.id), critical: input.critical.has(t.id), due: t.endDate }),
            rank: p?.rank ?? null,
        });
    }
    for (const a of input.actions) {
        if (a.status !== "open") continue;
        const overdue = !!a.dueDate && a.dueDate < input.today;
        const p = placed.get(`action:${a.id}`);
        cards.push({
            kind: "action",
            id: a.id,
            projectId: input.projectId,
            title: a.title,
            ownerId: a.ownerId,
            ownerName: a.ownerId ? (input.names.get(a.ownerId) ?? a.ownerName) : a.ownerName,
            dueDate: a.dueDate,
            status: a.status,
            overdue,
            blocked: false,
            critical: false,
            placed: !!p,
            column: p?.column ?? auto({ overdue, blocked: false, withDependents: false, critical: false, due: a.dueDate }),
            rank: p?.rank ?? null,
        });
    }
    const out: Record<BoardColumn, BoardCard[]> = { now: [], next: [], later: [] };
    for (const col of BOARD_COLUMNS)
        out[col] = cards
            .filter((c) => c.column === col)
            .sort((a, b) =>
                a.rank !== null && b.rank !== null
                    ? a.rank - b.rank
                    : a.rank !== null
                      ? -1
                      : b.rank !== null
                        ? 1
                        : (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.title.localeCompare(b.title),
            )
            .map(({ rank: _r, ...c }) => c);
    return out;
}

/**
 * The rank for a card dropped at `index` in a column (M09.04). Every card above it gets a rank too,
 * so the PM's order is kept exactly as seen. Returns the placements to save.
 */
export function placementsForDrop(column: readonly BoardCard[], moving: Pick<BoardCard, "kind" | "id">, target: BoardColumn, index: number): Placement[] {
    const rest = column.filter((c) => !(c.kind === moving.kind && c.id === moving.id));
    const at = Math.max(0, Math.min(index, rest.length));
    const ordered = [...rest.slice(0, at), { ...moving, placed: true }, ...rest.slice(at)];
    // Fix the order of everything down to the moved card and every card the PM placed before; the rest keep the rules' order after them.
    let last = at;
    ordered.forEach((c, i) => ("placed" in c && c.placed ? (last = Math.max(last, i)) : null));
    return ordered.slice(0, last + 1).map((c, i) => ({ itemKind: c.kind, itemId: c.id, column: target, rank: (i + 1) * 1000 }));
}

/** Position in the PM's order across a person's projects, for My work's Today list (Ankit, 8 Dec 2026: the PM's order wins). */
export function boardOrder(board: Record<BoardColumn, BoardCard[]>): Map<string, number> {
    const order = new Map<string, number>();
    let n = 0;
    for (const col of BOARD_COLUMNS) for (const c of board[col]) order.set(`${c.kind}:${c.id}`, n++);
    return order;
}

/* ------------------------------------ Coordination gaps (M09.05) ------------------------------------ */

export type GapKind = "no_owner" | "owner_gone" | "stalled_handoff" | "unanswered_question" | "decision_without_action" | "overloaded_owner";
export const GAP_LABELS: Record<GapKind, string> = {
    no_owner: "No owner",
    owner_gone: "Owner gone",
    stalled_handoff: "Stalled handoff",
    unanswered_question: "Unanswered question",
    decision_without_action: "Decision without action",
    overloaded_owner: "Overloaded owner",
};

export type GapFix =
    | { kind: "assign"; itemKind: "task" | "action"; itemId: string }
    | { kind: "reassign"; itemKind: "task" | "action"; itemId: string }
    | { kind: "nudge"; itemId: string }
    | { kind: "reply"; checkInId: string }
    | { kind: "add_action"; entryId: string };

export type Gap = { key: string; kind: GapKind; text: string; detail: string | null; since: string; fix: GapFix };

export type GapInput = {
    today: string;
    cal: WorkCalendar;
    items: readonly Pick<PlanItem, "id" | "title" | "type" | "status" | "ownerId" | "startDate" | "endDate" | "review">[];
    dependencies: readonly Pick<PlanDependency, "predecessorId" | "successorId">[];
    /** When each done task was marked done. */
    doneAt: ReadonlyMap<string, string>;
    actions: readonly ActionItem[];
    /** People on the project and whether they're still active there. */
    members: readonly { userId: string; name: string; role: "pm" | "member" | "client"; active: boolean }[];
    questions: readonly { checkInId: string; userId: string; askPm: string; askPmAt: string; replied: boolean }[];
    decisions: readonly Pick<LogEntry, "id" | "title" | "occurredOn" | "createdAt" | "meetingId" | "origin" | "links">[];
    /** Action items linked to each log entry. */
    actionsByEntry: ReadonlyMap<string, number>;
    /** Load this week, by person (M12). */
    loadThisWeek: ReadonlyMap<string, number | null>;
};

const workDaysSince = (cal: WorkCalendar, iso: string, today: string) => cal.workingDaysBetween(toDay(iso.slice(0, 10)) + 1, toDay(today));

/** The six rules (Ankit, 7 Dec 2026). Rule based, no AI. */
export function coordinationGaps(g: GapInput): Gap[] {
    const out: Gap[] = [];
    const names = new Map(g.members.map((m) => [m.userId, m.name]));
    const active = new Set(g.members.filter((m) => m.active).map((m) => m.userId));
    const internal = new Set(g.members.filter((m) => m.active && m.role !== "client").map((m) => m.userId));
    let horizon = toDay(g.today);
    for (let n = 0; n < 10;) {
        horizon++;
        if (g.cal.isWorkingDay(horizon)) n++;
    }
    const soon = (d: string | null) => !!d && toDay(d) <= horizon;
    const open = (s: string) => s !== "done" && s !== "cancelled";
    const work = g.items.filter((i) => i.review === null && (i.type === "task" || i.type === "deliverable") && open(i.status));

    // No owner: work in the next 10 working days with nobody on it.
    for (const i of work.filter((x) => !x.ownerId && soon(x.startDate ?? x.endDate)))
        out.push({
            key: `no_owner:task:${i.id}`,
            kind: "no_owner",
            text: `${i.title} has no owner`,
            detail: `It starts ${i.startDate ?? i.endDate}.`,
            since: i.startDate ?? g.today,
            fix: { kind: "assign", itemKind: "task", itemId: i.id },
        });
    for (const a of g.actions.filter((x) => x.status === "open" && !x.ownerId && (soon(x.dueDate) || !x.dueDate)))
        out.push({
            key: `no_owner:action:${a.id}`,
            kind: "no_owner",
            text: `Action "${a.title}" has no owner`,
            detail: a.ownerName ? `"${a.ownerName}" isn't on the project.` : null,
            since: a.createdAt.slice(0, 10),
            fix: { kind: "assign", itemKind: "action", itemId: a.id },
        });

    // Owner gone: removed from the project or deactivated.
    for (const i of work.filter((x) => x.ownerId && !internal.has(x.ownerId)))
        out.push({
            key: `owner_gone:task:${i.id}:${i.ownerId}`,
            kind: "owner_gone",
            text: `${i.title} belongs to someone no longer on the project`,
            detail: names.get(i.ownerId!) ? `${names.get(i.ownerId!)} was removed or deactivated.` : null,
            since: g.today,
            fix: { kind: "reassign", itemKind: "task", itemId: i.id },
        });
    for (const a of g.actions.filter((x) => x.status === "open" && x.ownerId && !active.has(x.ownerId)))
        out.push({
            key: `owner_gone:action:${a.id}:${a.ownerId}`,
            kind: "owner_gone",
            text: `Action "${a.title}" belongs to someone no longer on the project`,
            detail: null,
            since: g.today,
            fix: { kind: "reassign", itemKind: "action", itemId: a.id },
        });

    // Stalled handoff: done, and the task waiting on it hasn't started 2 working days later.
    const byId = new Map(g.items.map((i) => [i.id, i]));
    for (const d of g.dependencies) {
        const pred = byId.get(d.predecessorId);
        const succ = byId.get(d.successorId);
        if (!pred || !succ || pred.status !== "done" || succ.status !== "not_started" || succ.review !== null) continue;
        const done = g.doneAt.get(pred.id);
        if (!done || workDaysSince(g.cal, done, g.today) < 2) continue;
        const who = (id: string | null) => (id ? (names.get(id) ?? "someone") : "no one");
        out.push({
            key: `stalled:${pred.id}:${succ.id}`,
            kind: "stalled_handoff",
            text: `${succ.title} hasn't started, though ${pred.title} is done`,
            detail: `${pred.title} (${who(pred.ownerId)}) was done ${done.slice(0, 10)}; ${succ.title} is with ${who(succ.ownerId)}.`,
            since: done.slice(0, 10),
            fix: { kind: "nudge", itemId: succ.id },
        });
    }

    // Unanswered question: asked in a check-in, no reply for 1 working day.
    for (const q of g.questions.filter((x) => !x.replied && workDaysSince(g.cal, x.askPmAt, g.today) >= 1))
        out.push({
            key: `question:${q.checkInId}`,
            kind: "unanswered_question",
            text: `${names.get(q.userId) ?? "A teammate"} is waiting for your answer`,
            detail: q.askPm,
            since: q.askPmAt.slice(0, 10),
            fix: { kind: "reply", checkInId: q.checkInId },
        });

    // Decision without action: 3 working days on, nothing linked to act on it.
    for (const d of g.decisions) {
        if (d.origin === "apply_now") continue;
        if (workDaysSince(g.cal, d.createdAt > `${d.occurredOn}T23:59` ? d.createdAt : d.occurredOn, g.today) < 3) continue;
        const actions = (g.actionsByEntry.get(d.id) ?? 0) + (d.meetingId ? (g.actionsByEntry.get(d.meetingId) ?? 0) : 0);
        if (actions > 0 || d.links.planItemIds.length > 0) continue;
        out.push({
            key: `decision:${d.id}`,
            kind: "decision_without_action",
            text: `No action yet for "${d.title}"`,
            detail: `Decided ${d.occurredOn}.`,
            since: d.occurredOn,
            fix: { kind: "add_action", entryId: d.id },
        });
    }

    // Overloaded owner: above 120% of capacity this week (M12).
    const flagged = new Set<string>();
    for (const i of work) {
        if (!i.ownerId || flagged.has(i.ownerId)) continue;
        const pct = g.loadThisWeek.get(i.ownerId);
        if (pct === null || pct === undefined || pct <= 120) continue;
        flagged.add(i.ownerId);
        out.push({
            key: `overloaded:${i.ownerId}:${g.today}`,
            kind: "overloaded_owner",
            text: `${names.get(i.ownerId) ?? "A teammate"} is at ${pct}% this week`,
            detail: `Their work on this project includes ${i.title}.`,
            since: g.today,
            fix: { kind: "reassign", itemKind: "task", itemId: i.id },
        });
    }
    return out;
}

/* ------------------------------------ My work groups (M04.04 with M09.04) ------------------------------------ */

export type WorkRow = { kind: "task" | "action"; id: string; projectId: string; dueDate: string | null; status: string; inProgress?: boolean };
export type WorkGroups<T> = { today: T[]; upcoming: T[]; waiting: T[]; later: T[] };

/**
 * My work's groups (Spec A M04.04): Today (due, overdue or in progress), Upcoming (next 7 working days),
 * Waiting on others (blocked), and Later. Within each, the PM's Priority Board order wins (Ankit, 8 Dec 2026),
 * then the due date.
 */
export function myWorkGroups<T extends WorkRow>(rows: readonly T[], order: ReadonlyMap<string, number>, today: string, cal: WorkCalendar): WorkGroups<T> {
    let end = toDay(today);
    for (let n = 0; n < 7;) {
        end++;
        if (cal.isWorkingDay(end)) n++;
    }
    const groups: WorkGroups<T> = { today: [], upcoming: [], waiting: [], later: [] };
    for (const r of rows) {
        if (r.status === "blocked") groups.waiting.push(r);
        else if ((r.dueDate && r.dueDate <= today) || r.status === "in_progress") groups.today.push(r);
        else if (r.dueDate && toDay(r.dueDate) <= end) groups.upcoming.push(r);
        else groups.later.push(r);
    }
    const rank = (r: T) => order.get(`${r.kind}:${r.id}`) ?? Number.MAX_SAFE_INTEGER;
    const sort = (list: T[]) => list.sort((a, b) => rank(a) - rank(b) || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
    return { today: sort(groups.today), upcoming: sort(groups.upcoming), waiting: sort(groups.waiting), later: sort(groups.later) };
}
