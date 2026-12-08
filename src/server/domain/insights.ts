import { z } from "zod";
import type { Reading } from "@/server/domain/document-reading";
import type { Gap } from "@/server/domain/documents";
import { HEALTH_LABEL, type HealthView } from "@/server/domain/health";
import type { ApprovalCheck, PlanItem } from "@/server/domain/plan";
import type { SetupItem } from "@/server/domain/project";

/**
 * What Hourswise knows about one project, as numbered facts with their sources (M05.06 to M05.08).
 * The AI summary, the assistant and next steps are all built from this brief: stored data only,
 * never a document read again, and only what the viewer may see (budget left out for those who can't).
 */

export type Fact = {
    id: string;
    text: string;
    source: string;
    link: string | null;
    kind: "project" | "health" | "plan" | "document" | "gap" | "setup" | "register" | "decision" | "action";
};
export type Brief = { facts: Fact[]; hash: string };

export type BriefInput = {
    project: {
        id: string;
        name: string;
        kind: "client" | "internal";
        clientName: string | null;
        status: string;
        startDate: string | null;
        endDate: string | null;
        budgetAmount: number | null;
        budgetCurrency: string | null;
        budgetNote: string | null;
    };
    canSeeBudget: boolean;
    health: HealthView;
    healthNote: string | null;
    plan: PlanItem[];
    owners: ReadonlyMap<string, string>;
    outstanding: ApprovalCheck["outstanding"];
    readings: { documentId: string | null; title: string; reading: Reading }[];
    gaps: Gap[];
    setup: SetupItem[];
    today: string;
    /** Open risks, issues and blockers (Spec C M10). */
    register?: { id: string; type: "risk" | "issue" | "blocker"; title: string; owner: string | null; waitingOn: string | null; targetDate: string | null }[];
    /** Decisions from the project log, newest first (Spec C M09.01). */
    decisions?: { id: string; title: string; occurredOn: string; decidedBy: string | null }[];
    /** Open actions, the team's and the client's (Spec C M09.02, Spec D M14). */
    actions?: { id: string; title: string; owner: string | null; dueDate: string | null; forClient: boolean; status: string }[];
};

const MAX_FACTS = 260;

/** A short, stable fingerprint (FNV-1a) of the brief, to tell whether a saved summary is out of date. */
export function fingerprint(text: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
}

export function buildBrief(input: BriefInput): Brief {
    const facts: Fact[] = [];
    const p = input.project;
    const add = (kind: Fact["kind"], text: string, source: string, link: string | null) =>
        facts.length < MAX_FACTS && facts.push({ id: `S${facts.length + 1}`, text, source, link, kind });
    const base = `/projects/${p.id}`;

    add(
        "project",
        `${p.name} is ${p.kind === "internal" ? "an internal project" : `a client project for ${p.clientName ?? "a client"}`}, status ${p.status}. Dates: ${p.startDate ?? "start not set"} to ${p.endDate ?? "end not set"}.`,
        "Project details",
        base,
    );
    if (input.canSeeBudget && (p.budgetAmount !== null || p.budgetNote))
        add("project", `Budget: ${p.budgetAmount !== null ? `${p.budgetCurrency ?? ""} ${p.budgetAmount}`.trim() : p.budgetNote}.`, "Project details", base);

    const h = input.health;
    add(
        "health",
        `Health: ${HEALTH_LABEL[h.level]}${h.reasons.length ? `. Reasons: ${h.reasons.map((r) => r.text).join("; ")}` : ""}.`,
        "Project health",
        base,
    );
    if (h.progress.planned !== null) add("health", `Progress: ${h.progress.planned}% planned by today, ${h.progress.actual}% done.`, "Project health", base);
    if (h.progress.daysAhead !== null)
        add(
            "health",
            `End date: forecast ${h.progress.forecastEnd}, baseline ${h.progress.baselineEnd} (${h.progress.daysAhead >= 0 ? `${h.progress.daysAhead} working days ahead` : `${-h.progress.daysAhead} working days behind`}).`,
            "Project health",
            base,
        );
    if (input.healthNote) add("health", `PM's note on health: ${input.healthNote}`, "Project health", base);

    for (const r of input.register ?? [])
        add(
            "register",
            `Open ${r.type}: ${r.title}${r.owner ? `, owner ${r.owner}` : ""}${r.waitingOn ? `, waiting on the ${r.waitingOn}` : ""}${r.targetDate ? `, target ${r.targetDate}` : ""}.`,
            `Risks: ${r.title}`,
            `${base}/risks?item=${r.id}`,
        );
    for (const a of input.actions ?? [])
        add(
            "action",
            `Open ${a.forClient ? "client action" : "action"}: ${a.title}${a.owner ? `, owner ${a.owner}` : ", no owner"}${a.dueDate ? `, due ${a.dueDate}` : ""}${a.status === "waiting" ? ", waiting for the team to confirm" : ""}.`,
            `Actions: ${a.title}`,
            `${base}/team/actions?action=${a.id}`,
        );
    for (const d of (input.decisions ?? []).slice(0, 30))
        add(
            "decision",
            `Decision on ${d.occurredOn}: ${d.title}${d.decidedBy ? ` (decided by ${d.decidedBy})` : ""}.`,
            `Decision log: ${d.title}`,
            `${base}/communication`,
        );

    const phases = new Map(input.plan.filter((i) => i.type === "phase").map((i) => [i.id, i.title]));
    const work = input.plan.filter((i) => i.type !== "phase").sort((a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? ""));
    for (const i of work) {
        const owner = i.ownerId ? (input.owners.get(i.ownerId) ?? "someone") : i.ownerRole ? `unassigned (${i.ownerRole})` : "no owner";
        const when = i.type === "milestone" ? `on ${i.startDate ?? "no date"}` : `${i.startDate ?? "?"} to ${i.endDate ?? "?"}`;
        add(
            "plan",
            `${i.type[0].toUpperCase()}${i.type.slice(1)} "${i.title}" in ${phases.get(i.parentId ?? "") ?? "the plan"}: ${when}, ${i.status.replace("_", " ")}, ${owner}.`,
            `Plan: ${i.title}`,
            `${base}/plan?item=${i.id}`,
        );
    }
    for (const o of input.outstanding) add("plan", `Open planning item: ${o.text}`, "Plan", `${base}/plan${o.itemIds[0] ? `?item=${o.itemIds[0]}` : ""}`);

    for (const r of input.readings) {
        const src = (where: string | null | undefined) => `${r.title}${where ? `, ${where}` : ""}`;
        const link = r.documentId ? `${base}/documents/${r.documentId}` : `${base}/documents`;
        const x = r.reading;
        if (x.scopeSummary) add("document", `Scope: ${x.scopeSummary.value}`, src(x.scopeSummary.where), link);
        for (const d of x.deliverables) add("document", `Deliverable: ${d.text}`, src(d.where), link);
        for (const m of x.milestones) add("document", `Milestone in the document: ${m.title}${m.date ? ` on ${m.date}` : ""}`, src(m.where), link);
        for (const d of x.startDates) add("document", `Start date in the document: ${d.value}`, src(d.where), link);
        for (const d of x.endDates) add("document", `End date in the document: ${d.value}`, src(d.where), link);
        if (input.canSeeBudget) for (const b of x.budgets) add("document", `Fee or budget in the document: ${b.asWritten}`, src(b.where), link);
        for (const q of x.requirements) add("document", `Requirement: ${q.text}`, src(q.where), link);
        for (const a of x.assumptions) add("document", `Assumption: ${a.text}`, src(a.where), link);
        for (const e of x.exclusions) add("document", `Out of scope: ${e.text}`, src(e.where), link);
        for (const pp of x.people)
            add("document", `Person: ${pp.name}${pp.role ? `, ${pp.role}` : ""}${pp.side === "client" ? " (client)" : ""}`, src(pp.where), link);
    }
    for (const g of input.gaps.filter((x) => x.status === "open" || x.status === "suggested"))
        add(
            "gap",
            `Open ${g.type} gap${g.importance === "blocks_start" ? " that blocks the start" : ""}: ${g.text}${g.clientAnswer ? ` Client answered: ${g.clientAnswer}` : ""}`,
            "Requirement gaps",
            `${base}/documents?tab=gaps`,
        );
    for (const s of input.setup.filter((x) => !x.done)) add("setup", `Setup not finished: ${s.title}`, "Setup", base);

    const text = facts.map((f) => `${f.text}|${f.source}`).join("\n");
    return { facts, hash: fingerprint(text.replace(/Progress: \d+% planned by today/, "Progress")) };
}

export const briefAsText = (b: Brief) => b.facts.map((f) => `[${f.id}] ${f.text} (source: ${f.source})`).join("\n");

/* -------------------------------- Assistant (M05.07) -------------------------------- */

export const ASSISTANT_SYSTEM = [
    "You answer questions about one project for the people working on it, in Hourswise, a tool for project managers.",
    "Answer only from the numbered facts given. Never use outside or general knowledge. If the question is not about this project, say politely that you can only answer questions about this project.",
    "If the facts don't contain the answer, set found to false and say so plainly in one sentence. Never guess.",
    "Keep answers short: one to four plain sentences, no headings, no dashes.",
    "sources lists the fact ids you used, like S4. Every answer that uses a fact cites it.",
    "You can't change anything. When the person wants something done, say which screen does it.",
].join(" ");

export const assistantSchema = z.object({
    answer: z.string().trim().min(1).max(2000),
    found: z.boolean().catch(true),
    sources: z.array(z.string()).max(8).catch([]),
});

/** Without AI: the facts that share the most words with the question (M05.07 fallback). */
export function searchBrief(brief: Brief, question: string, limit = 5): Fact[] {
    const words = new Set(
        question
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter((w) => w.length > 2 && !STOP.has(w)),
    );
    if (!words.size) return [];
    return brief.facts
        .map((f) => ({
            f,
            score: f.text
                .toLowerCase()
                .split(/[^a-z0-9]+/)
                .filter((w) => words.has(w)).length,
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((x) => x.f);
}
const STOP = new Set([
    "the",
    "and",
    "for",
    "what",
    "when",
    "who",
    "how",
    "did",
    "does",
    "about",
    "with",
    "this",
    "that",
    "are",
    "was",
    "our",
    "project",
    "is",
    "of",
]);

/* -------------------------------- Summary (M05.06) -------------------------------- */

export const SUMMARY_SYSTEM = [
    "You write a short status summary of one project for its PM or a leader, in Hourswise.",
    "Use only the numbered facts. Never invent progress, dates, people or risks.",
    "Write 5 to 8 short plain lines, no headings, no dashes, no bullets symbols: line 1 is the status in one sentence;",
    "then what moved since the last summary (if a last summary is given; otherwise skip that line); then risks and blockers;",
    "then what's next; then what needs the PM. Say plainly when something isn't known yet.",
].join(" ");

/* -------------------------------- Next steps (M05.08) -------------------------------- */

export type StepAction = { kind: "plan" | "plan_item" | "gaps" | "team" | "setup" | "documents" | "approve" | "shift"; itemId?: string | null; href?: string };
export type NextStep = { key: string; title: string; reason: string; source: string; action: StepAction };

/** Candidate steps worked out by rule from the facts; AI only picks and words the best three. */
export function stepCandidates(
    input: Pick<BriefInput, "health" | "outstanding" | "gaps" | "setup" | "plan"> & { approved: boolean; flagged: string[] },
): NextStep[] {
    const out: NextStep[] = [];
    const blocking = input.gaps.filter((g) => (g.status === "open" || g.status === "suggested") && g.importance === "blocks_start");
    for (const r of input.health.reasons.filter((x) => x.itemId).slice(0, 2))
        out.push({
            key: `reason:${r.itemId}`,
            title: `Look at ${input.plan.find((i) => i.id === r.itemId)?.title ?? "this item"}`,
            reason: r.text,
            source: "Project health",
            action: { kind: "plan_item", itemId: r.itemId },
        });
    if (input.flagged.length)
        out.push({
            key: "shift",
            title: "Shift the work that now starts too early",
            reason: `${input.flagged.length} item${input.flagged.length > 1 ? "s start" : " starts"} before the work ${input.flagged.length > 1 ? "they wait" : "it waits"} on finishes`,
            source: "Plan",
            action: { kind: "shift" },
        });
    if (blocking.length)
        out.push({
            key: "gaps",
            title: "Resolve the gaps that block the start",
            reason: `${blocking.length} gap${blocking.length > 1 ? "s block" : " blocks"} the start: ${blocking[0].text}`,
            source: "Requirement gaps",
            action: { kind: "gaps" },
        });
    for (const o of input.outstanding) {
        if (o.code === "no_owner")
            out.push({
                key: "owners",
                title: "Assign owners to the open tasks",
                reason: o.text,
                source: "Plan",
                action: { kind: "plan_item", itemId: o.itemIds[0] ?? null },
            });
        if (o.code === "requirements")
            out.push({ key: "requirements", title: "Plan work for every requirement", reason: o.text, source: "Plan", action: { kind: "plan" } });
        if (o.code === "unreviewed")
            out.push({ key: "review", title: "Finish reviewing the AI draft", reason: o.text, source: "Plan", action: { kind: "plan" } });
    }
    if (!input.approved && input.plan.some((i) => i.type !== "phase"))
        out.push({
            key: "approve",
            title: "Approve the plan",
            reason: "Progress and health are measured once the plan is approved",
            source: "Plan",
            action: { kind: "approve" },
        });
    if (!input.plan.some((i) => i.type !== "phase"))
        out.push({ key: "plan", title: "Build the plan", reason: "The project has no plan yet", source: "Plan", action: { kind: "plan" } });
    for (const s of input.setup.filter((x) => !x.done).slice(0, 2))
        out.push({ key: `setup:${s.key}`, title: s.title, reason: s.description, source: "Setup", action: { kind: "setup", href: s.action?.href } });
    const seen = new Set<string>();
    return out.filter((s) => !seen.has(s.key) && seen.add(s.key));
}

export const NEXT_STEPS_SYSTEM = [
    "You help a PM decide what to do next on one project, in Hourswise.",
    "From the numbered candidate steps, pick up to 3 that matter most now, most important first. Use only candidates; never invent a step.",
    "For each, rewrite the reason as one short plain sentence that names the specific thing and its effect, using only the facts. No dashes.",
    'Return {"steps":[{"candidate":"C1","reason":""}]}.',
].join(" ");

export const nextStepsSchema = z.object({
    steps: z
        .array(z.object({ candidate: z.string(), reason: z.string().trim().min(1).max(300) }))
        .max(3)
        .catch([]),
});

export function stepLink(projectId: string, action: StepAction): string {
    const base = `/projects/${projectId}`;
    switch (action.kind) {
        case "plan_item":
            return action.itemId ? `${base}/plan?item=${action.itemId}` : `${base}/plan`;
        case "gaps":
            return `${base}/documents?tab=gaps`;
        case "team":
            return `${base}/team`;
        case "documents":
            return `${base}/documents`;
        case "setup":
            return action.href?.startsWith("/") ? action.href : `${base}#setup`;
        case "approve":
            return `${base}/plan?approve=1`;
        case "shift":
            return `${base}/plan`;
        default:
            return `${base}/plan`;
    }
}
