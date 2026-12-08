import { z } from "zod";
import { isCurrency } from "@/lib/currencies";
import { nearClientMatch } from "@/server/domain/people";
import { type SetupValues, parseAmount } from "@/server/domain/project";

/**
 * What Hourswise understood from one document (M05.01.S2, M06.04). AI reads a document once
 * into this shape; filling project details, the project summary, gaps and plan drafting all
 * reuse it, so no later feature pays to read the document again.
 *
 * AI reports every value it found with where it found it. Choosing between values is done
 * here, in code, so contradictions are never settled silently by the model.
 */

const str = (max: number) => z.string().trim().max(max);
const where = z
    .string()
    .trim()
    .nullable()
    .optional()
    .catch(null)
    .transform((v) => (v ? v.slice(0, 120) : null));
const confidence = z.enum(["high", "medium", "low"]).catch("medium");
/** An optional value: anything unusable becomes null instead of failing the whole reading. */
const nullable = <T extends z.ZodTypeAny>(s: T) =>
    z.preprocess((v) => (s.safeParse(v).success ? v : null), s.nullable().optional()).transform((v) => (v ?? null) as z.infer<T> | null);
/** A list: unusable entries are dropped, the rest kept (AI output is checked, never trusted whole). */
const list = <T extends z.ZodTypeAny>(s: T, max: number) =>
    z.preprocess(
        (v) =>
            (Array.isArray(v) ? v : [])
                .flatMap((item) => {
                    const r = s.safeParse(item);
                    return r.success ? [r.data] : [];
                })
                .slice(0, max),
        z.array(z.custom<z.infer<T>>()),
    );
const squash = (t: string) =>
    t
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
/** A list of statements, each once: a statement AI repeats word for word is kept the first time only (M06.07). */
const distinct = <T extends z.ZodType<{ text: string }>>(s: T, max: number) =>
    list(s, max).transform((items) => {
        const seen = new Set<string>();
        return items.filter((i) => {
            const k = squash((i as { text: string }).text);
            return seen.has(k) ? false : (seen.add(k), true);
        });
    });

/** A fact: { value, where, confidence }. A bare value, or "text"/"date" instead of "value", is accepted too. */
const fact = <T extends z.ZodTypeAny>(value: T) =>
    z.preprocess((v) => {
        if (v === null || v === undefined) return v;
        if (typeof v !== "object" || Array.isArray(v)) return { value: v };
        const o = v as Record<string, unknown>;
        return "value" in o ? o : { ...o, value: o.date ?? o.text ?? o.name };
    }, z.object({ value, where, confidence }));

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * A calendar date as YYYY-MM-DD, or null. Accepts the forms documents and AI actually use:
 * "2027-01-05", "2027-01-05T00:00:00Z", "5 January 2027", "5th Jan, 2027", "January 5, 2027".
 * Numeric forms like 05/01/2027 are refused: day and month can't be told apart.
 */
export function normaliseDate(input: unknown): string | null {
    if (typeof input !== "string") return null;
    const text = input.trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
    let y: number;
    let m: number;
    let d: number;
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[t ][\d:.]+z?)?$/.exec(text);
    const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)\.? (\d{4})$/.exec(text);
    const monthFirst = /^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)? (\d{4})$/.exec(text);
    const month = (word: string) => (word.length >= 3 ? MONTHS.findIndex((x) => word.startsWith(x)) + 1 : 0);
    if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    else if (dayFirst) [y, m, d] = [Number(dayFirst[3]), month(dayFirst[2]), Number(dayFirst[1])];
    else if (monthFirst) [y, m, d] = [Number(monthFirst[3]), month(monthFirst[1]), Number(monthFirst[2])];
    else return null;
    const date = new Date(Date.UTC(y, m - 1, d));
    if (m < 1 || date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const isoDate = z.preprocess((v) => normaliseDate(v) ?? v, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date"));
/** "where" for gaps: a list of places; a single place is accepted too. */
const places = z.preprocess((v) => (typeof v === "string" ? [v] : v), z.unknown());

export const DOCUMENT_KINDS = ["sow", "prd", "proposal", "contract", "brief", "meeting_notes", "other"] as const;
export const GAP_TYPES = ["missing", "unclear", "conflicting", "assumption"] as const;
export const GAP_IMPORTANCE = ["blocks_start", "important", "minor"] as const;

export const readingSchema = z.object({
    isProjectDocument: z.boolean().catch(true),
    notProjectReason: nullable(str(300)),
    documentKind: z.enum(DOCUMENT_KINDS).catch("other"),
    projectName: nullable(fact(str(160).min(1))),
    clientName: nullable(fact(str(160).min(1))),
    projectKind: nullable(fact(z.enum(["client", "internal"]))),
    scopeSummary: nullable(fact(str(4000).min(1))),
    startDates: list(fact(isoDate), 6),
    endDates: list(fact(isoDate), 6),
    durationText: nullable(fact(str(120))),
    budgets: list(
        z.object({
            amount: z
                .number()
                .nonnegative()
                .nullable()
                .optional()
                .catch(null)
                .transform((v) => v ?? null),
            currency: nullable(str(3)),
            asWritten: str(200).min(1),
            where,
            confidence,
        }),
        6,
    ),
    clientTimezone: nullable(fact(str(64).min(1))),
    deliverables: distinct(z.object({ text: str(300).min(1), where }), 60),
    milestones: list(z.object({ title: str(200).min(1), date: nullable(isoDate), where }), 40),
    people: list(
        z.object({
            name: str(120).min(1),
            email: nullable(str(254)),
            role: nullable(str(120)),
            side: z.enum(["client", "internal", "unknown"]).catch("unknown"),
            where,
        }),
        30,
    ),
    requirements: distinct(z.object({ text: str(500).min(1), priority: nullable(z.enum(["must", "should", "could"])), where }), 120),
    assumptions: distinct(z.object({ text: str(400).min(1), where }), 40),
    exclusions: distinct(z.object({ text: str(400).min(1), where }), 40),
    gaps: list(
        z.preprocess(
            (v) =>
                v && typeof v === "object" && !("text" in v)
                    ? { ...v, text: (v as Record<string, unknown>).description ?? (v as Record<string, unknown>).issue }
                    : v,
            z.object({
                type: z.preprocess((t) => (typeof t === "string" ? t.toLowerCase() : t), z.enum(GAP_TYPES).catch("unclear")),
                text: str(400).min(1),
                where: places.pipe(list(str(120), 4)),
                importance: z.enum(GAP_IMPORTANCE).catch("important"),
            }),
        ),
        40,
    ),
    unreadParts: list(str(160), 40),
});
export type Reading = z.infer<typeof readingSchema>;

/** A reading as stored: one per document version. */
export type StoredReading = {
    id: string;
    fileName: string;
    outcome: "read" | "not_project" | "unreadable";
    reading: Reading | null;
};

/* ------------------------------ The prompt for one read ------------------------------ */

export const READING_SYSTEM = [
    "You read one project document (an SOW, PRD, proposal, contract or brief) for Hourswise, a tool for project managers, and record what it says.",
    "Only record what the document states. Never invent names, dates, amounts, people or requirements. Use null or an empty list when something is not stated.",
    'Every value gets \'where\': the page ("page 3") for PDFs, or the section heading or number ("section 4.2 Fees") for other documents.',
    "If the document states a value more than once with different values (two start dates, two fees), list every value with its place. Do not choose between them.",
    "Dates are YYYY-MM-DD. A date with only a month or a duration (\"8 weeks\") is not a date: put it in durationText and add an 'unclear' gap.",
    "budgets: one entry per stated total fee or budget. amount is a plain number (48000 for $48k) or null when not a number (TBD). currency is an ISO code or null. asWritten is the text as written.",
    "projectKind is 'internal' when the work is for the writer's own organisation, 'client' when delivered to an external client.",
    "scopeSummary: what the project delivers, under 150 words, as Markdown with at most one level of bullets. No headings.",
    "requirements: distinct requirements only. When the same requirement appears twice, list it once. Ignore legal boilerplate.",
    "people: people named in the document. side is 'client' for the client's people.",
    "gaps: important things a PM would expect but the document does not state (missing), states vaguely (unclear), states in two incompatible ways (conflicting, with both places in 'where'), or asks to be confirmed (assumption). importance 'blocks_start' only when work cannot begin without it.",
    "If the document is not a project document (meeting minutes, a newsletter, an invoice), set isProjectDocument to false, give a short notProjectReason, and leave everything else empty.",
    "unreadParts lists pages or sections you could not read. Never skip a page silently.",
    "Write in plain short sentences without dashes.",
].join(" ");

/** The exact answer shape. Without it the model guesses shapes, and the checker drops what doesn't fit. */
const READING_SHAPE = `{
  "isProjectDocument": true,
  "notProjectReason": null,
  "documentKind": "sow | prd | proposal | contract | brief | meeting_notes | other",
  "projectName": { "value": "text", "where": "section 1", "confidence": "high | medium | low" },
  "clientName": { "value": "text", "where": "...", "confidence": "..." },
  "projectKind": { "value": "client | internal", "where": "...", "confidence": "..." },
  "scopeSummary": { "value": "Markdown, under 150 words", "where": "...", "confidence": "..." },
  "startDates": [{ "value": "YYYY-MM-DD", "where": "...", "confidence": "..." }],
  "endDates": [{ "value": "YYYY-MM-DD", "where": "...", "confidence": "..." }],
  "durationText": { "value": "8 weeks", "where": "...", "confidence": "..." },
  "budgets": [{ "amount": 48000, "currency": "USD", "asWritten": "USD 48,000 plus tax", "where": "...", "confidence": "..." }],
  "clientTimezone": { "value": "Europe/Stockholm", "where": "...", "confidence": "..." },
  "deliverables": [{ "text": "...", "where": "..." }],
  "milestones": [{ "title": "...", "date": "YYYY-MM-DD or null", "where": "..." }],
  "people": [{ "name": "...", "email": null, "role": null, "side": "client | internal | unknown", "where": "..." }],
  "requirements": [{ "text": "...", "priority": "must | should | could | null", "where": "..." }],
  "assumptions": [{ "text": "...", "where": "..." }],
  "exclusions": [{ "text": "...", "where": "..." }],
  "gaps": [{ "type": "missing | unclear | conflicting | assumption", "text": "...", "where": ["section 2", "section 7"], "importance": "blocks_start | important | minor" }],
  "unreadParts": ["page 4"]
}`;

export const READING_PROMPT = [
    "Read the attached document and return one JSON object in exactly this shape. Use null for a single value that is not stated and [] for an empty list.",
    READING_SHAPE,
    'The project\'s own start and end ("Project start", "Go live", "ends on") go in startDates and endDates, even when they also appear as milestones.',
    "Check the document against itself and add a 'conflicting' gap for every contradiction: dates that are impossible, two different fees, counts that disagree, something both in and out of scope.",
    "Keep every text short: one sentence per deliverable, requirement, assumption, exclusion and gap. List at most 60 requirements; merge repeats and near repeats. clientTimezone is an IANA zone, only when the client's location is stated.",
].join("\n\n");

/* ------------------------------ Fill details (M05.01.S2) ------------------------------ */

export type Suggestion<T> = { value: T; source: string; confidence: "high" | "medium" | "low" };

export type FillResult = {
    /** Every document read was not a project document: nothing is filled. */
    notProject: boolean;
    notProjectFiles: string[];
    unreadableFiles: string[];
    suggestions: {
        name?: Suggestion<string>;
        kind?: Suggestion<"client" | "internal">;
        scopeSummary?: Suggestion<string>;
        startDate?: Suggestion<string>;
        endDate?: Suggestion<string>;
        budgetAmount?: Suggestion<string>;
        budgetCurrency?: Suggestion<string>;
        budgetNote?: Suggestion<string>;
        clientTimezone?: Suggestion<string>;
        deliverables?: Suggestion<string[]>;
    };
    /** The client from the documents: an existing organisation, or a new one to suggest (never created here). */
    client: { orgId: string; name: string; source: string } | { newName: string; source: string } | null;
    /** Two different budgets: left empty, both shown for the PM to choose. */
    budgetChoices: { amount: number | null; currency: string | null; asWritten: string; source: string }[];
    /** Client people named in the documents, offered as suggested client contacts on the People step. */
    contacts: { name: string; email: string | null; role: string | null; source: string }[];
    gaps: { type: (typeof GAP_TYPES)[number]; text: string; sources: string[]; importance: (typeof GAP_IMPORTANCE)[number] }[];
    /** Plain lines for Review: contradictions and things left empty on purpose. */
    problems: string[];
    unreadParts: string[];
};

const KIND_ORDER: Record<(typeof DOCUMENT_KINDS)[number], number> = { sow: 0, contract: 1, proposal: 2, prd: 3, brief: 4, other: 5, meeting_notes: 6 };
const LABEL: Record<(typeof DOCUMENT_KINDS)[number], string> = {
    sow: "SOW",
    contract: "contract",
    proposal: "proposal",
    prd: "PRD",
    brief: "brief",
    other: "document",
    meeting_notes: "notes",
};

const sourceOf = (file: string, w: string | null | undefined) => (w ? `${file}, ${w}` : file);

/**
 * Merges the readings of the uploaded documents into suggestions for the steps.
 * Rules (M05.01.S2 edge cases): an impossible date range fills neither date; two different
 * values fill nothing and are listed; a client that matches no organisation is only suggested.
 */
export function fillFromReadings(readings: StoredReading[], clients: readonly { id: string; name: string }[]): FillResult {
    const read = readings
        .filter((r): r is StoredReading & { reading: Reading } => r.outcome === "read" && r.reading !== null && r.reading.isProjectDocument)
        .sort((a, b) => KIND_ORDER[a.reading.documentKind] - KIND_ORDER[b.reading.documentKind]);
    const result: FillResult = {
        notProject: read.length === 0 && readings.some((r) => r.outcome === "not_project"),
        notProjectFiles: readings.filter((r) => r.outcome === "not_project").map((r) => r.fileName),
        unreadableFiles: readings.filter((r) => r.outcome === "unreadable").map((r) => r.fileName),
        suggestions: {},
        client: null,
        budgetChoices: [],
        contacts: [],
        gaps: [],
        problems: [],
        unreadParts: [],
    };
    if (read.length === 0) return result;

    const first = <K extends "projectName" | "clientName" | "projectKind" | "scopeSummary" | "clientTimezone">(key: K) => {
        for (const r of read) {
            const f = r.reading[key];
            if (f && String(f.value).trim()) return { f: f as NonNullable<Reading[K]>, file: r.fileName };
        }
        return null;
    };

    const name = first("projectName");
    if (name) result.suggestions.name = { value: String(name.f.value), source: sourceOf(name.file, name.f.where), confidence: name.f.confidence };
    const scope = first("scopeSummary");
    if (scope) result.suggestions.scopeSummary = { value: String(scope.f.value), source: sourceOf(scope.file, scope.f.where), confidence: scope.f.confidence };
    const tz = first("clientTimezone");
    if (tz) result.suggestions.clientTimezone = { value: String(tz.f.value), source: sourceOf(tz.file, tz.f.where), confidence: tz.f.confidence };

    const clientName = first("clientName");
    const kindFact = first("projectKind");
    const kind: "client" | "internal" | null = kindFact ? (kindFact.f.value as "client" | "internal") : clientName ? "client" : null;
    if (kind)
        result.suggestions.kind = { value: kind, source: sourceOf((kindFact ?? clientName)!.file, (kindFact ?? clientName)!.f.where), confidence: "medium" };
    if (clientName && kind !== "internal") {
        const source = sourceOf(clientName.file, clientName.f.where);
        const match = nearClientMatch(String(clientName.f.value), clients);
        result.client = match ? { orgId: match.id, name: match.name, source } : { newName: String(clientName.f.value), source };
    }

    // Dates: every stated value across documents; more than one different value fills nothing.
    const dates = (key: "startDates" | "endDates") => {
        const byValue = new Map<string, string[]>();
        for (const r of read) for (const f of r.reading[key]) byValue.set(f.value, [...(byValue.get(f.value) ?? []), sourceOf(r.fileName, f.where)]);
        return byValue;
    };
    const starts = dates("startDates");
    const ends = dates("endDates");
    const label = (k: string) => (k === "startDates" ? "start date" : "end date");
    for (const [key, values] of [
        ["startDates", starts],
        ["endDates", ends],
    ] as const) {
        if (values.size > 1) {
            const list = [...values.entries()].map(([d, s]) => `${d} (${s[0]})`).join(" and ");
            result.problems.push(`The documents give different ${label(key)}s: ${list}. Choose one.`);
            result.gaps.push({
                type: "conflicting",
                text: `Different ${label(key)}s: ${list}.`,
                sources: [...values.values()].map((s) => s[0]),
                importance: "blocks_start",
            });
        }
    }
    const start = starts.size === 1 ? [...starts.entries()][0] : null;
    const end = ends.size === 1 ? [...ends.entries()][0] : null;
    if (start && end && end[0] < start[0]) {
        const doc = read.find((r) => r.reading.endDates.some((f) => f.value === end[0]))!;
        result.problems.push(`The ${LABEL[doc.reading.documentKind]} gives an end date before the start date.`);
        result.gaps.push({
            type: "conflicting",
            text: `The end date ${end[0]} is before the start date ${start[0]}.`,
            sources: [start[1][0], end[1][0]],
            importance: "blocks_start",
        });
    } else {
        if (start) result.suggestions.startDate = { value: start[0], source: start[1][0], confidence: "high" };
        if (end) result.suggestions.endDate = { value: end[0], source: end[1][0], confidence: "high" };
    }

    // Budget: one clear amount fills it; two different amounts fill nothing and are offered as a choice.
    const budgets = read.flatMap((r) => r.reading.budgets.map((b) => ({ ...b, source: sourceOf(r.fileName, b.where) })));
    const amounts = new Map<string, (typeof budgets)[number]>();
    for (const b of budgets) if (b.amount !== null) amounts.set(`${b.amount}:${b.currency ?? ""}`, amounts.get(`${b.amount}:${b.currency ?? ""}`) ?? b);
    if (amounts.size > 1) {
        result.budgetChoices = [...amounts.values()].map((b) => ({ amount: b.amount, currency: b.currency, asWritten: b.asWritten, source: b.source }));
        result.problems.push(`The documents give ${amounts.size} different budgets. Choose the right one.`);
        result.gaps.push({
            type: "conflicting",
            text: `Different budgets: ${result.budgetChoices.map((b) => b.asWritten).join(" and ")}.`,
            sources: result.budgetChoices.map((b) => b.source),
            importance: "important",
        });
    } else if (amounts.size === 1) {
        const b = [...amounts.values()][0];
        result.suggestions.budgetAmount = { value: String(b.amount), source: b.source, confidence: b.confidence };
        if (b.currency && isCurrency(b.currency.toUpperCase()))
            result.suggestions.budgetCurrency = { value: b.currency.toUpperCase(), source: b.source, confidence: b.confidence };
    } else if (budgets.length) {
        // Stated, but not as an amount ("TBD", "to be agreed"): kept as written.
        result.suggestions.budgetNote = { value: budgets[0].asWritten, source: budgets[0].source, confidence: budgets[0].confidence };
    }

    // Deliverables: the first document that lists them (usually the SOW), duplicates removed.
    const withDeliverables = read.find((r) => r.reading.deliverables.length > 0);
    if (withDeliverables) {
        const seen = new Set<string>();
        const items = withDeliverables.reading.deliverables
            .map((d) => d.text.trim())
            .filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
        result.suggestions.deliverables = { value: items, source: withDeliverables.fileName, confidence: "high" };
    }

    // Client people become suggested contacts; emails only when written in the document.
    const people = new Map<string, FillResult["contacts"][number]>();
    for (const r of read)
        for (const p of r.reading.people.filter((x) => x.side === "client"))
            if (!people.has(p.name.toLowerCase()))
                people.set(p.name.toLowerCase(), { name: p.name, email: p.email, role: p.role, source: sourceOf(r.fileName, p.where) });
    result.contacts = [...people.values()];

    // AI often reports the same contradiction the code found above: keep the code's gap (it carries both sources), skip the repeat.
    const found = result.gaps.map((g) => g.text.match(/\d{4}-\d{2}-\d{2}|\d[\d,.]*\d/g) ?? []).filter((t) => t.length >= 2);
    const repeats = (text: string) => found.some((tokens) => tokens.every((t) => text.includes(t)));
    for (const r of read) {
        for (const g of r.reading.gaps)
            if (!(g.type === "conflicting" && repeats(g.text)))
                result.gaps.push({
                    type: g.type,
                    text: g.text,
                    sources: g.where.length ? g.where.map((w) => sourceOf(r.fileName, w)) : [r.fileName],
                    importance: g.importance,
                });
        result.unreadParts.push(...r.reading.unreadParts.map((p) => `${r.fileName}: ${p}`));
    }
    return result;
}

/**
 * Puts the suggestions into the steps' values. Fields the PM typed are never overwritten;
 * the client is only picked when it matches an existing organisation.
 */
export function applyFill(values: SetupValues, fill: FillResult): { values: SetupValues; filled: string[] } {
    const touched = new Set(values.touched);
    const next: SetupValues = { ...values };
    const filled: string[] = [];
    const s = fill.suggestions;
    const set = <K extends "name" | "scopeSummary" | "startDate" | "endDate" | "budgetAmount" | "budgetCurrency" | "budgetNote" | "clientTimezone">(
        key: K,
        suggestion: Suggestion<string> | undefined,
    ) => {
        if (!suggestion || touched.has(key)) return;
        next[key] = suggestion.value;
        filled.push(key);
    };
    set("name", s.name);
    set("scopeSummary", s.scopeSummary);
    set("startDate", s.startDate);
    set("endDate", s.endDate);
    set("budgetAmount", s.budgetAmount);
    set("budgetCurrency", s.budgetCurrency);
    set("budgetNote", s.budgetNote);
    set("clientTimezone", s.clientTimezone);
    if (s.deliverables && !touched.has("deliverables")) {
        next.deliverables = s.deliverables.value;
        filled.push("deliverables");
    }
    if (s.kind && !touched.has("kind") && !values.kind) {
        next.kind = s.kind.value;
        filled.push("kind");
    }
    if (fill.client && "orgId" in fill.client && !touched.has("client") && !values.clientOrgId && !values.newClient && next.kind !== "internal") {
        next.clientOrgId = fill.client.orgId;
        filled.push("client");
    }
    // A budget amount without a valid currency would block Create: keep it, the Details step asks for the currency.
    if (filled.includes("budgetAmount") && Number.isNaN(parseAmount(next.budgetAmount))) {
        next.budgetAmount = "";
        filled.splice(filled.indexOf("budgetAmount"), 1);
    }
    return { values: next, filled };
}

/* ------------------------------ Document types (M06.01) ------------------------------ */

/** A first guess at the type from the file name; the uploader can change it. */
export function suggestDocType(fileName: string): "sow" | "prd" | "proposal" | "contract" | "design" | "meeting_notes" | "other" {
    const n = fileName.toLowerCase();
    const word = (w: string) => new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(n);
    if (word("sow") || /statement[\s_-]*of[\s_-]*work/.test(n)) return "sow";
    if (word("prd") || /requirement/.test(n)) return "prd";
    if (/proposal|quote|quotation|pitch/.test(n)) return "proposal";
    if (/contract|agreement/.test(n) || word("msa") || word("nda")) return "contract";
    if (/design|wireframe|mockup|figma|\.fig$|\.sketch$/.test(n)) return "design";
    if (/minutes|meeting|notes/.test(n)) return "meeting_notes";
    return "other";
}

/* ------------------------------ Budget visibility (8 Dec 2026) ------------------------------ */

/** Money words: the same check as the database's mentions_money, used to keep money gaps with the budget. */
const MONEY = /(budget|\bfees?\b|pric(e|es|ing)|\bcosts?\b|payment|invoic|rate card|retainer|\$|€|£|₹|\b(usd|eur|gbp|inr|aud|cad|sgd|nzd)\b)/i;
export const mentionsMoney = (text: string | null | undefined) => MONEY.test(text ?? "");

/** Splits what a reading says about money (budgets, money gaps) from the rest: money is stored where only budget holders read it. */
export function splitMoney(reading: Reading): { reading: Reading; budgets: Reading["budgets"]; gaps: Reading["gaps"] } {
    const gaps = reading.gaps.filter((g) => mentionsMoney(g.text));
    return { reading: { ...reading, budgets: [], gaps: reading.gaps.filter((g) => !mentionsMoney(g.text)) }, budgets: reading.budgets, gaps };
}

export const withoutMoney = (reading: Reading): Reading => splitMoney(reading).reading;
