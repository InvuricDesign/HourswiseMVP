/**
 * Turns what AI returned for a plan into something we can always use.
 * AI output is treated as a draft, never trusted: odd numbers are rounded and clamped,
 * long text is trimmed, unknown types fall back to tasks, and only items that are
 * truly broken (no title) are dropped. One bad item never sinks the whole plan.
 */

export type AIPlanItem = {
    key: string;
    type: "task" | "deliverable" | "milestone";
    title: string;
    startOffsetWorkdays: number;
    durationWorkdays: number;
    ownerRole: string | null;
    /** The requirement in the documents this item delivers. Null when AI suggested it. */
    sourceRequirement: string | null;
    dependsOn: string[];
    /** Positions of the assumptions this item depends on (M07.05.S2: a wrong one flags the item). */
    assumptionRefs: number[];
};

export type AIPlan = { phases: { title: string; items: AIPlanItem[] }[]; assumptions: string[]; dropped: number };

const MAX_PHASES = 10;
const MAX_ITEMS_PER_PHASE = 40;

const text = (v: unknown, max: number): string | null => {
    if (typeof v !== "string" && typeof v !== "number") return null;
    const s = String(v).replace(/\s+/g, " ").trim();
    if (!s) return null;
    return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
};

const whole = (v: unknown, min: number, max: number, fallback: number): number => {
    const n = typeof v === "string" ? Number.parseFloat(v) : typeof v === "number" ? v : Number.NaN;
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
};

const TYPES = new Set(["task", "deliverable", "milestone"]);

export function parseAIPlan(raw: unknown): AIPlan | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const phasesIn = Array.isArray(r.phases) ? r.phases : [];
    let dropped = 0;
    const usedKeys = new Set<string>();

    const phases = phasesIn.slice(0, MAX_PHASES).flatMap((p, pi) => {
        const ph = (p ?? {}) as Record<string, unknown>;
        const title = text(ph.title ?? ph.name, 200) ?? `Phase ${pi + 1}`;
        const itemsIn = Array.isArray(ph.items) ? ph.items : Array.isArray(ph.tasks) ? ph.tasks : [];
        const items: AIPlanItem[] = [];
        itemsIn.forEach((it, ii) => {
            const o = (it ?? {}) as Record<string, unknown>;
            const itemTitle = text(o.title ?? o.name, 200);
            if (!itemTitle || items.length >= MAX_ITEMS_PER_PHASE) {
                dropped++;
                return;
            }
            const typeRaw = String(o.type ?? "task").toLowerCase();
            const type = (TYPES.has(typeRaw) ? typeRaw : "task") as AIPlanItem["type"];
            let key = text(o.key ?? o.id, 60) ?? `p${pi}i${ii}`;
            while (usedKeys.has(key)) key = `${key}_`;
            usedKeys.add(key);
            const basis = String(o.basis ?? "").toLowerCase();
            const source = basis === "suggested" ? null : text(o.sourceRequirement ?? o.source, 300);
            items.push({
                key,
                type,
                title: itemTitle,
                startOffsetWorkdays: whole(o.startOffsetWorkdays ?? o.start, 0, 1500, 0),
                durationWorkdays: type === "milestone" ? 0 : whole(o.durationWorkdays ?? o.duration, 1, 260, 3),
                ownerRole: text(o.ownerRole ?? o.owner, 80),
                sourceRequirement: source ?? (basis === "document" ? "From the project documents" : null),
                dependsOn: (Array.isArray(o.dependsOn) ? o.dependsOn : []).map((d) => String(d)).slice(0, 15),
                assumptionRefs: (Array.isArray(o.assumptionRefs) ? o.assumptionRefs : [])
                    .map((n) => whole(n, -1, 50, -1))
                    .filter((n) => n >= 0)
                    .slice(0, 8),
            });
        });
        return [{ title, items }];
    });

    // Dependencies may only point at keys that exist.
    phases.forEach((p) => p.items.forEach((i) => (i.dependsOn = i.dependsOn.filter((d) => usedKeys.has(d) && d !== i.key))));

    const total = phases.reduce((n, p) => n + p.items.length, 0);
    if (total === 0) return null;

    const assumptions = (Array.isArray(r.assumptions) ? r.assumptions : [])
        .map((a) => text(a, 300))
        .filter((a): a is string => Boolean(a))
        .slice(0, 8);

    return { phases: phases.filter((p) => p.items.length > 0), assumptions, dropped };
}
