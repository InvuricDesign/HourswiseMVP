import type { HealthLevel } from "@/server/domain/health";
import { WorkCalendar, toDay } from "@/server/domain/plan";

/**
 * Client actions and the client portal (Spec D M14, Product Definition 3). A client action is an action
 * item owned by a client user: something to do, a file to upload, questions to answer, or a request to
 * acknowledge or approve an exact version of something. Everything here is plain code shared by the
 * PM's screens and the portal.
 */

export const CLIENT_KINDS = ["task", "upload", "information", "acknowledge", "approve"] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];
export const CLIENT_KIND_LABELS: Record<ClientKind, string> = {
    task: "Do something",
    upload: "Upload a file",
    information: "Answer questions",
    acknowledge: "Acknowledge",
    approve: "Approve",
};
/** Kinds the PM picks when giving a client user an action by hand; requests come from what they are about. */
export const HAND_KINDS: ClientKind[] = ["task", "upload", "information"];

export type ActionStatus = "open" | "waiting" | "done" | "cancelled";
export const CLIENT_STATUS_WORDS: Record<ActionStatus, string> = {
    open: "To do",
    waiting: "Waiting for confirmation",
    done: "Done",
    cancelled: "Cancelled",
};

export type SubjectType = "change_request" | "baseline" | "sign_off" | "closure";
export type Question = { gapId: string | null; text: string };

/* ------------------------------------ Status for clients ------------------------------------ */

export type ClientLevel = "on_track" | "at_risk" | "off_track" | "planning";
/** M14.02: the status label clients see, mapped from health. */
export const CLIENT_LEVEL_LABELS: Record<ClientLevel, string> = {
    on_track: "On track",
    at_risk: "Needs attention",
    off_track: "Delayed",
    planning: "Planning",
};
export const clientLevel = (health: HealthLevel, hasBaseline: boolean): ClientLevel => (!hasBaseline || health === "no_data" ? "planning" : health);

const longDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export type PortalPlanItem = {
    id: string;
    parentId: string | null;
    type: "phase" | "milestone" | "deliverable" | "task";
    title: string;
    startDate: string | null;
    endDate: string | null;
    status: string;
    sortOrder: number;
    firstStart: string | null;
    firstEnd: string | null;
};

/**
 * The reasons a client sees (M14.02): only client visible facts. A milestone or deliverable that moved since
 * the first baseline, overdue requests to the client, and blockers that wait on the client. Internal risks,
 * team performance and budget never appear, so an At risk project may show no reason at all.
 */
export function clientReasons(input: {
    plan: readonly PortalPlanItem[];
    blockers: readonly { title: string; waitingOnClient: boolean }[];
    overdue: readonly { title: string; ownerName: string | null }[];
}): string[] {
    const out: string[] = [];
    for (const i of input.plan) {
        if (i.type !== "milestone" && i.type !== "deliverable") continue;
        const was = i.type === "milestone" ? i.firstStart : i.firstEnd;
        const now = i.type === "milestone" ? i.startDate : i.endDate;
        if (was && now && was !== now && i.status !== "done") out.push(`${i.title} moved from ${longDate(was)} to ${longDate(now)}`);
    }
    for (const a of input.overdue) out.push(`Waiting on your team: ${a.title}${a.ownerName ? ` (${a.ownerName})` : ""}`);
    for (const b of input.blockers) if (b.waitingOnClient) out.push(`Blocked until your team responds: ${b.title}`);
    return out.slice(0, 6);
}

/** Progress shown to clients, phase by phase: the current phase is the first not yet finished. */
export function currentPhase(plan: readonly PortalPlanItem[], today: string): PortalPlanItem | null {
    const phases = plan.filter((i) => i.type === "phase").sort((a, b) => a.sortOrder - b.sortOrder);
    for (const p of phases) {
        const kids = plan.filter((i) => i.parentId === p.id);
        if (kids.some((k) => k.status !== "done" && (k.startDate ?? "") <= today)) return p;
    }
    return phases.find((p) => plan.some((k) => k.parentId === p.id && k.status !== "done")) ?? null;
}

export const nextMilestones = (plan: readonly PortalPlanItem[], today: string, n = 3) =>
    plan
        .filter((i) => i.type === "milestone" && i.status !== "done" && i.startDate && i.startDate >= today)
        .sort((a, b) => a.startDate!.localeCompare(b.startDate!))
        .slice(0, n);

/* ------------------------------------ Change requests for clients ------------------------------------ */

/** M14.08: what the client sees as their change moves through the PM's lifecycle. */
export function portalChangeStatus(status: string): "Received" | "Under review" | "Sent for your approval" | "Agreed" | "Declined" {
    if (status === "sent") return "Sent for your approval";
    if (["approved", "acknowledged", "applied"].includes(status)) return "Agreed";
    if (status === "rejected" || status === "client_rejected") return "Declined";
    if (status === "captured") return "Received";
    return "Under review";
}

/* ------------------------------------ Overdue and recipients ------------------------------------ */

/** Working days an open client action is past its due date (0 when not overdue). */
export function workingDaysOverdue(due: string | null, today: string, cal: WorkCalendar = new WorkCalendar()) {
    if (!due || due >= today) return 0;
    return cal.workingDaysBetween(toDay(due) + 1, toDay(today));
}

/**
 * Who receives an approval request (M14.05): the people chosen, plus the backup of any Approver who is away
 * on the day it is sent. Each gets their own request; the first answer closes the others.
 */
export function withBackups(recipients: readonly string[], away: readonly { userId: string; backup: string }[]): string[] {
    const out = new Set(recipients);
    for (const a of away) if (out.has(a.userId)) out.add(a.backup);
    return [...out];
}

/** Questions from requirement gaps (M06.06), one per gap, as sent to the client. */
export const questionsFromGaps = (gaps: readonly { id: string; question: string | null; text: string }[]): Question[] =>
    gaps.map((g) => ({ gapId: g.id, text: (g.question ?? g.text).trim() })).filter((q) => q.text);
