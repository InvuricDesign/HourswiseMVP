import { WorkCalendar, toDay } from "@/server/domain/plan";

/**
 * Insights (Spec D M15.05): patterns calculated from a project's history. Never about individual people: patterns
 * are at project or phase level. AI only words them (`checkWording` keeps every number). Each insight shows the
 * data behind it and links to it.
 */

export const INSIGHT_KEYS = ["recurring_delays", "estimate_accuracy", "scope_growth", "client_responsiveness", "update_health"] as const;
export type InsightKey = (typeof INSIGHT_KEYS)[number];
export const INSIGHT_TITLES: Record<InsightKey, string> = {
    recurring_delays: "Recurring delays",
    estimate_accuracy: "Estimate accuracy",
    scope_growth: "Scope growth",
    client_responsiveness: "Client responsiveness",
    update_health: "Update health",
};
export const MIN_WEEKS = 4;
export const MIN_COMPLETED_TASKS = 20;

export type PatternFacts = {
    today: string;
    /** When baseline v1 was approved; null before the plan is approved. */
    baselineAt: string | null;
    /** Planned dates per item in baseline v1. */
    baseline: Record<string, { startDate: string | null; endDate: string | null }>;
    items: { id: string; parentId: string | null; type: "phase" | "milestone" | "deliverable" | "task"; title: string; status: string }[];
    /** First day an item went In progress, and the day it was set Done (latest), from the progress log. */
    startedOn: Record<string, string>;
    doneOn: Record<string, string>;
    changes: { id: string; number: number; title: string; appliedAt: string; endDays: number | null; added: number }[];
    /** Client actions and approvals answered: when asked and when done (no names). */
    clientAnswers: { title: string; askedOn: string; doneOn: string }[];
    staleItems: number;
    checkIns: { total: number; missed: number };
};

export type Evidence = { text: string; href?: string };
export type Insight = {
    key: InsightKey;
    title: string;
    headline: string;
    level: "info" | "warning";
    basis: string;
    evidence: Evidence[];
    /** The calculated wording, when AI reworded the headline. */ calculated?: string;
};
export type InsightsResult = { ready: false; missing: string[]; weeks: number; completed: number } | { ready: true; insights: Insight[]; signature: string };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Not enough history: 4 weeks since baseline and 20 completed tasks (M15.05 rule). */
export const historyGate = (f: Pick<PatternFacts, "today" | "baselineAt" | "items">) => {
    const weeks = f.baselineAt ? Math.floor((toDay(f.today) - toDay(f.baselineAt.slice(0, 10))) / 7) : 0;
    const completed = f.items.filter((i) => i.type === "task" && i.status === "done").length;
    const missing = [
        !f.baselineAt
            ? "The plan has no approved baseline yet."
            : weeks < MIN_WEEKS
              ? `${plural(weeks, "week")} since the baseline; insights need ${MIN_WEEKS}.`
              : null,
        completed < MIN_COMPLETED_TASKS ? `${plural(completed, "completed task")}; insights need ${MIN_COMPLETED_TASKS}.` : null,
    ].filter((x): x is string => !!x);
    return { ready: missing.length === 0, missing, weeks, completed };
};

/** The phase an item belongs to (walking up parents), or "Not in a phase". */
const phaseOf = (id: string, byId: Map<string, PatternFacts["items"][number]>) => {
    let cur = byId.get(id);
    for (let i = 0; cur && i < 20; i++) {
        if (cur.type === "phase") return cur.title;
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return "Not in a phase";
};

export const patterns = (f: PatternFacts, cal: WorkCalendar, projectId: string): InsightsResult => {
    const gate = historyGate(f);
    if (!gate.ready) return { ready: false, missing: gate.missing, weeks: gate.weeks, completed: gate.completed };
    const byId = new Map(f.items.map((i) => [i.id, i]));
    const item = (id: string) => `/projects/${projectId}/plan?item=${id}`;
    const out: Insight[] = [];

    // 1. Recurring delays: work finished after its baseline end, by phase.
    const finished = f.items.filter(
        (i) => (i.type === "task" || i.type === "deliverable") && i.status === "done" && f.doneOn[i.id] && f.baseline[i.id]?.endDate,
    );
    const lateBy = (i: (typeof finished)[number]) => {
        const planned = toDay(f.baseline[i.id].endDate!);
        const actual = toDay(f.doneOn[i.id]);
        return actual > planned ? cal.workingDaysBetween(planned + 1, actual) : 0;
    };
    const groups = new Map<string, { total: number; late: { id: string; title: string; days: number }[] }>();
    for (const i of finished) {
        const g = groups.get(phaseOf(i.id, byId)) ?? { total: 0, late: [] };
        g.total++;
        const days = lateBy(i);
        if (days > 0) g.late.push({ id: i.id, title: i.title, days });
        groups.set(phaseOf(i.id, byId), g);
    }
    const recurring = [...groups.entries()]
        .filter(([, g]) => g.total >= 3 && g.late.length / g.total >= 0.5)
        .sort((a, b) => b[1].late.length / b[1].total - a[1].late.length / a[1].total);
    out.push({
        key: "recurring_delays",
        title: INSIGHT_TITLES.recurring_delays,
        level: recurring.length ? "warning" : "info",
        headline: recurring.length
            ? recurring
                  .map(([phase, g]) => `${phase}: ${g.late.length} of ${g.total} finished late (${Math.round((g.late.length / g.total) * 100)}%)`)
                  .join(". ")
            : "No phase has most of its work finishing late.",
        basis: "Completed tasks and deliverables against their dates in the first baseline, grouped by phase. A phase shows when at least half of 3 or more items finished late.",
        evidence: recurring.flatMap(([phase, g]) =>
            g.late
                .sort((a, b) => b.days - a.days)
                .slice(0, 8)
                .map((l) => ({ text: `${phase}: ${l.title}, ${plural(l.days, "working day")} late`, href: item(l.id) })),
        ),
    });

    // 2. Estimate accuracy: actual against planned working days of completed tasks.
    const measured = f.items
        .filter((i) => i.type === "task" && i.status === "done" && f.doneOn[i.id] && f.baseline[i.id]?.startDate && f.baseline[i.id]?.endDate)
        .map((i) => {
            const b = f.baseline[i.id];
            const planned = Math.max(1, cal.workingDaysBetween(toDay(b.startDate!), toDay(b.endDate!)));
            const start = f.startedOn[i.id] ?? b.startDate!;
            const actual = Math.max(1, cal.workingDaysBetween(toDay(start), toDay(f.doneOn[i.id])));
            return { id: i.id, title: i.title, planned, actual };
        });
    const plannedSum = measured.reduce((n, m) => n + m.planned, 0);
    const actualSum = measured.reduce((n, m) => n + m.actual, 0);
    const ratio = plannedSum ? round1(actualSum / plannedSum) : null;
    out.push({
        key: "estimate_accuracy",
        title: INSIGHT_TITLES.estimate_accuracy,
        level: ratio !== null && ratio >= 1.3 ? "warning" : "info",
        headline:
            ratio === null
                ? "No completed tasks with baseline dates to compare yet."
                : ratio >= 1.1
                  ? `Tasks took ${ratio} times as long as planned (${plural(measured.length, "task")}).`
                  : ratio <= 0.9
                    ? `Tasks took ${ratio} times as long as planned: faster than estimated (${plural(measured.length, "task")}).`
                    : `Tasks finished close to their estimates: ${ratio} times as long as planned (${plural(measured.length, "task")}).`,
        basis: "Working days from first In progress to Done, against the working days planned in the first baseline, over completed tasks.",
        evidence: measured
            .filter((m) => m.actual > m.planned)
            .sort((a, b) => b.actual / b.planned - a.actual / a.planned)
            .slice(0, 6)
            .map((m) => ({ text: `${m.title}: ${plural(m.actual, "working day")} against ${m.planned} planned`, href: item(m.id) })),
    });

    // 3. Scope growth: changes applied since baseline v1.
    const applied = f.changes.filter((c) => !f.baselineAt || c.appliedAt >= f.baselineAt);
    const added = applied.reduce((n, c) => n + c.added, 0);
    const moved = applied.reduce((n, c) => n + Math.max(0, c.endDays ?? 0), 0);
    out.push({
        key: "scope_growth",
        title: INSIGHT_TITLES.scope_growth,
        level: applied.length >= 3 || moved > 10 ? "warning" : "info",
        headline: applied.length
            ? `${plural(applied.length, "change")} applied since the first baseline: ${plural(added, "item")} added, the end moved ${plural(moved, "working day")}.`
            : "No changes applied since the first baseline.",
        basis: "Change requests applied to the plan since baseline v1, with the items they added and how far they moved the end.",
        evidence: applied.map((c) => ({
            text: `CR-${String(c.number).padStart(2, "0")} ${c.title}${c.endDays ? `: end moved ${plural(c.endDays, "working day")}` : ""}`,
            href: `/projects/${projectId}/changes/${c.id}`,
        })),
    });

    // 4. Client responsiveness: working days from asking to done, for client actions and approvals.
    const answered = f.clientAnswers.map((a) => ({ ...a, days: Math.max(0, cal.workingDaysBetween(toDay(a.askedOn) + 1, toDay(a.doneOn))) }));
    const avg = answered.length ? round1(answered.reduce((n, a) => n + a.days, 0) / answered.length) : null;
    out.push({
        key: "client_responsiveness",
        title: INSIGHT_TITLES.client_responsiveness,
        level: avg !== null && avg > 5 ? "warning" : "info",
        headline:
            avg === null
                ? "The client hasn't completed any actions or approvals yet."
                : `The client takes ${avg} working days on average to complete actions and approvals (${plural(answered.length, "answer")}).`,
        basis: "Client actions and approval requests that were completed, from the day they were asked to the day they were done.",
        evidence: answered
            .sort((a, b) => b.days - a.days)
            .slice(0, 6)
            .map((a) => ({ text: `${a.title}: ${plural(a.days, "working day")}`, href: `/projects/${projectId}/team/actions` })),
    });

    // 5. Update health: stale tasks and missed check-ins, project level.
    const inProgress = f.items.filter((i) => i.type !== "phase" && i.type !== "milestone" && (i.status === "in_progress" || i.status === "blocked")).length;
    const stalePct = inProgress ? Math.round((f.staleItems / inProgress) * 100) : 0;
    const missedPct = f.checkIns.total ? Math.round((f.checkIns.missed / f.checkIns.total) * 100) : 0;
    out.push({
        key: "update_health",
        title: INSIGHT_TITLES.update_health,
        level: stalePct >= 25 || missedPct >= 20 ? "warning" : "info",
        headline: `${stalePct}% of tasks in progress have no recent update (${f.staleItems} of ${inProgress}); ${f.checkIns.missed} of ${f.checkIns.total} check-ins missed in the last 4 weeks.`,
        basis: "Stale flags from the Health rules thresholds, and daily check-ins on this project over the last 28 days. No person is named.",
        evidence: [
            { text: "See the stale items on the plan", href: `/projects/${projectId}/plan` },
            { text: "See check-ins", href: `/projects/${projectId}/progress?tab=check-ins` },
        ],
    });

    return { ready: true, insights: out, signature: signatureOf(out) };
};

const signatureOf = (insights: readonly Insight[]) => {
    const s = insights.map((i) => `${i.key}:${i.headline}`).join("|");
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return `v1:${(h >>> 0).toString(36)}`;
};

/** AI wording is kept only when it repeats every number of the calculated headline; otherwise the rule wording stays. */
export const checkWording = (raw: unknown, insights: readonly Insight[]): Partial<Record<InsightKey, string>> => {
    const out: Partial<Record<InsightKey, string>> = {};
    const items = Array.isArray((raw as { insights?: unknown })?.insights) ? (raw as { insights: unknown[] }).insights : [];
    for (const r of items) {
        const key = (r as { key?: unknown }).key as InsightKey;
        const text = typeof (r as { text?: unknown }).text === "string" ? ((r as { text: string }).text.trim().slice(0, 400) as string) : "";
        const insight = insights.find((i) => i.key === key);
        if (!insight || !text || out[key]) continue;
        const numbers = insight.headline.match(/\d+(\.\d+)?/g) ?? [];
        if (numbers.every((n) => text.includes(n))) out[key] = text;
    }
    return out;
};

/** What an insight adds to a report (M15.05: only when the PM chooses). Client reports get the headline only. */
export const insightLines = (i: Insight, audience: "client" | "internal") => [
    { text: `${i.title}: ${i.headline}`, tone: i.level === "warning" ? ("warning" as const) : undefined },
    ...(audience === "internal" ? i.evidence.slice(0, 5).map((e) => ({ text: e.text })) : []),
];
