import { type PlanGraph, type WorkCalendar, toDay } from "@/server/domain/plan";

/**
 * Risks, issues and blockers (Spec C, M10). One register; these are its rules, all calculated, never AI.
 */

export const RISK_TYPES = ["risk", "issue", "blocker"] as const;
export type RiskType = (typeof RISK_TYPES)[number];
export const RISK_TYPE_LABELS: Record<RiskType, string> = { risk: "Risk", issue: "Issue", blocker: "Blocker" };

export const LEVELS = ["low", "medium", "high"] as const;
export type Level = (typeof LEVELS)[number];
export const SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEVERITY_LABELS: Record<Severity, string> = { low: "Low", medium: "Medium", high: "High", critical: "Critical" };

export const RISK_STATUSES = ["suggested", "open", "mitigating", "resolved", "accepted", "closed"] as const;
export type RiskStatus = (typeof RISK_STATUSES)[number];
export const RISK_STATUS_LABELS: Record<RiskStatus, string> = {
    suggested: "Suggested",
    open: "Open",
    mitigating: "Mitigating",
    resolved: "Resolved",
    accepted: "Accepted",
    closed: "Closed",
};
/** Statuses that are still live (count toward health, attention and age). */
export const isOpenStatus = (s: RiskStatus) => s === "open" || s === "mitigating";
/** Statuses only the PM sets (M10.01: only the PM can accept, close or delete). */
export const PM_ONLY_STATUSES: ReadonlySet<RiskStatus> = new Set(["accepted", "closed"]);
/** Statuses that need a recorded outcome (M10.03). */
export const NEEDS_OUTCOME: ReadonlySet<RiskStatus> = new Set(["resolved", "accepted"]);

export const WAITING_ON = ["teammate", "client", "third_party", "other"] as const;
export type WaitingOn = (typeof WAITING_ON)[number];
export const WAITING_ON_LABELS: Record<WaitingOn, string> = {
    teammate: "A teammate",
    client: "The client",
    third_party: "A third party",
    other: "Something else",
};

export type RiskItem = {
    id: string;
    projectId: string;
    type: RiskType;
    title: string;
    description: string | null;
    status: RiskStatus;
    ownerId: string | null;
    likelihood: Level | null;
    impact: Level | null;
    severity: Severity | null;
    waitingOn: WaitingOn | null;
    waitingOnUserId: string | null;
    waitingOnText: string | null;
    outcome: string | null;
    targetDate: string | null;
    origin: "manual" | "task" | "check_in" | "ai" | "meeting";
    linkedItemIds: string[];
    openedAt: string; // ISO timestamp
    closedAt: string | null;
    createdBy: string | null;
    createdAt: string;
};

/** The 3 by 3 grid (M10.02): High and High is Critical; any High with a Medium is High; and so on. */
export const RATINGS = ["low", "medium", "high", "critical"] as const;
export type Rating = (typeof RATINGS)[number];
const RANK: Record<Level, number> = { low: 1, medium: 2, high: 3 };
export function riskRating(likelihood: Level, impact: Level): Rating {
    const score = RANK[likelihood] * RANK[impact];
    return score >= 9 ? "critical" : score >= 6 ? "high" : score >= 3 ? "medium" : "low";
}

/** One rating per item: risks by the grid, issues and blockers by severity. */
export function ratingOf(item: Pick<RiskItem, "type" | "likelihood" | "impact" | "severity">): Rating {
    if (item.type === "risk") return item.likelihood && item.impact ? riskRating(item.likelihood, item.impact) : "low";
    return item.severity ?? "medium";
}
export const RATING_ORDER: Record<Rating, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/** Working days an item has been open, today counted once it has passed. */
export function daysOpen(cal: WorkCalendar, openedAt: string, today: string): number {
    const from = openedAt.slice(0, 10);
    if (from >= today) return 0;
    return Math.max(0, cal.workingDaysBetween(toDay(from), toDay(today)) - 1);
}

/**
 * A blocker turns red (M10.02) when its severity is High or Critical, it blocks a task on the critical path,
 * or it has been open more than `redAfterDays` working days (a project setting, 2 by default).
 */
export function isRed(
    item: Pick<RiskItem, "type" | "status" | "severity" | "linkedItemIds" | "openedAt">,
    opts: { critical: ReadonlySet<string>; cal: WorkCalendar; today: string; redAfterDays: number },
) {
    if (item.type !== "blocker" || !isOpenStatus(item.status)) return false;
    if (item.severity === "high" || item.severity === "critical") return true;
    if (item.linkedItemIds.some((id) => opts.critical.has(id))) return true;
    return daysOpen(opts.cal, item.openedAt, opts.today) > opts.redAfterDays;
}

export type Affected = { id: string; title: string; ownerId: string | null; direct: boolean };
export type DelayView = { daysBlocked: number; affected: Affected[]; onCriticalPath: boolean; endDateEffect: number };

/**
 * What a blocker holds up (M10.04): the linked tasks and every item that waits on them, directly or further down
 * the chain. Delay so far is the working days blocked; on the critical path the forecast end moves by that much.
 */
export function blockerDelay(
    item: Pick<RiskItem, "linkedItemIds" | "openedAt" | "status" | "closedAt">,
    graph: PlanGraph,
    critical: ReadonlySet<string>,
    cal: WorkCalendar,
    today: string,
): DelayView {
    const end = !isOpenStatus(item.status as RiskStatus) && item.closedAt ? item.closedAt.slice(0, 10) : today;
    const daysBlocked = daysOpen(cal, item.openedAt, end);
    const seen = new Set<string>();
    const affected: Affected[] = [];
    const stack = item.linkedItemIds.map((id) => ({ id, direct: true }));
    while (stack.length) {
        const { id, direct } = stack.pop()!;
        if (seen.has(id)) continue;
        seen.add(id);
        const it = graph.get(id);
        if (!it) continue;
        affected.push({ id, title: it.title, ownerId: it.ownerId, direct });
        for (const next of graph.successorsOf(id)) stack.push({ id: next, direct: false });
    }
    const onCriticalPath = item.linkedItemIds.some((id) => critical.has(id));
    affected.sort((a, b) => Number(b.direct) - Number(a.direct) || a.title.localeCompare(b.title));
    return { daysBlocked, affected, onCriticalPath, endDateEffect: onCriticalPath ? daysBlocked : 0 };
}

/** Input checks shared by the service and the screens. */
export function checkRisk(input: {
    type: RiskType;
    title: string;
    status?: RiskStatus;
    outcome?: string | null;
    likelihood?: Level | null;
    impact?: Level | null;
    severity?: Severity | null;
}): string | null {
    if (!input.title.trim()) return "Give it a short title.";
    if (input.title.trim().length > 200) return "Keep the title under 200 characters.";
    if (input.type === "risk" && (!input.likelihood || !input.impact)) return "Choose how likely it is and how big the impact would be.";
    if (input.type !== "risk" && !input.severity) return "Choose how severe it is.";
    if (input.status && NEEDS_OUTCOME.has(input.status) && !input.outcome?.trim())
        return input.status === "resolved" ? "Say how it was resolved." : "Say why it is accepted.";
    return null;
}

/** "Waiting on the client" blockers offer Create client action (arrives with the client portal, Spec D M14). */
export const canBecomeClientAction = (item: Pick<RiskItem, "type" | "waitingOn" | "status">) =>
    item.type === "blocker" && item.waitingOn === "client" && isOpenStatus(item.status);

/** CSV export of the register (M10.06). */
export function registerCsv(items: (RiskItem & { rating: Rating; red: boolean; ownerName: string | null; linkedTitles: string[] })[]): string {
    const cell = (v: unknown) => {
        const s = v === null || v === undefined ? "" : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ["Type", "Title", "Rating", "Red", "Status", "Owner", "Waiting on", "Opened", "Target date", "Linked items", "Outcome"];
    const rows = items.map((i) => [
        RISK_TYPE_LABELS[i.type],
        i.title,
        i.rating,
        i.red ? "Yes" : "",
        RISK_STATUS_LABELS[i.status],
        i.ownerName ?? "",
        i.waitingOn ? WAITING_ON_LABELS[i.waitingOn] + (i.waitingOnText ? `: ${i.waitingOnText}` : "") : "",
        i.openedAt.slice(0, 10),
        i.targetDate ?? "",
        i.linkedTitles.join("; "),
        i.outcome ?? "",
    ]);
    return [head, ...rows].map((r) => r.map(cell).join(",")).join("\n");
}
