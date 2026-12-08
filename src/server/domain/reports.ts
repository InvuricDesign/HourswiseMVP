/**
 * Reports (Spec D M15.01 to M15.04). A report is built from project facts into sections, filtered for its
 * audience in code: a client report never carries internal risks, budget or task level detail. Verify lists what
 * must be fixed or accepted before sharing. Pure rules shared by the service, the screens, the PDF and the tests.
 */

export const SECTION_KEYS = ["status", "progress", "milestones", "work", "risks", "changes", "client_actions", "decisions", "quality"] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];
export type Audience = "client" | "internal";

export const SECTION_TITLES: Record<SectionKey, { client: string; internal: string }> = {
    status: { client: "Status", internal: "Status and reasons" },
    progress: { client: "Progress against plan", internal: "Progress against plan" },
    milestones: { client: "Milestones", internal: "Milestones done and coming" },
    work: { client: "Work completed and planned", internal: "Work completed and planned" },
    risks: { client: "Blockers", internal: "Risks and blockers" },
    changes: { client: "Changes", internal: "Changes" },
    client_actions: { client: "Waiting on your team", internal: "Client actions pending" },
    decisions: { client: "Decisions", internal: "Decisions" },
    quality: { client: "Testing", internal: "Quality and testing" },
};
export const sectionTitle = (key: SectionKey, audience: Audience) => SECTION_TITLES[key][audience];

export type TemplateKey = "weekly_client" | "weekly_internal" | "monthly_steering" | "milestone" | "custom";
export type TemplateSection = { key: SectionKey; on: boolean };
export type ReportTemplate = {
    id: string;
    projectId: string | null;
    key: TemplateKey;
    name: string;
    audience: Audience;
    sections: TemplateSection[];
    intro: string | null;
    showLogo: boolean;
    sourceId: string | null;
};

/** Keeps known keys once each, in order, and adds any missing key switched off. */
export const normaliseSections = (raw: unknown): TemplateSection[] => {
    const seen = new Set<SectionKey>();
    const out: TemplateSection[] = [];
    for (const s of Array.isArray(raw) ? raw : []) {
        const key = (s as { key?: unknown })?.key;
        if (!SECTION_KEYS.includes(key as SectionKey) || seen.has(key as SectionKey)) continue;
        seen.add(key as SectionKey);
        out.push({ key: key as SectionKey, on: (s as { on?: unknown }).on !== false });
    }
    for (const k of SECTION_KEYS) if (!seen.has(k)) out.push({ key: k, on: false });
    return out;
};

/* ------------------------------ Facts in, sections out ------------------------------ */

export type ReportFacts = {
    asOf: string;
    today: string;
    health: {
        level: "on_track" | "at_risk" | "off_track" | "no_data";
        reasons: string[];
        planned: number | null;
        actual: number | null;
        forecastEnd: string | null;
    };
    items: {
        id: string;
        type: "phase" | "milestone" | "deliverable" | "task";
        title: string;
        startDate: string | null;
        endDate: string | null;
        status: string;
        clientVisible: boolean;
    }[];
    /** Items set to Done in the period (from the progress log). */
    doneInPeriod: string[];
    risks: {
        id: string;
        type: "risk" | "issue" | "blocker";
        title: string;
        rating: "low" | "medium" | "high" | "critical" | null;
        clientVisible: boolean;
        waitingOnClient: boolean;
        openedAt: string;
    }[];
    changes: { number: number; title: string; clientSummary: string | null; status: string; sharedWithClient: boolean; at: string }[];
    clientActions: { title: string; owner: string; dueDate: string | null; status: "open" | "waiting" }[];
    decisions: { title: string; occurredOn: string; clientVisible: boolean }[];
    quality: { itemId: string; title: string; line: string; blocking: number }[];
    missedCheckIns: number;
    staleItems: number;
};

export type Line = { text: string; tone?: "good" | "warning" | "error"; note?: string };
/** Insights join a report only when the PM adds them (M15.05), as one "insights" section. */
export type ReportSectionKey = SectionKey | "insights";
export type ReportSection = {
    key: ReportSectionKey;
    title: string;
    asOf: string;
    /** What the section says, already filtered for the audience; also what the PDF and the portal print. */
    lines: Line[];
    /** Numbers for the progress chart. */
    chart?: { planned: number | null; actual: number | null } | null;
    narrative: string | null;
    narrativeAi: boolean;
};

const HEALTH_WORDS = { on_track: "On track", at_risk: "At risk", off_track: "Off track", no_data: "Not planned yet" } as const;
const day = (iso: string | null) =>
    iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "no date";
const within = (iso: string, from: string, to: string) => iso.slice(0, 10) >= from && iso.slice(0, 10) <= to;
const CHANGE_WORDS: Record<string, string> = {
    captured: "Received",
    assessed: "Assessed",
    proceeding: "Going ahead",
    deferred: "Deferred",
    rejected: "Declined",
    sent: "Waiting for your answer",
    approved: "Approved",
    acknowledged: "Acknowledged",
    client_rejected: "Declined by the client",
    applied: "Applied to the plan",
};

/**
 * One section's lines for an audience (M15.01 step 3). Client reports use client visible data only:
 * client visible plan items (never tasks), client visible blockers, changes shared with the client and
 * client visible decisions. No budget anywhere.
 */
export const sectionLines = (
    key: SectionKey,
    f: ReportFacts,
    audience: Audience,
    period: { start: string; end: string },
): Pick<ReportSection, "lines" | "chart"> => {
    const client = audience === "client";
    const items = f.items.filter((i) => i.type !== "phase" && (!client || (i.clientVisible && i.type !== "task")));
    const done = new Set(f.doneInPeriod);
    switch (key) {
        case "status": {
            if (!client) return { lines: [{ text: HEALTH_WORDS[f.health.level], tone: tone(f.health.level) }, ...f.health.reasons.map((r) => ({ text: r }))] };
            const overdueMilestones = items.filter((i) => i.type === "milestone" && i.status !== "done" && i.endDate && i.endDate < f.today).length;
            const blockers = f.risks.filter((r) => r.clientVisible && r.type === "blocker").length;
            const waiting = f.clientActions.filter((a) => a.status === "open" && a.dueDate && a.dueDate < f.today).length;
            const reasons = [
                overdueMilestones ? `${overdueMilestones} ${overdueMilestones === 1 ? "milestone is" : "milestones are"} past due` : null,
                blockers ? `${blockers} ${blockers === 1 ? "blocker needs" : "blockers need"} attention` : null,
                waiting ? `${waiting} ${waiting === 1 ? "action from your team is" : "actions from your team are"} overdue` : null,
            ].filter((x): x is string => !!x);
            return { lines: [{ text: HEALTH_WORDS[f.health.level], tone: tone(f.health.level) }, ...reasons.map((text) => ({ text }))] };
        }
        case "progress": {
            const lines: Line[] = [
                { text: f.health.planned === null ? "No approved plan to compare against yet" : `Planned by today: ${f.health.planned}%` },
                ...(f.health.actual === null
                    ? []
                    : [
                          {
                              text: `Done: ${f.health.actual}%`,
                              tone: f.health.planned !== null && f.health.actual + 10 < f.health.planned ? ("warning" as const) : undefined,
                          },
                      ]),
                ...(f.health.forecastEnd ? [{ text: `Forecast finish: ${day(f.health.forecastEnd)}` }] : []),
            ];
            return { lines, chart: { planned: f.health.planned, actual: f.health.actual } };
        }
        case "milestones": {
            const ms = items.filter((i) => i.type === "milestone");
            const finished = ms.filter((m) => m.status === "done" && (done.has(m.id) || (m.endDate && within(m.endDate, period.start, period.end))));
            const coming = ms
                .filter((m) => m.status !== "done")
                .sort((a, b) => (a.endDate ?? "9").localeCompare(b.endDate ?? "9"))
                .slice(0, 5);
            return {
                lines: [
                    ...finished.map((m) => ({ text: `Done: ${m.title}`, tone: "good" as const, note: day(m.endDate) })),
                    ...coming.map((m) => ({
                        text: `Coming: ${m.title}`,
                        tone: m.endDate && m.endDate < f.today ? ("error" as const) : undefined,
                        note: m.endDate && m.endDate < f.today ? `was due ${day(m.endDate)}` : day(m.endDate),
                    })),
                    ...(finished.length + coming.length === 0 ? [{ text: "No milestones in the plan yet" }] : []),
                ],
            };
        }
        case "work": {
            const kinds = client ? ["deliverable"] : ["deliverable", "task"];
            const completed = items.filter((i) => kinds.includes(i.type) && done.has(i.id));
            const horizon = addDays(period.end, 14);
            const planned = items
                .filter((i) => kinds.includes(i.type) && i.status !== "done" && i.status !== "cancelled" && i.startDate && i.startDate <= horizon)
                .sort((a, b) => (a.endDate ?? "9").localeCompare(b.endDate ?? "9"))
                .slice(0, 12);
            return {
                lines: [
                    ...completed.slice(0, 15).map((i) => ({ text: `Completed: ${i.title}`, tone: "good" as const })),
                    ...(completed.length > 15 ? [{ text: `and ${completed.length - 15} more completed` }] : []),
                    ...planned.map((i) => ({ text: `Planned: ${i.title}`, note: i.endDate ? `due ${day(i.endDate)}` : undefined })),
                    ...(completed.length + planned.length === 0 ? [{ text: "Nothing completed or planned in this period" }] : []),
                ],
            };
        }
        case "risks": {
            const shown = client ? f.risks.filter((r) => r.clientVisible && r.type === "blocker") : f.risks;
            const order = { critical: 0, high: 1, medium: 2, low: 3 } as const;
            const sorted = [...shown].sort((a, b) => order[a.rating ?? "low"] - order[b.rating ?? "low"]);
            return {
                lines: sorted.length
                    ? sorted.slice(0, 12).map((r) => ({
                          text: client ? r.title : `${r.type === "risk" ? "Risk" : r.type === "issue" ? "Issue" : "Blocker"}: ${r.title}`,
                          tone: r.rating === "critical" || r.rating === "high" ? ("error" as const) : undefined,
                          note: client
                              ? r.waitingOnClient
                                  ? "waiting on your team"
                                  : undefined
                              : r.rating
                                ? r.rating[0].toUpperCase() + r.rating.slice(1)
                                : undefined,
                      }))
                    : [{ text: client ? "Nothing is blocking the work" : "No open risks, issues or blockers" }],
            };
        }
        case "changes": {
            const shown = f.changes.filter((c) => within(c.at, period.start, period.end) && (!client || c.sharedWithClient));
            return {
                lines: shown.length
                    ? shown.map((c) => ({
                          text: `CR-${String(c.number).padStart(2, "0")} ${client && c.clientSummary ? c.clientSummary.split("\n")[0].slice(0, 160) : c.title}`,
                          note: CHANGE_WORDS[c.status] ?? c.status,
                      }))
                    : [{ text: "No changes in this period" }],
            };
        }
        case "client_actions":
            return {
                lines: f.clientActions.length
                    ? f.clientActions.slice(0, 12).map((a) => ({
                          text: `${a.title} (${a.owner})`,
                          tone: a.status === "open" && a.dueDate && a.dueDate < f.today ? ("error" as const) : undefined,
                          note: a.status === "waiting" ? "sent, the team is checking" : a.dueDate ? `due ${day(a.dueDate)}` : undefined,
                      }))
                    : [{ text: "Nothing waiting on the client" }],
            };
        case "decisions": {
            const shown = f.decisions.filter((d) => within(d.occurredOn, period.start, period.end) && (!client || d.clientVisible));
            return { lines: shown.length ? shown.map((d) => ({ text: d.title, note: day(d.occurredOn) })) : [{ text: "No decisions logged in this period" }] };
        }
        case "quality": {
            const visible = new Set(items.map((i) => i.id));
            const shown = f.quality.filter((q) => !client || visible.has(q.itemId));
            return {
                lines: shown.length
                    ? shown.map((q) => ({ text: `${q.title}: ${q.line}`, tone: q.blocking ? ("warning" as const) : undefined }))
                    : [{ text: "No testing recorded yet" }],
            };
        }
    }
};

const tone = (level: ReportFacts["health"]["level"]): Line["tone"] =>
    level === "on_track" ? "good" : level === "at_risk" ? "warning" : level === "off_track" ? "error" : undefined;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export const buildSections = (
    sections: readonly TemplateSection[],
    f: ReportFacts,
    audience: Audience,
    period: { start: string; end: string },
): ReportSection[] =>
    sections
        .filter((s) => s.on)
        .map((s) => ({
            key: s.key,
            title: sectionTitle(s.key, audience),
            asOf: f.asOf,
            ...sectionLines(s.key, f, audience, period),
            narrative: null,
            narrativeAi: false,
        }));

/** Default period: since the last report from this template (the day after it ended), else the last 7 days (monthly: 30). */
export const defaultPeriod = (key: TemplateKey, today: string, lastEnd: string | null) => {
    const end = today;
    const start = lastEnd && lastEnd < today ? addDays(lastEnd, 1) : addDays(today, key === "monthly_steering" ? -30 : -6);
    return { start, end };
};

/* ------------------------------ Verify (M15.03) ------------------------------ */

export type Problem = { key: string; kind: "stale" | "missed" | "ai" | "changed"; text: string; acceptable: boolean; section?: ReportSectionKey };

const sig = (s: Pick<ReportSection, "lines" | "chart">) => JSON.stringify([s.lines, s.chart ?? null]);

/**
 * What to fix or accept before sharing: stale data, missed check-ins in the period, AI text not reviewed (never
 * acceptable: keep or edit it), and sections whose data changed since the report was generated (Refresh offered).
 */
export const verifyProblems = (
    report: { summaryAi: boolean; sections: readonly ReportSection[] },
    fresh: readonly Pick<ReportSection, "key" | "lines" | "chart">[] | null,
    f: Pick<ReportFacts, "missedCheckIns" | "staleItems">,
): Problem[] => {
    const out: Problem[] = [];
    if (f.staleItems > 0)
        out.push({
            key: `stale:${f.staleItems}`,
            kind: "stale",
            acceptable: true,
            text: `${f.staleItems} ${f.staleItems === 1 ? "item has" : "items have"} no recent update, so progress may be out of date.`,
        });
    if (f.missedCheckIns > 0)
        out.push({
            key: `missed:${f.missedCheckIns}`,
            kind: "missed",
            acceptable: true,
            text: `${f.missedCheckIns} check ${f.missedCheckIns === 1 ? "in was" : "ins were"} missed in this period.`,
        });
    if (report.summaryAi) out.push({ key: "ai:summary", kind: "ai", acceptable: false, text: "The summary is AI drafted. Keep it or edit it." });
    for (const s of report.sections)
        if (s.narrativeAi)
            out.push({
                key: `ai:${s.key}`,
                kind: "ai",
                acceptable: false,
                section: s.key,
                text: `${s.title}: the paragraph is AI drafted. Keep it or edit it.`,
            });
    for (const s of report.sections) {
        const now = fresh?.find((x) => x.key === s.key);
        if (now && sig(now) !== sig(s))
            out.push({
                key: `changed:${s.key}:${hash(sig(now))}`,
                kind: "changed",
                acceptable: true,
                section: s.key,
                text: `${s.title} changed since the report was generated.`,
            });
    }
    return out;
};

/** Open problems: acceptable ones the PM hasn't accepted, and every unreviewed AI paragraph. */
export const openProblems = (problems: readonly Problem[], accepted: readonly string[]) => problems.filter((p) => !p.acceptable || !accepted.includes(p.key));

/** Client reports must be verified before sharing; internal ones may go unverified, labelled so (M15.03). */
export const shareBlock = (audience: Audience, verifiedAt: string | null, problems: readonly Problem[]): string | null => {
    if (problems.some((p) => p.kind === "ai")) return "Review the AI drafted text first: keep it or edit it.";
    if (audience === "client" && !verifiedAt) return "Client reports must be verified before sharing. Work through Verify, then Mark verified.";
    return null;
};

const hash = (s: string) => {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
};

/* ------------------------------ AI narrative (M15.01 step 4) ------------------------------ */

/** The narrative input: each section's own lines only, already filtered for the audience. */
export const narrativePrompt = (title: string, audience: Audience, sections: readonly Pick<ReportSection, "key" | "title" | "lines">[]) =>
    [
        `Report: ${title} (${audience === "client" ? "for the client" : "for the internal team"})`,
        ...sections.map((s) => [`[${s.key}] ${s.title}`, ...s.lines.map((l) => `- ${l.text}${l.note ? ` (${l.note})` : ""}`)].join("\n")),
    ].join("\n\n");

/** AI paragraphs are kept only for sections in the report, trimmed; a bad part is dropped, not the whole draft. */
export const checkNarrative = (
    raw: unknown,
    keys: readonly ReportSectionKey[],
): { summary: string | null; sections: Partial<Record<ReportSectionKey, string>> } => {
    const o = (raw ?? {}) as { summary?: unknown; sections?: unknown };
    const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+\n/g, "\n").slice(0, max) : null);
    const sections: Partial<Record<ReportSectionKey, string>> = {};
    for (const s of Array.isArray(o.sections) ? o.sections : []) {
        const key = (s as { key?: unknown }).key as ReportSectionKey;
        const t = text((s as { text?: unknown }).text, 800);
        if (keys.includes(key) && t && !sections[key]) sections[key] = t;
    }
    return { summary: text(o.summary, 1200), sections };
};
