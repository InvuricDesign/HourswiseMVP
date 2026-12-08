import { z } from "zod";
import {
    type DateChange,
    PlanGraph,
    type PlanItem,
    type PlanItemType,
    type PlanSnapshot,
    WorkCalendar,
    comparePlans,
    isScheduled,
    normaliseItem,
    workingDaysMoved,
} from "@/server/domain/plan";

/**
 * Change control (Spec C M11): what a change request proposes, what it does to the plan, and
 * where it is in its lifecycle. Everything here is plain code: the effect on dates is worked
 * out from the preview, never by AI (M11.02).
 */

/* --------------------------------- Lifecycle --------------------------------- */

export const CHANGE_TYPES = ["scope", "schedule", "cost", "people"] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];
export const CHANGE_TYPE_LABELS: Record<ChangeType, string> = { scope: "Scope", schedule: "Schedule", cost: "Cost", people: "People" };

export const CHANGE_STATUSES = [
    "captured",
    "assessed",
    "proceeding",
    "rejected",
    "deferred",
    "sent",
    "approved",
    "acknowledged",
    "client_rejected",
    "applied",
] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];
export const CHANGE_STATUS_LABELS: Record<ChangeStatus, string> = {
    captured: "Captured",
    assessed: "Assessed",
    proceeding: "Proceeding",
    rejected: "Rejected",
    deferred: "Deferred",
    sent: "Sent to client",
    approved: "Approved",
    acknowledged: "Acknowledged",
    client_rejected: "Rejected by client",
    applied: "Applied",
};
/** Open requests still need something from someone. */
export const isOpenChange = (s: ChangeStatus) => !["rejected", "applied"].includes(s);

export type ChangeSource = "manual" | "plan" | "document" | "meeting" | "portal";

/**
 * The project's "client approval for plan changes" setting (Spec B M07.07.S2) decides the client
 * step (Ankit, 8 Dec 2026): Always through a change request makes approval required; PM decides
 * offers it; Inform only sends Acknowledge, never Approve.
 */
export type ApprovalRule = "required" | "offered" | "acknowledge";
export const approvalRule = (policy: "pm_decides" | "change_request" | "inform_only"): ApprovalRule =>
    policy === "change_request" ? "required" : policy === "inform_only" ? "acknowledge" : "offered";
export const sendKinds = (rule: ApprovalRule): ("acknowledge" | "approve")[] =>
    rule === "required" ? ["approve"] : rule === "acknowledge" ? ["acknowledge"] : ["approve", "acknowledge"];

export type AgreedRecord =
    | { mode: "approved" | "acknowledged"; by: string | null; byName: string | null; on: string; version: number }
    | {
          mode: "outside";
          by: string | null;
          byName: string | null;
          how: "email" | "call" | "meeting" | "other";
          on: string;
          attachmentPath: string | null;
          attachmentName: string | null;
      };

const HOW_WORDS = { email: "email", call: "call", meeting: "meeting", other: "other" } as const;
/** "Approved by Paul, 8 Dec (version 2)" or "Agreed outside Hourswise: call, 8 Dec, with Paul". */
export function agreedText(a: AgreedRecord, names: ReadonlyMap<string, string> = new Map()) {
    const who = a.byName ?? (a.by ? (names.get(a.by) ?? "someone") : "someone");
    const day = shortDate(a.on);
    if (a.mode === "outside") return `Agreed outside Hourswise: ${HOW_WORDS[a.how]}, ${day}, with ${who}`;
    return `${a.mode === "approved" ? "Approved" : "Acknowledged"} by ${who}, ${day} (version ${a.version})`;
}

export const shortDate = (iso: string) =>
    new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** What the PM can do next, given the request and the project's rule. */
export function nextSteps(cr: { status: ChangeStatus; ready: boolean }, rule: ApprovalRule) {
    const s = cr.status;
    return {
        assess: s === "captured" || s === "assessed",
        decide: (s === "captured" || s === "assessed") && cr.ready,
        send: s === "proceeding",
        // Apply after the client's answer: Acknowledged is enough unless approval is required.
        apply: s === "approved" || (s === "acknowledged" && rule !== "required"),
        // Apply now: agreed elsewhere; open to any request that isn't closed or refused (M11.05).
        applyNow: ["captured", "assessed", "proceeding", "sent", "acknowledged"].includes(s) && !(s === "acknowledged" && rule !== "required"),
        revise: s === "client_rejected",
        reopen: s === "deferred",
    };
}

/** Title, description and requested by are needed before assessment (M11.01). */
export function readyForAssessment(cr: { title: string; description: string | null; requestedByUser: string | null; requestedByName: string | null }) {
    const missing: string[] = [];
    if (!cr.title.trim()) missing.push("a title");
    if (!cr.description?.trim()) missing.push("a description");
    if (!cr.requestedByUser && !cr.requestedByName?.trim()) missing.push("who requested it");
    return missing;
}

/* ---------------------------------- Impact ---------------------------------- */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date.");
const ref = z.string().min(1).max(80);

/** One proposed plan change. New items are named by a key until they exist. */
export const changeOpSchema = z.discriminatedUnion("op", [
    z.object({
        op: z.literal("add"),
        key: z.string().regex(/^[a-z0-9-]{1,40}$/),
        type: z.enum(["phase", "milestone", "deliverable", "task"]),
        parentId: ref.nullable(),
        title: z.string().trim().min(1, "Give the new item a title.").max(200),
        startDate: isoDate.nullable(),
        endDate: isoDate.nullable(),
        ownerId: z.string().uuid().nullable().default(null),
        effortHours: z.number().min(0).max(10000).nullable().default(null),
        after: z.array(ref).max(20).default([]),
        before: z.array(ref).max(20).default([]),
        requirementIds: z.array(z.string().uuid()).max(50).default([]),
    }),
    z.object({ op: z.literal("move"), itemId: z.string().uuid(), startDate: isoDate, endDate: isoDate }),
    z.object({ op: z.literal("remove"), itemId: z.string().uuid() }),
]);
export type ChangeOp = z.infer<typeof changeOpSchema>;
export type AddOp = Extract<ChangeOp, { op: "add" }>;

/** AI's draft impact (M11.02), kept for the PM to use item by item. Checked against the plan. */
export const impactDraftSchema = z.object({
    affectedItems: z
        .array(z.object({ id: z.string(), reason: z.string().max(400) }))
        .max(30)
        .default([]),
    affectedRequirements: z
        .array(z.object({ code: z.string().max(20), reason: z.string().max(400) }))
        .max(30)
        .default([]),
    newTasks: z
        .array(
            z.object({
                title: z.string().max(200),
                effortHours: z.number().min(0).max(2000).nullable(),
                phaseId: z.string().nullable(),
                reason: z.string().max(400),
            }),
        )
        .max(15)
        .default([]),
    documents: z
        .array(z.object({ title: z.string().max(200), reason: z.string().max(400) }))
        .max(15)
        .default([]),
    tests: z
        .array(z.object({ what: z.string().max(200), reason: z.string().max(400) }))
        .max(15)
        .default([]),
    effortHours: z.number().min(0).max(100000).nullable().default(null),
    scopeNote: z.string().max(2000).nullable().default(null),
});
export type ImpactDraft = z.infer<typeof impactDraftSchema>;

export const impactSchema = z.object({
    scope: z.string().max(5000).nullable().default(null),
    ops: z.array(changeOpSchema).max(200).default([]),
    effortHours: z.number().min(-100000).max(100000).nullable().default(null),
    people: z.array(z.string().uuid()).max(100).default([]),
    /** Existing items and requirements the request touches, beyond the plan changes. */
    itemIds: z.array(z.string().uuid()).max(200).default([]),
    requirementIds: z.array(z.string().uuid()).max(200).default([]),
    /** Requirements added when the change is applied. */
    newRequirements: z
        .array(z.object({ statement: z.string().trim().min(1).max(1000), priority: z.enum(["must", "should", "could"]).default("should") }))
        .max(50)
        .default([]),
    draft: impactDraftSchema.nullable().default(null),
});
export type Impact = z.infer<typeof impactSchema>;
export const emptyImpact = (): Impact => impactSchema.parse({});

/** Keeps only the parts of AI's draft that name real items, requirements and phases. */
export function checkImpactDraft(d: ImpactDraft, plan: PlanItem[], requirements: { id: string; code: string }[]): ImpactDraft {
    const ids = new Set(plan.map((i) => i.id));
    const phases = new Set(plan.filter((i) => i.type === "phase").map((i) => i.id));
    const codes = new Set(requirements.map((r) => r.code.toUpperCase()));
    const seen = new Set<string>();
    return {
        ...d,
        affectedItems: d.affectedItems.filter((a) => ids.has(a.id) && !seen.has(a.id) && (seen.add(a.id), true)),
        affectedRequirements: d.affectedRequirements.filter((r) => codes.has(r.code.toUpperCase())),
        newTasks: d.newTasks.filter((t) => t.title.trim()).map((t) => ({ ...t, phaseId: t.phaseId && phases.has(t.phaseId) ? t.phaseId : null })),
    };
}

/* ---------------------------------- Preview ---------------------------------- */

export const newId = (key: string) => `new:${key}`;
export const isNewId = (id: string) => id.startsWith("new:");

export type ChangePreview = {
    /** The plan as it would be: new items carry ids "new:<key>". */
    proposed: PlanSnapshot;
    added: string[];
    moved: string[];
    removed: string[];
    /** Items the change pushes later because they wait on something that moved (not in the request itself). */
    knockOn: DateChange[];
    endDays: number;
    endFrom: string | null;
    endTo: string | null;
    milestones: { id: string; title: string; from: string; to: string; days: number }[];
    /** Plain words, for the log, the baseline record and the broadcast. */
    lines: string[];
    /** Parts that no longer fit the plan (an item was deleted since): the PM fixes them before applying. */
    problems: string[];
};

const days = (n: number) => `${n > 0 ? "+" : ""}${n} working day${Math.abs(n) === 1 ? "" : "s"}`;
const KIND: Record<PlanItemType, string> = { phase: "phase", milestone: "milestone", deliverable: "deliverable", task: "task" };

/**
 * Applies the proposed changes to a copy of the plan, then pushes later whatever waits on an
 * added or moved item (as Shift dependents would), so the effect on milestones and the end date
 * is the real one. The live plan is never touched (M11.02).
 */
export function previewChange(current: PlanSnapshot, ops: readonly ChangeOp[], cal: WorkCalendar = new WorkCalendar()): ChangePreview {
    const problems: string[] = [];
    const byId = new Map(current.items.map((i) => [i.id, i]));
    const keys = new Set(ops.filter((o): o is AddOp => o.op === "add").map((o) => o.key));
    const resolve = (r: string) => (byId.has(r) ? r : keys.has(r) ? newId(r) : null);

    // Removals take an item's children with them.
    const removed = new Set<string>();
    for (const o of ops) {
        if (o.op !== "remove") continue;
        if (!byId.has(o.itemId)) {
            problems.push("An item this change removes is no longer in the plan.");
            continue;
        }
        const stack = [o.itemId];
        while (stack.length) {
            const id = stack.pop()!;
            removed.add(id);
            current.items.forEach((i) => i.parentId === id && !removed.has(i.id) && stack.push(i.id));
        }
    }
    let items = current.items.filter((i) => !removed.has(i.id)).map((i) => ({ ...i }));
    const index = new Map(items.map((i) => [i.id, i]));
    const moved: string[] = [];
    for (const o of ops) {
        if (o.op !== "move") continue;
        const it = index.get(o.itemId);
        if (!it) {
            if (!removed.has(o.itemId)) problems.push("An item this change moves is no longer in the plan.");
            continue;
        }
        if (o.endDate < o.startDate) problems.push(`${it.title} would end before it starts.`);
        it.startDate = o.startDate;
        it.endDate = it.type === "milestone" ? o.startDate : o.endDate;
        moved.push(it.id);
    }
    const deps = current.dependencies.filter((d) => !removed.has(d.predecessorId) && !removed.has(d.successorId)).map((d) => ({ ...d }));
    const added: string[] = [];
    let sort = Math.max(0, ...items.map((i) => i.sortOrder)) + 1;
    for (const o of ops) {
        if (o.op !== "add") continue;
        const id = newId(o.key);
        const parent = o.parentId ? resolve(o.parentId) : null;
        if (o.parentId && !parent) problems.push(`The phase for ${o.title} is no longer in the plan.`);
        if (o.startDate && o.endDate && o.endDate < o.startDate) problems.push(`${o.title} would end before it starts.`);
        const item = normaliseItem({
            id,
            type: o.type,
            title: o.title,
            parentId: parent,
            ownerId: o.ownerId,
            effortHours: o.effortHours,
            startDate: o.startDate,
            endDate: o.type === "milestone" ? o.startDate : o.endDate,
            sortOrder: sort++,
            requirementIds: o.requirementIds,
        });
        items.push(item);
        index.set(id, item);
        added.push(id);
        for (const p of o.after) {
            const r = resolve(p);
            if (r) deps.push({ id: `${r}>${id}`, predecessorId: r, successorId: id, lagDays: 0 });
            else problems.push(`${o.title} waits on an item that is no longer in the plan.`);
        }
        for (const s of o.before) {
            const r = resolve(s);
            if (r) deps.push({ id: `${id}>${r}`, predecessorId: id, successorId: r, lagDays: 0 });
            else problems.push(`An item waiting on ${o.title} is no longer in the plan.`);
        }
    }

    // Knock on: whatever waits on an added or moved item (or on the predecessor of an added one).
    const before = new Map(items.map((i) => [i.id, { s: i.startDate, e: i.endDate }]));
    const seeds = new Set<string>([...added, ...moved]);
    for (const o of ops) if (o.op === "add") o.after.forEach((p) => resolve(p) && seeds.add(resolve(p)!));
    for (const seed of seeds) {
        const graph = new PlanGraph(items, deps, cal);
        const changes = graph.shiftDependents(seed);
        if (!changes.length) continue;
        const next = new Map(changes.map((c) => [c.id, c]));
        items = items.map((i) => (next.has(i.id) ? { ...i, startDate: next.get(i.id)!.startDate, endDate: next.get(i.id)!.endDate } : i));
    }
    const explicit = new Set([...added, ...moved]);
    const knockOn = items
        .filter((i) => !explicit.has(i.id) && (before.get(i.id)?.s !== i.startDate || before.get(i.id)?.e !== i.endDate) && i.startDate && i.endDate)
        .map((i) => ({ id: i.id, startDate: i.startDate!, endDate: i.endDate! }));
    const finalMoved = [...new Set([...moved, ...knockOn.map((k) => k.id)])];

    const proposed: PlanSnapshot = { items, dependencies: deps };
    const c = comparePlans(current, proposed, cal);
    const after = new Map(items.map((i) => [i.id, i]));
    const milestones = current.items
        .filter((m) => m.type === "milestone" && isScheduled(m) && after.has(m.id))
        .map((m) => {
            const to = after.get(m.id)!;
            const d = to.startDate && m.startDate ? workingDaysMoved(cal, m.startDate, to.startDate) : 0;
            return { id: m.id, title: m.title, from: m.startDate!, to: to.startDate ?? m.startDate!, days: d };
        })
        .filter((m) => m.days !== 0);

    const lines: string[] = [];
    for (const id of added) {
        const i = after.get(id)!;
        lines.push(`New ${KIND[i.type]}: ${i.title}`);
    }
    for (const id of [...removed].filter((r) => !removed.has(byId.get(r)?.parentId ?? "")))
        lines.push(`Removed ${KIND[byId.get(id)!.type]}: ${byId.get(id)!.title}`);
    for (const m of c.moved) {
        if (isNewId(m.id)) continue;
        if (m.type === "milestone") lines.push(`Milestone ${m.title}: ${days(m.endDays)}`);
        else lines.push(`${m.title} ${m.startDays === m.endDays ? `moves ${days(m.endDays)}` : `ends ${days(m.endDays)}`}`);
    }
    if (c.endDays) lines.push(`Plan end: ${days(c.endDays)}`);
    return {
        proposed,
        added,
        moved: finalMoved,
        removed: [...removed],
        knockOn,
        endDays: c.endDays,
        endFrom: c.endFrom,
        endTo: c.endTo,
        milestones,
        lines,
        problems,
    };
}

export const effectText = (n: number | null) => (n === null ? "Not worked out" : n === 0 ? "No change" : days(n));

/**
 * Raise a change request from a plan edit (M07.07.S2): the difference between the plan and the
 * edit, as proposed changes. A dragged milestone becomes a move with its new date.
 */
export function diffToOps(current: PlanSnapshot, proposed: PlanSnapshot): ChangeOp[] {
    const before = new Map(current.items.map((i) => [i.id, i]));
    const after = new Map(proposed.items.map((i) => [i.id, i]));
    const ops: ChangeOp[] = [];
    const keyOf = new Map<string, string>();
    let n = 0;
    for (const i of proposed.items) if (!before.has(i.id)) keyOf.set(i.id, `item-${++n}`);
    for (const i of proposed.items) {
        const key = keyOf.get(i.id);
        if (!key) continue;
        const ref = (id: string) => keyOf.get(id) ?? id;
        ops.push({
            op: "add",
            key,
            type: i.type,
            parentId: i.parentId ? ref(i.parentId) : null,
            title: i.title,
            startDate: i.startDate,
            endDate: i.endDate,
            ownerId: i.ownerId,
            effortHours: i.effortHours,
            after: proposed.dependencies.filter((d) => d.successorId === i.id).map((d) => ref(d.predecessorId)),
            before: proposed.dependencies.filter((d) => d.predecessorId === i.id && !keyOf.has(d.successorId)).map((d) => d.successorId),
            requirementIds: i.requirementIds,
        });
    }
    const gone = current.items.filter((i) => !after.has(i.id));
    const goneIds = new Set(gone.map((i) => i.id));
    for (const i of gone) if (!goneIds.has(i.parentId ?? "")) ops.push({ op: "remove", itemId: i.id });
    for (const i of proposed.items) {
        const was = before.get(i.id);
        if (!was || !i.startDate || !i.endDate) continue;
        if (was.startDate !== i.startDate || was.endDate !== i.endDate) ops.push({ op: "move", itemId: i.id, startDate: i.startDate, endDate: i.endDate });
    }
    return ops;
}

/** Existing plan items a request touches: for duplicates and "people affected". */
export function affectedItemIds(impact: Pick<Impact, "ops" | "itemIds">): string[] {
    const ids = new Set(impact.itemIds);
    for (const o of impact.ops) {
        if (o.op === "move" || o.op === "remove") ids.add(o.itemId);
        if (o.op === "add") [...o.after, ...o.before].forEach((r) => /^[0-9a-f-]{36}$/i.test(r) && ids.add(r));
    }
    return [...ids];
}

/** "This may duplicate CR-04": an open request touching any of the same items (M11.01). */
export function possibleDuplicate(
    selfId: string | null,
    affected: readonly string[],
    others: readonly { id: string; number: number; status: ChangeStatus; affected: readonly string[] }[],
): number | null {
    if (!affected.length) return null;
    const mine = new Set(affected);
    const hit = others.find((o) => o.id !== selfId && isOpenChange(o.status) && o.affected.some((a) => mine.has(a)));
    return hit ? hit.number : null;
}

export const crCode = (n: number) => `CR-${String(n).padStart(2, "0")}`;

/** How far the request's own new or changed tasks have got (M11.05): "3 of 5 done". */
export function changeProgress(createdIds: readonly string[], plan: readonly PlanItem[]) {
    const ids = new Set(createdIds);
    const work = plan.filter((i) => ids.has(i.id) && i.type !== "phase");
    if (!work.length) return null;
    return { done: work.filter((i) => i.status === "done").length, total: work.length };
}

/* --------------------------- Client summary and broadcast --------------------------- */

/** The client facing summary drafted without AI (M11.04): what changes, why, new dates, cost if shown. */
export function draftClientSummary(input: {
    title: string;
    description: string | null;
    reason: string | null;
    preview: Pick<ChangePreview, "milestones" | "endDays" | "endTo"> | null;
    cost: { amount: number; currency: string | null } | null;
}) {
    const parts = [`We would like to agree a change to the project: ${input.title}.`];
    if (input.description?.trim()) parts.push(input.description.trim());
    if (input.reason?.trim()) parts.push(`Why: ${input.reason.trim()}`);
    const p = input.preview;
    if (p?.milestones.length) parts.push(`New dates:\n${p.milestones.map((m) => `- ${m.title}: ${shortDate(m.to)} (was ${shortDate(m.from)})`).join("\n")}`);
    if (p && p.endDays && p.endTo) parts.push(`The project would now end on ${shortDate(p.endTo)} (${days(p.endDays)}).`);
    else if (p) parts.push("The end date does not change.");
    if (input.cost) parts.push(`Cost change: ${formatMoney(input.cost.amount, input.cost.currency)}.`);
    return parts.join("\n\n");
}

export const formatMoney = (amount: number, currency: string | null) =>
    `${amount > 0 ? "+" : amount < 0 ? "-" : ""}${currency ? `${currency} ` : ""}${Math.abs(amount).toLocaleString("en-GB", { maximumFractionDigits: 2 })}`;

export type PersonChange = { itemId: string; title: string; kind: "new" | "moved" | "removed"; from: string | null; to: string | null };

/**
 * Each internal person's own part of an applied change (M11.06): their tasks that were added,
 * moved (with old and new dates) or removed. Worked out from the plan before and after.
 */
export function personalChanges(before: PlanSnapshot, after: PlanSnapshot, createdIds: readonly string[]): Map<string, PersonChange[]> {
    const out = new Map<string, PersonChange[]>();
    const push = (owner: string | null, c: PersonChange) => owner && (out.get(owner) ?? out.set(owner, []).get(owner)!).push(c);
    const was = new Map(before.items.map((i) => [i.id, i]));
    const now = new Map(after.items.map((i) => [i.id, i]));
    const created = new Set(createdIds);
    const range = (i: PlanItem) =>
        i.startDate
            ? i.type === "milestone" || i.startDate === i.endDate
                ? shortDate(i.startDate)
                : `${shortDate(i.startDate)} to ${shortDate(i.endDate!)}`
            : null;
    for (const i of after.items) {
        if (i.type === "phase") continue;
        const old = was.get(i.id);
        if (!old || created.has(i.id)) push(i.ownerId, { itemId: i.id, title: i.title, kind: "new", from: null, to: range(i) });
        else if (old.startDate !== i.startDate || old.endDate !== i.endDate)
            push(i.ownerId, { itemId: i.id, title: i.title, kind: "moved", from: range(old), to: range(i) });
    }
    for (const i of before.items)
        if (i.type !== "phase" && !now.has(i.id)) push(i.ownerId, { itemId: i.id, title: i.title, kind: "removed", from: range(i), to: null });
    return out;
}

export const personalLines = (changes: readonly PersonChange[]) =>
    changes.map((c) =>
        c.kind === "new"
            ? `New for you: ${c.title}${c.to ? `, ${c.to}` : ""}`
            : c.kind === "moved"
              ? `${c.title}: ${c.from} is now ${c.to}`
              : `Removed: ${c.title}`,
    );

/** The broadcast drafted without AI (M11.06): what changed, why, the new key dates. */
export function draftBroadcast(input: {
    code: string;
    title: string;
    reason: string | null;
    lines: readonly string[];
    milestones: ChangePreview["milestones"];
}) {
    const parts = [`${input.code} ${input.title} has been applied to the plan.`];
    if (input.reason?.trim()) parts.push(`Why: ${input.reason.trim()}`);
    if (input.lines.length) parts.push(`What changed:\n${input.lines.map((l) => `- ${l}`).join("\n")}`);
    if (input.milestones.length) parts.push(`New key dates:\n${input.milestones.map((m) => `- ${m.title}: ${shortDate(m.to)}`).join("\n")}`);
    return parts.join("\n\n");
}

/* ------------------------------------ Log ------------------------------------ */

export type ChangeLogRow = {
    code: string;
    title: string;
    requestedBy: string;
    requestedOn: string;
    status: ChangeStatus;
    types: ChangeType[];
    agreed: string | null;
    endEffect: number | null;
    cost: string | null;
    baselineVersion: number | null;
};

const csvCell = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    // Leading = + - @ would run as a formula in a spreadsheet.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The Change Log as CSV (M11.07). The cost column is there only for budget holders. */
export function changeLogCsv(rows: readonly ChangeLogRow[], withCost: boolean) {
    const head = [
        "ID",
        "Title",
        "Requested by",
        "Date",
        "Status",
        "Type",
        "How agreed",
        "Effect on end date",
        ...(withCost ? ["Cost change"] : []),
        "Baseline",
    ];
    const body = rows.map((r) =>
        [
            r.code,
            r.title,
            r.requestedBy,
            r.requestedOn,
            CHANGE_STATUS_LABELS[r.status],
            r.types.map((t) => CHANGE_TYPE_LABELS[t]).join(", "),
            r.agreed,
            r.status === "applied" || r.endEffect !== null ? effectText(r.endEffect) : null,
            ...(withCost ? [r.cost] : []),
            r.baselineVersion ? `v${r.baselineVersion}` : null,
        ]
            .map(csvCell)
            .join(","),
    );
    return [head.map(csvCell).join(","), ...body].join("\r\n");
}
