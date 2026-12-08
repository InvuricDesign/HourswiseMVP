import type { EvidenceState } from "@/server/domain/quality";

/**
 * Closure and handover (Spec D M17). The checklist is built from the project on every view, never stored.
 * Each item is Complete, Incomplete or Unverified, or accepted as an Exception with a reason and impact.
 */

export type CheckState = "complete" | "incomplete" | "unverified" | "exception";
export const CHECK_WORDS: Record<CheckState, string> = { complete: "Complete", incomplete: "Incomplete", unverified: "Unverified", exception: "Exception" };
export const GROUPS = ["requirements", "deliverables", "milestones", "tasks", "defects", "risks", "client_actions", "changes", "approvals"] as const;
export type Group = (typeof GROUPS)[number];
export const GROUP_TITLES: Record<Group, string> = {
    requirements: "Requirements",
    deliverables: "Deliverables",
    milestones: "Milestones",
    tasks: "Open tasks",
    defects: "Open defects",
    risks: "Open risks and issues",
    client_actions: "Pending client actions",
    changes: "Open change requests",
    approvals: "Pending approvals",
};

export type CheckItem = {
    key: string;
    group: Group;
    title: string;
    state: CheckState;
    /** Why it isn't complete, in plain words. */
    note: string | null;
    owner: string | null;
    deadline: string | null;
    source: string;
    href: string;
};

export type ClosureFacts = {
    projectId: string;
    kind: "client" | "internal";
    requirements: { id: string; code: string; statement: string; status: "open" | "delivered" | "verified" }[];
    deliverables: {
        id: string;
        title: string;
        status: string;
        owner: string | null;
        endDate: string | null;
        evidence: EvidenceState;
        signOff: "sent" | "approved" | "rejected" | "withdrawn" | null;
    }[];
    milestones: { id: string; title: string; status: string; owner: string | null; endDate: string | null }[];
    tasks: { id: string; title: string; status: string; owner: string | null; endDate: string | null }[];
    defects: { id: string; number: number; title: string; severity: string; owner: string | null }[];
    risks: { id: string; type: "risk" | "issue" | "blocker"; title: string; owner: string | null; targetDate: string | null }[];
    clientActions: { id: string; title: string; owner: string | null; dueDate: string | null; request: boolean }[];
    changes: { id: string; number: number; title: string; status: string }[];
    signOffs: { id: string; titles: string[] }[];
};

export type ClosureException = { id: string; itemKey: string; itemTitle: string; reason: string; impact: string; clientFacing: boolean; createdAt: string };

const OPEN_CHANGES = ["captured", "assessed", "proceeding", "sent", "approved", "acknowledged"];
const SEVERITY = { critical: "Critical", high: "High", medium: "Medium", low: "Low" } as Record<string, string>;

/** M17.01: everything that must be true before closing, from the project itself. */
export const closureChecklist = (f: ClosureFacts, exceptions: readonly ClosureException[]): CheckItem[] => {
    const p = `/projects/${f.projectId}`;
    const items: CheckItem[] = [];
    const add = (i: Omit<CheckItem, "state"> & { state: Exclude<CheckState, "exception"> }) => items.push(i);

    for (const r of f.requirements)
        add({
            key: `requirement:${r.id}`,
            group: "requirements",
            title: `${r.code} ${r.statement}`,
            state: r.status === "verified" ? "complete" : r.status === "delivered" ? "unverified" : "incomplete",
            note: r.status === "verified" ? null : r.status === "delivered" ? "Delivered, not yet verified" : "Not delivered yet",
            owner: null,
            deadline: null,
            source: "Requirements",
            href: `${p}/documents?tab=requirements`,
        });
    for (const d of f.deliverables) {
        const done = d.status === "done";
        const proven = d.evidence === "verified" || d.evidence === "not_needed";
        const signed = f.kind === "internal" || d.signOff === "approved";
        add({
            key: `deliverable:${d.id}`,
            group: "deliverables",
            title: d.title,
            state: !done ? "incomplete" : proven && signed ? "complete" : "unverified",
            note: !done
                ? "Not done"
                : !proven
                  ? d.evidence === "submitted"
                      ? "Evidence waiting for the PM to verify"
                      : "Done without evidence"
                  : !signed
                    ? d.signOff === "rejected"
                        ? "The client rejected the sign off"
                        : d.signOff === "sent"
                          ? "Sign off sent, no answer yet"
                          : "Not signed off by the client"
                    : null,
            owner: d.owner,
            deadline: d.endDate,
            source: "Plan and Quality",
            href: `${p}/quality?tab=tests`,
        });
    }
    for (const m of f.milestones)
        add({
            key: `milestone:${m.id}`,
            group: "milestones",
            title: m.title,
            state: m.status === "done" ? "complete" : "incomplete",
            note: m.status === "done" ? null : "Not reached",
            owner: m.owner,
            deadline: m.endDate,
            source: "Plan",
            href: `${p}/plan?item=${m.id}`,
        });
    for (const t of f.tasks)
        add({
            key: `task:${t.id}`,
            group: "tasks",
            title: t.title,
            state: "incomplete",
            note: "Still open",
            owner: t.owner,
            deadline: t.endDate,
            source: "Plan",
            href: `${p}/plan?item=${t.id}`,
        });
    for (const d of f.defects)
        add({
            key: `defect:${d.id}`,
            group: "defects",
            title: `D-${String(d.number).padStart(3, "0")} ${d.title}`,
            state: "incomplete",
            note: `${SEVERITY[d.severity] ?? d.severity} defect still open`,
            owner: d.owner,
            deadline: null,
            source: "Quality",
            href: `${p}/quality?tab=defects&defect=${d.id}`,
        });
    for (const r of f.risks)
        add({
            key: `risk:${r.id}`,
            group: "risks",
            title: r.title,
            state: "incomplete",
            note: `${r.type === "risk" ? "Risk" : r.type === "issue" ? "Issue" : "Blocker"} still open`,
            owner: r.owner,
            deadline: r.targetDate,
            source: "Risks",
            href: `${p}/risks?item=${r.id}`,
        });
    for (const a of f.clientActions)
        add({
            key: `${a.request ? "approval" : "client_action"}:${a.id}`,
            group: a.request ? "approvals" : "client_actions",
            title: a.title,
            state: "incomplete",
            note: a.request ? "Waiting for the client's answer" : "Waiting on the client",
            owner: a.owner,
            deadline: a.dueDate,
            source: "Team, Actions",
            href: `${p}/team/actions`,
        });
    for (const c of f.changes.filter((x) => OPEN_CHANGES.includes(x.status)))
        add({
            key: `change:${c.id}`,
            group: "changes",
            title: `CR-${String(c.number).padStart(2, "0")} ${c.title}`,
            state: "incomplete",
            note: c.status === "approved" || c.status === "acknowledged" ? "Agreed, not applied to the plan" : "Not decided yet",
            owner: null,
            deadline: null,
            source: "Changes",
            href: `${p}/changes/${c.id}`,
        });
    for (const s of f.signOffs)
        add({
            key: `sign_off:${s.id}`,
            group: "approvals",
            title: `Sign off: ${s.titles.join(", ")}`,
            state: "incomplete",
            note: "Waiting for the client's sign off",
            owner: null,
            deadline: null,
            source: "Quality",
            href: `${p}/quality?tab=tests`,
        });
    const accepted = new Set(exceptions.map((e) => e.itemKey));
    return items.map((i) => (i.state !== "complete" && accepted.has(i.key) ? { ...i, state: "exception" as const } : i));
};

export const outstanding = (items: readonly CheckItem[]) => items.filter((i) => i.state === "incomplete" || i.state === "unverified");

export type Acceptance = "not_sent" | "pending" | "accepted" | "rejected";

/** M17.06: Close is available when every item is Complete or an exception, and the client accepted (or a reason is recorded). */
export const closeBlock = (items: readonly CheckItem[], acceptance: Acceptance, withoutReason: string | null): string | null => {
    const open = outstanding(items);
    if (open.length)
        return `${open.length} checklist ${open.length === 1 ? "item is" : "items are"} not complete. Finish ${open.length === 1 ? "it" : "them"} or accept ${open.length === 1 ? "it" : "them"} as exceptions.`;
    if (acceptance !== "accepted" && !withoutReason?.trim()) return "Record the client's acceptance first, or say why you are closing without it.";
    return null;
};

export const checkException = (e: { reason?: string; impact?: string }) =>
    !e.reason?.trim() ? "Say why it won't be finished." : !e.impact?.trim() ? "Say what the impact is." : null;

/* ------------------------------ Drafts without AI (M17.03, M17.05) ------------------------------ */

export type SummaryFacts = {
    projectName: string;
    scope: string | null;
    plannedEnd: string | null;
    actualEnd: string | null;
    milestonesDone: number;
    milestonesTotal: number;
    deliverablesDone: number;
    deliverablesTotal: number;
    changesApplied: { title: string; clientVisible: boolean }[];
    risksClosed: number;
    risksOpen: number;
    defectsClosed: number;
    defectsOpen: number;
    exceptions: { title: string; clientFacing: boolean; reason: string }[];
};

const day = (iso: string | null) =>
    iso
        ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
        : "not set";

/** A plain draft from data, used when AI is off and as AI's only input. The client version leaves internal facts out. */
/** Worked out here so AI never does the arithmetic (live AI check, 8 Dec 2026). */
const timing = (planned: string | null, actual: string | null) => {
    if (!planned || !actual) return "";
    const days = Math.round((Date.parse(`${actual}T00:00:00Z`) - Date.parse(`${planned}T00:00:00Z`)) / 86_400_000);
    if (!days) return ", on time";
    return `, ${Math.abs(days)} ${Math.abs(days) === 1 ? "day" : "days"} ${days > 0 ? "late" : "early"}`;
};

export const summaryDraft = (f: SummaryFacts, audience: "internal" | "client") => {
    const client = audience === "client";
    const changes = client ? f.changesApplied.filter((c) => c.clientVisible) : f.changesApplied;
    const exceptions = client ? f.exceptions.filter((e) => e.clientFacing) : f.exceptions;
    return [
        `${f.projectName} is complete.${f.scope ? ` Scope: ${f.scope.split("\n")[0].slice(0, 300)}` : ""}`,
        `Planned to finish on ${day(f.plannedEnd)}; finished on ${day(f.actualEnd)}${timing(f.plannedEnd, f.actualEnd)}.`,
        `${f.deliverablesDone} of ${f.deliverablesTotal} deliverables and ${f.milestonesDone} of ${f.milestonesTotal} milestones were completed.`,
        changes.length
            ? `${changes.length} ${changes.length === 1 ? "change was" : "changes were"} agreed along the way: ${changes.map((c) => c.title).join("; ")}.`
            : "No changes were made to the agreed plan.",
        client
            ? null
            : `Risks and issues: ${f.risksClosed} closed, ${f.risksOpen} still open. Defects: ${f.defectsClosed} closed, ${f.defectsOpen} still open.`,
        exceptions.length ? `Accepted as exceptions: ${exceptions.map((e) => `${e.title} (${e.reason})`).join("; ")}.` : null,
    ]
        .filter(Boolean)
        .join("\n\n");
};

export type HandoverFacts = {
    documents: { title: string; version: number }[];
    decisions: { title: string; occurredOn: string }[];
    changes: { number: number; title: string; status: string }[];
    exceptions: ClosureException[];
    openDefects: { number: number; title: string; severity: string }[];
    contacts: { name: string; role: string | null; email: string | null }[];
};

export const handoverDraft = (f: HandoverFacts) =>
    [
        "What you are taking over and where to find it.",
        `Documents: ${f.documents.length ? f.documents.map((d) => d.title).join(", ") : "none"}.`,
        f.openDefects.length
            ? `Open defects to watch: ${f.openDefects.map((d) => `D-${String(d.number).padStart(3, "0")} ${d.title}`).join("; ")}.`
            : "No defects are open.",
        f.exceptions.length ? `Accepted exceptions: ${f.exceptions.map((e) => `${e.itemTitle} (${e.impact})`).join("; ")}.` : null,
        f.contacts.length ? `Key contacts: ${f.contacts.map((c) => `${c.name}${c.role ? `, ${c.role}` : ""}`).join("; ")}.` : null,
    ]
        .filter(Boolean)
        .join("\n\n");

/** AI requirement checks are kept only for requirements given, with Verified or Not shown and the evidence it used. */
export const checkRequirementVerdicts = (raw: unknown, codes: readonly string[]) => {
    const out: { code: string; verdict: "verified" | "not_shown"; evidence: string }[] = [];
    const list = Array.isArray((raw as { requirements?: unknown })?.requirements) ? (raw as { requirements: unknown[] }).requirements : [];
    for (const r of list) {
        const o = r as Record<string, unknown>;
        const code = typeof o.code === "string" ? o.code.trim() : "";
        const verdict = o.verdict === "verified" ? "verified" : o.verdict === "not_shown" ? "not_shown" : null;
        if (!codes.includes(code) || !verdict || out.some((x) => x.code === code)) continue;
        out.push({ code, verdict, evidence: typeof o.evidence === "string" ? o.evidence.trim().slice(0, 500) : "" });
    }
    return out;
};
