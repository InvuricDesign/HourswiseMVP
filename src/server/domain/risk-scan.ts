import { z } from "zod";
import type { HealthView } from "@/server/domain/health";
import { fingerprint } from "@/server/domain/insights";
import { type PlanItem, WorkCalendar, toDay } from "@/server/domain/plan";
import { type Level, type RiskItem, isOpenStatus } from "@/server/domain/risk";

/**
 * AI risk scan (Spec C M10.05). Hourswise gathers numbered facts from what it stores (plan,
 * progress, blockers, gaps, changes, client actions, the project summary); AI only suggests
 * risks that rest on those facts. Facts are summed up per phase, like "3 of the 5 tasks in
 * Design have had no update for 3 or more working days and Design ends in 4 working days".
 */

export type ScanFact = { id: string; text: string; link: string | null };

export type ScanInput = {
    projectId: string;
    today: string;
    cal: WorkCalendar;
    hasBaseline: boolean;
    /** The project start, or the first baseline when the project has no start date. */
    startedOn: string | null;
    health: Pick<HealthView, "level" | "reasons" | "progress"> | null;
    plan: readonly PlanItem[];
    critical: ReadonlySet<string>;
    stale: readonly { itemId: string; kind: "stale" | "not_started"; days: number }[];
    register: readonly Pick<RiskItem, "id" | "type" | "title" | "status" | "severity" | "likelihood" | "impact">[];
    gaps: readonly { text: string; detail: string | null }[];
    changes: readonly { code: string; title: string; status: string; endEffect: number | null }[];
    clientActions: readonly { title: string; dueDate: string | null; overdue: boolean; owner: string }[];
    summary: { assumptions: string[]; exclusions: string[]; openGaps: string[] };
};

/** Fewer working days of history than this, or no baseline: nothing to scan yet (M10.05). */
export const MIN_HISTORY_DAYS = 5;
export const NOT_ENOUGH = "There isn't enough project history yet to scan for risks.";

export function enoughHistory(input: Pick<ScanInput, "hasBaseline" | "startedOn" | "today" | "cal">) {
    if (!input.hasBaseline || !input.startedOn || input.startedOn > input.today) return false;
    return input.cal.workingDaysBetween(toDay(input.startedOn), toDay(input.today)) >= MIN_HISTORY_DAYS;
}

const MAX_FACTS = 120;

export function scanFacts(input: ScanInput): ScanFact[] {
    const facts: ScanFact[] = [];
    const base = `/projects/${input.projectId}`;
    const add = (text: string, link: string | null) => facts.length < MAX_FACTS && facts.push({ id: `F${facts.length + 1}`, text, link });
    const t = toDay(input.today);
    const wd = (iso: string) => (toDay(iso) >= t ? input.cal.workingDaysBetween(t, toDay(iso)) : -input.cal.workingDaysBetween(toDay(iso), t - 1));

    const h = input.health;
    if (h) {
        add(`Health is ${h.level.replace("_", " ")}${h.reasons.length ? `: ${h.reasons.map((r) => r.text).join("; ")}` : ""}.`, base);
        if (h.progress.planned !== null && h.progress.actual !== null)
            add(`${h.progress.actual}% of the work is done against ${h.progress.planned}% planned by today.`, `${base}/progress?tab=variance`);
        if (h.progress.daysAhead !== null && h.progress.daysAhead < 0)
            add(
                `The forecast end ${h.progress.forecastEnd} is ${-h.progress.daysAhead} working days after the baseline end ${h.progress.baselineEnd}.`,
                `${base}/progress?tab=variance`,
            );
    }

    // Per phase: open work, stale and overdue tasks, and how close the phase end is.
    const staleBy = new Map(input.stale.map((s) => [s.itemId, s]));
    const phases = input.plan.filter((i) => i.type === "phase");
    for (const p of phases) {
        const work = input.plan.filter((i) => i.parentId === p.id && i.type !== "phase" && i.status !== "cancelled");
        const open = work.filter((i) => i.status !== "done");
        if (!open.length) continue;
        const stale = open.filter((i) => staleBy.get(i.id)?.kind === "stale");
        const late = open.filter((i) => staleBy.get(i.id)?.kind === "not_started");
        const overdue = open.filter((i) => i.endDate && i.endDate < input.today);
        const end = work.reduce<string | null>((m, i) => (i.endDate && (!m || i.endDate > m) ? i.endDate : m), null);
        const bits: string[] = [];
        if (stale.length)
            bits.push(
                `${stale.length} of the ${work.length} items have had no update for ${Math.min(...stale.map((s) => staleBy.get(s.id)!.days))} or more working days`,
            );
        if (late.length) bits.push(`${late.length} should have started and haven't`);
        if (overdue.length) bits.push(`${overdue.length} are past their end date`);
        if (!bits.length) continue;
        const left = end ? wd(end) : null;
        add(
            `In ${p.title}, ${bits.join(", ")}${end ? `; ${p.title} ends ${end}${left !== null && left >= 0 ? ` (${left} working days away)` : " (already past)"}` : ""}.`,
            `${base}/plan?item=${p.id}`,
        );
    }
    // Critical path work that is late, named one by one (it moves the end date).
    for (const i of input.plan) {
        if (!input.critical.has(i.id) || i.status === "done" || i.type === "phase") continue;
        const s = staleBy.get(i.id);
        const overdue = i.endDate && i.endDate < input.today;
        if (!s && !overdue) continue;
        add(
            `"${i.title}" is on the critical path and ${overdue ? `was due ${i.endDate}` : s!.kind === "stale" ? `has had no update for ${s!.days} working days` : `hasn't started ${s!.days} working days after its start`}.`,
            `${base}/plan?item=${i.id}`,
        );
    }
    // Unowned work starting within 10 working days.
    const soon = input.plan.filter(
        (i) => i.type !== "phase" && !i.ownerId && i.status === "not_started" && i.startDate && i.startDate >= input.today && wd(i.startDate) <= 10,
    );
    if (soon.length)
        add(
            `${soon.length} item${soon.length === 1 ? "" : "s"} starting in the next 10 working days ha${soon.length === 1 ? "s" : "ve"} no owner: ${soon
                .slice(0, 5)
                .map((i) => i.title)
                .join(", ")}.`,
            `${base}/plan`,
        );

    for (const r of input.register.filter((x) => isOpenStatus(x.status)))
        add(
            `Already in the register: ${r.type} "${r.title}"${r.severity ? `, ${r.severity}` : r.likelihood && r.impact ? `, ${r.likelihood} likelihood, ${r.impact} impact` : ""}.`,
            `${base}/risks?item=${r.id}`,
        );
    for (const g of input.gaps) add(`Coordination gap: ${g.text}${g.detail ? ` (${g.detail})` : ""}.`, `${base}/team/gaps`);
    for (const c of input.changes)
        add(`${c.code} ${c.title} is ${c.status}${c.endEffect ? ` and moves the end by ${c.endEffect} working days` : ""}.`, `${base}/changes`);
    for (const a of input.clientActions)
        add(`Client action for ${a.owner}: ${a.title}${a.dueDate ? `, due ${a.dueDate}` : ""}${a.overdue ? ", overdue" : ""}.`, `${base}/team/actions`);
    for (const x of input.summary.assumptions.slice(0, 15)) add(`Assumption in the documents: ${x}`, `${base}/documents?tab=summary`);
    for (const x of input.summary.exclusions.slice(0, 10)) add(`Out of scope in the documents: ${x}`, `${base}/documents?tab=summary`);
    for (const x of input.summary.openGaps.slice(0, 10)) add(`Open requirement gap: ${x}`, `${base}/documents?tab=gaps`);
    return facts;
}

export const factsHash = (facts: readonly ScanFact[]) => fingerprint(facts.map((f) => f.text).join("\n"));

export const scanSchema = z.object({
    risks: z
        .array(
            z.object({
                title: z.string().max(200),
                reason: z.string().max(600),
                factIds: z.array(z.string().max(8)).max(8),
                likelihood: z.enum(["low", "medium", "high"]),
                impact: z.enum(["low", "medium", "high"]),
            }),
        )
        .max(10),
});

export const SCAN_SYSTEM = [
    "You help a project manager see risks coming. You get numbered facts about one project.",
    "Suggest at most 7 risks the facts point to: things that could go wrong next, not things that already happened.",
    "Every risk must cite the facts it rests on by id (F1, F2...). Never use anything that is not in the facts.",
    "Do not repeat a risk that is already in the register, or one listed as dismissed.",
    "Title: short, plain, starts with what could happen. Reason: one or two sentences quoting the numbers in the facts.",
    "Likelihood and impact: low, medium or high, from the facts. If nothing points to a real risk, return an empty list.",
].join(" ");

export type ScanSuggestion = {
    key: string;
    title: string;
    reason: string;
    factIds: string[];
    likelihood: Level;
    impact: Level;
    /** Fingerprint of the facts it rests on: a dismissal holds while these read the same. */
    signature: string;
    state: "open" | "kept" | "dismissed";
    riskId: string | null;
};

const norm = (s: string) =>
    s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();

/**
 * Keeps suggestions that cite real facts, aren't already in the register and weren't dismissed
 * on the same facts. At most 7 (M10.05).
 */
export function checkScan(
    out: z.infer<typeof scanSchema>,
    facts: readonly ScanFact[],
    register: readonly { title: string; status: string }[],
    dismissed: ReadonlySet<string>,
): ScanSuggestion[] {
    const byId = new Map(facts.map((f) => [f.id, f]));
    const existing = new Set(register.filter((r) => isOpenStatus(r.status as RiskItem["status"])).map((r) => norm(r.title)));
    const result: ScanSuggestion[] = [];
    for (const r of out.risks) {
        const ids = [...new Set(r.factIds.map((f) => f.toUpperCase()))].filter((f) => byId.has(f));
        if (!ids.length || !r.title.trim() || existing.has(norm(r.title))) continue;
        const signature = suggestionSignature(ids.map((i) => byId.get(i)!.text));
        if (dismissed.has(signature) || result.some((x) => x.signature === signature || norm(x.title) === norm(r.title))) continue;
        result.push({
            key: signature,
            title: r.title.trim(),
            reason: r.reason.trim(),
            factIds: ids,
            likelihood: r.likelihood,
            impact: r.impact,
            signature,
            state: "open",
            riskId: null,
        });
        if (result.length === 7) break;
    }
    return result;
}

export const suggestionSignature = (factTexts: readonly string[]) => fingerprint([...factTexts].sort().join("\n"));
