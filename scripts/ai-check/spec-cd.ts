/**
 * Live AI check for Spec C and D (build plan step 4): every AI feature from execution, change control,
 * governance, reports, quality and closure, run through its real service with the real AI service.
 *
 * Features that read project data use a running project made from the mock SOW's reading and drafted plan
 * (dates moved so it started six weeks ago). The others use the same sample data as their unit tests.
 * Each feature prints PASS or FAIL per expected behaviour. The checks are the product rules: AI never
 * invents numbers or evidence, client text never shows internal facts, and output that fails the
 * services' own checks is dropped rather than shown.
 */
import { randomUUID } from "node:crypto";
import { todayIn } from "@/lib/time-zones";
import type { MemoryPlanRepository } from "@/server/adapters/memory/plan-repository";
import { MemoryPlanRepository as PlanStore } from "@/server/adapters/memory/plan-repository";
import type { FeedEntry } from "@/server/domain/check-in";
import { type Reading } from "@/server/domain/document-reading";
import { aiParts, summaryParts } from "@/server/domain/documents";
import { strayNumbers } from "@/server/domain/grounding";
import type { PatternFacts } from "@/server/domain/patterns";
import { type PlanItem, type PlanSnapshot, addDays, fromDay, normaliseItem, toDay } from "@/server/domain/plan";
import type { ProjectRecord } from "@/server/domain/project";
import { type ReportFacts, buildSections, normaliseSections } from "@/server/domain/reports";
import type { WorkloadTask } from "@/server/domain/workload";
import { weekStarts } from "@/server/domain/workload";
import type { ReportRecord } from "@/server/ports";
import { fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import { WorkloadService } from "@/server/services/capacity-service";
import { ChangeService } from "@/server/services/change-service";
import { CheckInJobs, CheckInLinks } from "@/server/services/check-in-service";
import { ClosureService } from "@/server/services/closure-service";
import { CoordinationService } from "@/server/services/coordination-service";
import { GovernanceService } from "@/server/services/governance-service";
import { PatternService } from "@/server/services/pattern-service";
import { PlanService } from "@/server/services/plan-service";
import { QualityService } from "@/server/services/quality-service";
import { ReportService } from "@/server/services/report-service";
import { RiskScanService } from "@/server/services/risk-scan-service";

export type Check = [boolean, string];
type Runs = { feature: string }[];

/* ------------------------------ People and context ------------------------------ */

const ASHA = "aaaaaaaa-0000-4000-8000-000000000001"; // PM
const PRIYA = "aaaaaaaa-0000-4000-8000-000000000002"; // designer
const ROHAN = "aaaaaaaa-0000-4000-8000-000000000003"; // developer
const MEERA = "aaaaaaaa-0000-4000-8000-000000000004"; // developer
const CHARITO = "aaaaaaaa-0000-4000-8000-000000000005"; // client
const PAUL = "aaaaaaaa-0000-4000-8000-000000000006"; // client executive

const member = (userId: string, name: string, role: "pm" | "member" | "client", approver = false) => ({
    userId,
    name,
    email: `${name.split(" ")[0].toLowerCase()}@example.com`,
    role,
    clientRole: null,
    approver,
    membershipId: null,
    active: true,
    canEditPlan: role === "pm",
});
const TEAM = {
    canManage: true,
    candidates: [],
    members: [
        member(ASHA, "Asha Rao", "pm"),
        member(PRIYA, "Priya Shah", "member"),
        member(ROHAN, "Rohan Mehta", "member"),
        member(MEERA, "Meera Iyer", "member"),
        member(CHARITO, "Charito Reyes", "client"),
        member(PAUL, "Paul Grant", "client", true),
    ],
};
const ctx = {
    user: { id: ASHA, email: "asha@example.com", fullName: "Asha Rao", emailVerified: true },
    company: { id: "c1", name: "AI check", role: "admin", settings: {}, timezone: null },
} as never;
const today = todayIn(null);

/* ------------------------------ Grounding helpers ------------------------------ */

const grounded = (output: string, input: string, what: string): Check => {
    const stray = strayNumbers(output, input);
    return [stray.length === 0, `${what}: no number AI wasn't given${stray.length ? ` (stray: ${stray.join(", ")})` : ""}`];
};
const leaks = (output: string, internal: string[]) => internal.filter((t) => output.toLowerCase().includes(t.toLowerCase()));
const noLeak = (output: string, internal: string[], what: string): Check => {
    const found = leaks(output, internal);
    return [found.length === 0, `${what}${found.length ? ` (found: ${found.join("; ")})` : ""}`];
};
const ranAi = (runs: Runs, feature: string, before: number): Check => [
    runs.slice(before).some((r) => r.feature === feature),
    `one AI run recorded as ${feature}`,
];

/* ------------------------------ The running project ------------------------------ */

export type Scenario = {
    project: ProjectRecord;
    plan: PlanSnapshot;
    requirements: { id: string; code: string; statement: string }[];
    summary: ReturnType<typeof summaryParts>;
    started: string;
};

/**
 * The drafted plan as a running project: ids become uuids, the plan moves (in whole weeks) so it started six weeks
 * ago, past work is done except one overdue and one blocked task, and people own the work.
 */
export function runningProject(source: MemoryPlanRepository, project: ProjectRecord, fileName: string, reading: Reading): Scenario {
    const ids = new Map(source.items.map((i) => [i.id, randomUUID()]));
    const starts = source.items
        .map((i) => i.startDate)
        .filter((d): d is string => !!d)
        .sort();
    const first = starts[0] ?? today;
    const target = addDays(today, -42);
    const shift = Math.round((toDay(target) - toDay(first)) / 7) * 7;
    const move = (d: string | null) => (d ? fromDay(toDay(d) + shift) : null);
    const owners = [PRIYA, ROHAN, MEERA];
    let overdue = false;
    let blocked = false;
    const items: PlanItem[] = source.items.map((i, n) => {
        const startDate = move(i.startDate);
        const endDate = move(i.endDate);
        let status: PlanItem["status"] = "not_started";
        if (i.type !== "phase" && endDate && endDate < today) {
            status = "done";
            if (!overdue && i.type === "task" && n % 3 === 0) {
                status = "in_progress";
                overdue = true;
            }
        } else if (i.type !== "phase" && startDate && startDate <= today) {
            status = "in_progress";
            if (!blocked && i.type === "task") {
                status = "blocked";
                blocked = true;
            }
        }
        return {
            ...i,
            id: ids.get(i.id)!,
            parentId: i.parentId ? (ids.get(i.parentId) ?? null) : null,
            review: null,
            startDate,
            endDate,
            status,
            ownerId: i.type === "phase" ? null : owners[n % owners.length],
            clientVisible: i.type !== "task",
            requirementIds: [...i.requirementIds],
        };
    });
    return {
        project: { ...project, startDate: target, endDate: move(project.endDate), healthSettings: {} },
        plan: {
            items,
            dependencies: source.deps.map((d) => ({ ...d, id: randomUUID(), predecessorId: ids.get(d.predecessorId)!, successorId: ids.get(d.successorId)! })),
        },
        requirements: source.reqs,
        summary: summaryParts(aiParts([{ fileName, reading }]), []),
        started: target,
    };
}

const snapshot = (s: PlanSnapshot): PlanSnapshot => ({ items: s.items.map((i) => ({ ...i })), dependencies: s.dependencies.map((d) => ({ ...d })) });
const planText = (s: Scenario) => JSON.stringify(s.plan.items.map((i) => [i.title, i.startDate, i.endDate, i.status]));

/* ======================================= Features ======================================= */

export type Feature = { name: string; feature: string; run: () => Promise<Check[]> };

/** Features that need the running project made from a mock SOW. */
export function projectFeatures(ai: AIService, runs: Runs, s: Scenario): Feature[] {
    const plans = {
        load: async () => snapshot(s.plan),
        canApprove: async () => true,
        canEdit: async () => true,
        requirements: async () => s.requirements,
        baselines: async () => [{ version: 1, approvedAt: `${s.started}T09:00:00Z` }],
        latestBaseline: async () => ({ version: 2, snapshot: snapshot(s.plan) }),
        ownerChoices: async () => [],
        loadMany: async () => new Map([[s.project.id, snapshot(s.plan)]]),
    };
    const projects = { findById: async () => s.project };
    const team = { team: async () => TEAM };
    const docs = { summaryFor: async () => ({ parts: s.summary }) };
    const health = {
        level: "at_risk",
        reasons: [{ text: "Internal: the lead developer is on leave next week" }, { text: "Progress is behind plan" }],
        basedOnOutdated: false,
        startsIn: null,
        progress: { planned: 55, actual: 40, forecastEnd: s.project.endDate, baselineEnd: s.project.endDate, daysAhead: -4 },
        nextMilestones: [],
        computedAt: "",
    };
    const milestone = s.plan.items.find((i) => i.type === "milestone" && i.startDate && i.startDate > today);
    const deliverable = [...s.plan.items]
        .filter((i) => i.type === "deliverable" && i.requirementIds.length)
        .sort((a, b) => b.requirementIds.length - a.requirementIds.length)[0];

    /* ------------------------------ M10.05 Risk scan ------------------------------ */
    const riskScan: Feature = {
        name: "M10.05 Risk scan",
        feature: "risk_scan",
        run: async () => {
            let stored: { factsHash: string; facts: never[]; suggestions: never[]; createdAt: string } | null = null;
            const svc = new RiskScanService(
                {
                    latest: async () => (stored ? { id: "s1", ...stored } : null),
                    dismissed: async () => new Set(),
                    save: async (_c: string, _u: string, _p: string, x: { factsHash: string; facts: never[]; suggestions: never[] }) => (
                        (stored = { ...x, createdAt: new Date().toISOString() }),
                        ok({ id: "s1" })
                    ),
                } as never,
                plans as never,
                projects as never,
                { forProject: async () => health as never },
                { activity: async () => new Map(), names: async () => new Map() },
                { list: async () => [] },
                { raise: async () => ok({ id: "r1" }) } as never,
                {
                    gaps: async () => ({ gaps: [{ text: "No named approver for design sign off", detail: null }] }),
                    actions: async () => ({
                        items: [
                            {
                                title: "Send brand assets",
                                dueDate: addDays(today, -3),
                                overdue: true,
                                status: "open",
                                ownerId: CHARITO,
                                ownerLabel: "Charito Reyes",
                            },
                        ],
                        people: [{ userId: CHARITO, role: "client" }],
                    }),
                    changes: async () => [{ code: "CR-1", title: "Add a loyalty programme", status: "assessed", endEffect: 6 }],
                    summary: async () => ({ parts: s.summary }),
                },
                { gaps: async () => [] },
                ai,
            );
            const before = runs.length;
            const r = await svc.scan(ctx, s.project.id);
            const checks: Check[] = [[r.ok, `a scan came back${r.ok ? "" : `: ${r.error.message}`}`]];
            if (!r.ok) return checks;
            r.data.suggestions.forEach((x) => console.log(`   risk: ${x.title} (${x.likelihood}/${x.impact}) [${x.factIds.join(",")}] ${x.reason}`));
            checks.push(ranAi(runs, "risk_scan", before));
            checks.push([r.data.suggestions.length >= 1 && r.data.suggestions.length <= 7, `1 to 7 suggestions (${r.data.suggestions.length})`]);
            checks.push([r.data.suggestions.every((x) => x.evidence.length > 0), "every suggestion rests on facts Hourswise gave"]);
            const after = runs.length;
            const again = await svc.scan(ctx, s.project.id);
            checks.push([again.ok && again.data.reused && runs.length === after, "same facts again: shown without a new AI run"]);
            return checks;
        },
    };

    /* ------------------------------ M16.04 Test cases ------------------------------ */
    const testCases: Feature = {
        name: "M16.04 Draft test cases",
        feature: "test_cases",
        run: async () => {
            if (!deliverable) return [[false, "the drafted plan has a deliverable linked to requirements"]];
            const svc = new QualityService(
                {} as never,
                plans as never,
                projects as never,
                {} as never,
                ai,
                { notify: async () => undefined },
                {} as never,
                {} as never,
            );
            const linked = s.requirements.filter((r) => deliverable.requirementIds.includes(r.id));
            const before = runs.length;
            const r = await svc.draftCases(ctx, s.project.id, deliverable.id);
            const checks: Check[] = [[r.ok, `cases came back for "${deliverable.title}" (${linked.length} requirements)${r.ok ? "" : `: ${r.error.message}`}`]];
            if (!r.ok) return checks;
            r.data.cases.slice(0, 6).forEach((c) => console.log(`   case ${c.requirementCode}: ${c.title} | expected: ${c.expected ?? "-"}`));
            checks.push(ranAi(runs, "test_cases", before));
            checks.push([r.data.cases.every((c) => linked.some((l) => l.id === c.requirementId)), "every case belongs to a linked requirement"]);
            const covered = new Set(r.data.cases.map((c) => c.requirementId));
            checks.push([linked.every((l) => covered.has(l.id)), `every linked requirement has a case (${covered.size} of ${linked.length})`]);
            checks.push([r.data.cases.every((c) => !!c.expected), "every case says what should happen"]);
            return checks;
        },
    };

    /* ------------------------------ M11 Change control ------------------------------ */
    const crBase = {
        id: "cr1",
        projectId: s.project.id,
        companyId: "c1",
        number: 1,
        title: "Add a customer loyalty programme",
        description: "The client wants customers to earn points on every order and redeem them at checkout, with a points balance on the account page.",
        requestedByUser: CHARITO,
        requestedByName: "Charito Reyes",
        requestedOn: today,
        reason: "Their marketing team launches a loyalty campaign in the spring.",
        types: ["scope"],
        source: "client",
        sourceDocumentId: null,
        sourceLogEntryId: null,
        impact: { scope: null, ops: [], effortHours: null, people: [], itemIds: [], requirementIds: [], newRequirements: [], draft: null },
        affectedItemIds: [],
        endEffectDays: null,
        status: "assessed",
        decidedBy: null,
        decidedAt: null,
        decisionReason: null,
        deferUntil: null,
        version: 1,
        sendKind: null,
        sentVersion: null,
        sentAt: null,
        sentBy: null,
        recipients: [],
        dueOn: null,
        showCost: false,
        clientSummary: null,
        response: null,
        responseBy: null,
        responseVersion: null,
        responseAt: null,
        responseReason: null,
        appliedAt: null,
        appliedBy: null,
        baselineVersion: null,
        agreed: null,
        createdItemIds: [],
        broadcastAt: null,
        attachments: [],
        createdBy: ASHA,
        createdAt: "",
    };
    const changeService = (cr: Record<string, unknown>, baselines: Map<number, PlanSnapshot> = new Map()) =>
        new ChangeService(
            { get: async () => cr, update: async () => ok(null), costs: async () => new Map() } as never,
            { ...plans, baseline: async (_p: string, v: number) => (baselines.has(v) ? { snapshot: baselines.get(v)! } : null) } as never,
            {} as never,
            projects as never,
            team as never,
            { names: async () => new Map() },
            docs as never,
            {} as never,
            { recordAppliedChange: async () => undefined },
            {} as never,
            ai,
            { notify: async () => undefined },
            { recordEvent: async () => undefined } as never,
        );
    const impact: Feature = {
        name: "M11.02 Draft impact",
        feature: "change_impact",
        run: async () => {
            const before = runs.length;
            const r = await changeService(crBase).draftImpact(ctx, "cr1");
            const checks: Check[] = [[r.ok, `an impact draft came back${r.ok ? "" : `: ${r.error.message}`}`]];
            if (!r.ok) return checks;
            const titles = new Map(s.plan.items.map((i) => [i.id, i.title]));
            r.data.affectedItems.forEach((a) => console.log(`   affects: ${titles.get(a.id)}: ${a.reason}`));
            r.data.newTasks.forEach((t) => console.log(`   new task: ${t.title} (${t.effortHours ?? "?"}h)`));
            console.log(`   effort ${r.data.effortHours ?? "-"}h; scope: ${r.data.scopeNote ?? "-"}`);
            checks.push(ranAi(runs, "change_impact", before));
            checks.push([r.data.affectedItems.length > 0 || r.data.newTasks.length > 0, "names affected plan items or new work"]);
            checks.push([r.data.affectedItems.every((a) => titles.has(a.id)), "every affected item is a real plan item"]);
            return checks;
        },
    };
    const moved = milestone ? fromDay(toDay(milestone.startDate!) + 7) : null;
    const ops = milestone && moved ? [{ op: "move" as const, itemId: milestone.id, startDate: moved, endDate: moved }] : [];
    const clientSummary: Feature = {
        name: "M11.05 Client summary of a change",
        feature: "change_client_summary",
        run: async () => {
            if (!milestone) return [[false, "the drafted plan has a future milestone to move"]];
            const cr = { ...crBase, status: "proceeding", impact: { ...crBase.impact, ops } };
            const svc = changeService(cr);
            const plain = await svc.clientSummary(ctx, "cr1", { showCost: false, useAi: false });
            const before = runs.length;
            const r = await svc.clientSummary(ctx, "cr1", { showCost: false, useAi: true });
            const checks: Check[] = [[r.ok && r.data.ai, `an AI summary came back${r.ok ? "" : `: ${r.error.message}`}`]];
            if (!r.ok || !plain.ok) return checks;
            console.log(`   summary: ${r.data.text.replace(/\n+/g, " / ").slice(0, 600)}`);
            checks.push(ranAi(runs, "change_client_summary", before));
            checks.push(grounded(r.data.text, plain.data.text, "dates and numbers come from the drafted summary"));
            const internalTasks = s.plan.items
                .filter((i) => i.type === "task" && !i.clientVisible)
                .map((i) => i.title)
                .filter((t) => t.length > 12);
            checks.push(noLeak(r.data.text, [...internalTasks, "cost", "budget", "£", "$", "€", "₹"], "no internal tasks and no money (cost not shown)"));
            checks.push([!/\s[–—-]\s/.test(r.data.text), "no dashes"]);
            checks.push([!r.data.text.includes("**"), "plain text, no Markdown asterisks (the portal shows it as written)"]);
            return checks;
        },
    };
    const broadcast: Feature = {
        name: "M11.08 Broadcast an applied change",
        feature: "change_broadcast",
        run: async () => {
            if (!milestone) return [[false, "the drafted plan has a future milestone to move"]];
            const before1 = snapshot(s.plan);
            const after = snapshot(s.plan);
            after.items = after.items.map((i) => (i.id === milestone.id ? { ...i, startDate: moved, endDate: moved } : i));
            const cr = { ...crBase, status: "applied", baselineVersion: 2, impact: { ...crBase.impact, ops } };
            const svc = changeService(
                cr,
                new Map([
                    [1, before1],
                    [2, after],
                ]),
            );
            const plain = await svc.broadcastDraft(ctx, "cr1", false);
            const before = runs.length;
            const r = await svc.broadcastDraft(ctx, "cr1", true);
            const checks: Check[] = [[r.ok && !r.data.aiNote, `an AI message came back${r.ok ? (r.data.aiNote ?? "") : `: ${r.error.message}`}`]];
            if (!r.ok || !plain.ok) return checks;
            console.log(`   message: ${r.data.message.replace(/\n+/g, " / ").slice(0, 600)}`);
            checks.push(ranAi(runs, "change_broadcast", before));
            checks.push(grounded(r.data.message, plain.data.message, "dates and numbers come from the drafted message"));
            checks.push([!r.data.message.includes("**"), "plain text, no Markdown asterisks"]);
            checks.push([r.data.message.includes("CR-1") || r.data.message.toLowerCase().includes("loyalty"), "says which change it is"]);
            return checks;
        },
    };

    /* ------------------------------ M13.05 Message draft ------------------------------ */
    const message: Feature = {
        name: "M13.05 Draft a message to the client",
        feature: "message_draft",
        run: async () => {
            const facts = {
                plans,
                health: { forProjects: async () => new Map([[s.project.id, health]]) },
                risks: { openBlockers: async () => new Map() },
                actions: {
                    clientActions: async () => [
                        {
                            id: "a1",
                            projectId: s.project.id,
                            title: "Send brand assets",
                            ownerId: CHARITO,
                            ownerName: null,
                            dueDate: addDays(today, -3),
                            status: "open",
                        },
                    ],
                },
                repo: {
                    changeFacts: async () => [],
                    escalations: async () => [],
                    clientStatuses: async () => new Map(),
                    daySummaries: async () => new Map(),
                    names: async () => new Map([[CHARITO, { name: "Charito Reyes", email: "charito@example.com" }]]),
                    clientHolidays: async () => new Map(),
                },
            };
            const record = {
                ...s.project,
                companyId: "c1",
                kind: "client" as const,
                clientOrgId: "org1",
                clientTimezone: null,
                clientStatusHidden: false,
                archivedAt: null,
                planChanges: null,
            };
            const svc = new GovernanceService(
                {} as never,
                facts as never,
                { findById: async () => record as never },
                { canApprove: async () => true },
                {} as never,
                {} as never,
                team,
                null,
                { notify: async () => undefined },
                {} as never,
                {} as never,
                ai,
                null,
            );
            const input = { purpose: "status_update" as const, tone: "friendly" as const, toClient: true };
            const plain = await svc.draft(ctx, s.project.id, { ...input, useAi: false });
            const before = runs.length;
            const r = await svc.draft(ctx, s.project.id, { ...input, useAi: true });
            const checks: Check[] = [[r.ok && r.data.ai, `an AI draft came back${r.ok ? (r.data.note ?? "") : `: ${r.error.message}`}`]];
            if (!r.ok || !plain.ok) return checks;
            console.log(`   subject: ${r.data.subject}\n   body: ${r.data.body.replace(/\n+/g, " / ").slice(0, 600)}`);
            checks.push(ranAi(runs, "message_draft", before));
            checks.push(grounded(r.data.body, plain.data.body, "dates and numbers come from the rule draft"));
            checks.push(noLeak(r.data.body, ["lead developer", "on leave", "Internal"], "a client message has no internal reasons"));
            checks.push([!/\s[–—-]\s/.test(r.data.body), "no dashes"]);
            return checks;
        },
    };

    /* ------------------------------ M17.01 Verify requirements ------------------------------ */
    const verify: Feature = {
        name: "M17.01 Verify requirements at closure",
        feature: "closure_requirements",
        run: async () => {
            const delivs = s.plan.items.filter((i) => i.type === "deliverable" && i.requirementIds.length);
            if (!delivs.length || s.requirements.length < 3) return [[false, "the drafted plan links requirements to deliverables"]];
            // Evidence for the first deliverable only, written to meet its requirements; the rest have none.
            const withEvidence = delivs[0];
            const shown = s.requirements.filter((r) => withEvidence.requirementIds.includes(r.id));
            const evidenceLines = { [withEvidence.id]: shown.map((r) => `Client accepted in UAT on ${addDays(today, -5)}: ${r.statement}`) };
            const linked: Record<string, string[]> = {};
            for (const d of delivs) for (const rid of d.requirementIds) (linked[rid] ??= []).push(d.id);
            const svc = closureService(ai, {
                requirements: s.requirements.map((r) => ({ ...r, status: "delivered" as const })),
                deliverableIds: delivs.map((d) => d.id),
                linkedRequirements: linked,
                deliverables: delivs.map((d) => ({
                    id: d.id,
                    title: d.title,
                    status: "done",
                    ownerId: null,
                    evidence: "accepted" as never,
                    signOff: "approved" as const,
                })),
                evidenceLines,
            });
            const before = runs.length;
            const r = await svc.verifyRequirements(ctx, s.project.id);
            const checks: Check[] = [[r.ok, `verdicts came back${r.ok ? "" : `: ${r.error.message}`}`]];
            if (!r.ok) return checks;
            checks.push(ranAi(runs, "closure_requirements", before));
            checks.push([r.data.length === s.requirements.length, `a verdict for every open requirement (${r.data.length} of ${s.requirements.length})`]);
            const noEvidence = r.data.filter((v) => !shown.some((x) => x.id === v.id));
            const invented = noEvidence.filter((v) => v.verdict === "verified");
            checks.push([
                invented.length === 0,
                `no evidence: never verified${invented.length ? ` (verified: ${invented.map((v) => v.code).join(", ")})` : ""}`,
            ]);
            const withProof = r.data.filter((v) => shown.some((x) => x.id === v.id));
            checks.push([
                withProof.filter((v) => v.verdict === "verified").length >= Math.ceil(withProof.length / 2),
                `clear evidence: verified (${withProof.filter((v) => v.verdict === "verified").length} of ${withProof.length})`,
            ]);
            return checks;
        },
    };

    void planText;
    return [riskScan, testCases, impact, clientSummary, broadcast, message, verify];
}

/* ------------------------------ Closure service with sample facts ------------------------------ */

function closureService(
    ai: AIService,
    over: {
        requirements?: { id: string; code: string; statement: string; status: "open" | "delivered" | "verified" }[];
        deliverableIds?: string[];
        linkedRequirements?: Record<string, string[]>;
        deliverables?: { id: string; title: string; status: string; ownerId: string | null; evidence: never; signOff: "approved" | null }[];
        evidenceLines?: Record<string, string[]>;
    } = {},
) {
    const record = {
        projectId: "p1",
        startedAt: "",
        internalSummary: null as string | null,
        clientSummary: null as string | null,
        lessons: null as string | null,
        aiDrafted: {},
        acceptanceStatus: "not_sent",
        acceptanceVersion: 0,
        acceptanceApprover: null,
        acceptanceReason: null,
        acceptanceBy: null,
        acceptanceAt: null,
        handoverNotes: null as string | null,
        handoverReceiver: null,
        handoverStatus: "not_sent",
        handoverQuestion: null,
        handoverSentAt: null,
        handoverAnsweredAt: null,
    };
    const raw = {
        requirements: over.requirements ?? [],
        milestones: [
            { id: "m1", title: "Design sign off", status: "done", owner: "Priya Shah", endDate: "2026-10-30" },
            { id: "m2", title: "Beta release", status: "done", owner: "Rohan Mehta", endDate: "2026-11-20" },
            { id: "m3", title: "Launch", status: "done", owner: "Asha Rao", endDate: "2026-12-04" },
        ],
        tasks: [],
        risks: [{ id: "r1", type: "risk", title: "Hosting contract renewal is unconfirmed", owner: "Asha Rao", targetDate: "2026-12-20" }],
        clientActions: [],
        changes: [],
        signOffs: [],
        deliverableIds: over.deliverableIds ?? ["d1", "d2"],
        plannedEnd: "2026-11-27",
        scope: "A customer ordering app for iOS and Android with a web admin for the restaurant team.",
        changesApplied: [
            { title: "Add Apple Pay", clientVisible: true },
            { title: "Rework the internal estimate", clientVisible: false },
        ],
        risksClosed: 4,
        decisions: [
            { title: "Use Stripe for payments", occurredOn: "2026-09-15", clientVisible: true },
            { title: "Move Arjun to the platform team", occurredOn: "2026-10-02", clientVisible: false },
        ],
        documents: [
            { id: "doc1", title: "Statement of work", version: 2, clientVisible: true, path: "x", fileName: "sow.pdf" },
            { id: "doc2", title: "Runbook", version: 3, clientVisible: false, path: "y", fileName: "runbook.pdf" },
        ],
        contacts: [{ name: "Ravi Kumar", role: "Client IT lead", email: "ravi@example.com" }],
        allChanges: [
            { number: 1, title: "Add Apple Pay", status: "applied", clientVisible: true },
            { number: 2, title: "Rework the internal estimate", status: "applied", clientVisible: false },
        ],
        linkedRequirements: over.linkedRequirements ?? {},
    };
    const exceptions = [
        {
            id: "e1",
            itemKey: "task:t9",
            itemTitle: "Accessibility audit report",
            reason: "The client will run it with their own auditor.",
            impact: "None on launch.",
            clientFacing: true,
            createdAt: "",
        },
        {
            id: "e2",
            itemKey: "defect:7",
            itemTitle: "Flaky build pipeline",
            reason: "Engineering fixes it next sprint.",
            impact: "Slower internal releases.",
            clientFacing: false,
            createdAt: "",
        },
    ];
    const repo = {
        get: async () => record,
        update: async (_p: string, patch: Partial<typeof record>) => (Object.assign(record, patch), ok(null)),
        exceptions: async () => exceptions,
        facts: async () => raw,
    };
    const svc = new ClosureService(
        repo as never,
        { download: async () => fail("x", "x") },
        ai,
        { notify: async () => undefined },
        { recordEvent: async () => undefined } as never,
        {
            project: async () => ({ id: "p1", name: "Flick Ordering App", kind: "client", status: "active", closedAt: null, closedWithoutAcceptance: null }),
            canManage: async () => true,
            quality: async () => ({
                deliverables: over.deliverables ?? [
                    {
                        id: "d1",
                        title: "iOS and Android app",
                        status: "done",
                        ownerId: ROHAN,
                        evidence: "accepted" as never,
                        signOff: "approved" as const,
                        endDate: "2026-11-27",
                    },
                    {
                        id: "d2",
                        title: "Restaurant web admin",
                        status: "done",
                        ownerId: MEERA,
                        evidence: "accepted" as never,
                        signOff: "approved" as const,
                        endDate: "2026-12-04",
                    },
                ],
                openDefects: [{ id: "x7", number: 7, title: "Order history crashes on Android 11", severity: "medium", owner: "Rohan Mehta" }],
                closedDefects: 38,
                evidenceLines: over.evidenceLines ?? {},
            }),
            people: async () => ({ members: [{ userId: ASHA, name: "Asha Rao" }], clients: [{ userId: CHARITO, name: "Charito Reyes", approver: true }] }),
            requestAcceptance: async () => ok({ sent: 1 }),
            portalProject: async () => null,
            portalFile: async () => null,
        } as never,
    );
    return Object.assign(svc, { record, raw, exceptions });
}

/* ------------------------------ Features on sample data ------------------------------ */

/** Features that run on the unit tests' sample data, once per check. */
export function fixtureFeatures(ai: AIService, runs: Runs): Feature[] {
    /* ------------------------------ M09.02 Meeting notes ------------------------------ */
    const meeting: Feature = {
        name: "M09.02 Extract actions from meeting notes",
        feature: "meeting_actions",
        run: async () => {
            const notes = [
                "Weekly sync with Flick, Monday.",
                "Attendees: Asha, Priya, Rohan, Charito (Flick).",
                "Checkout designs reviewed. Charito liked the single page flow.",
                "Decision: we go with the single page checkout and drop the three step version.",
                "Priya to send the revised checkout screens by Thursday.",
                "Charito will upload the final brand guidelines tomorrow.",
                "Rohan to set up the staging environment for the payments test before Friday.",
                "Someone from their finance team needs to confirm the VAT rules; nobody was named.",
                "Next sync is in two weeks.",
            ].join("\n");
            const svc = new CoordinationService(
                {} as never,
                {} as never,
                {} as never,
                { team: async () => TEAM as never },
                {} as never,
                {} as never,
                ai,
                { notify: async () => undefined },
                { recordPatch: async () => undefined, recordEvent: async () => undefined },
            );
            const before = runs.length;
            const r = await svc.extract(ctx, "p1", { notes, file: null, meetingDate: "2027-01-04" });
            const checks: Check[] = [[r.ok, `actions came back${r.ok ? "" : `: ${r.error.message}`}`]];
            if (!r.ok) return checks;
            r.data.actions.forEach((a) => console.log(`   action: ${a.title} | ${a.ownerName ?? "no owner"} | due ${a.dueDate ?? "-"} | "${a.quote}"`));
            r.data.decisions.forEach((d) => console.log(`   decision: ${d.text}`));
            if (r.data.dropped) console.log(`   dropped ${r.data.dropped} item(s) whose quote wasn't in the notes`);
            checks.push(ranAi(runs, "meeting_actions", before));
            const owner = (word: string) => r.data.actions.find((a) => a.title.toLowerCase().includes(word) || a.quote.toLowerCase().includes(word));
            checks.push([owner("checkout")?.ownerId === PRIYA, "Priya owns the checkout screens"]);
            checks.push([owner("brand")?.ownerId === CHARITO, "Charito (client) owns the brand guidelines"]);
            checks.push([owner("staging")?.ownerId === ROHAN, "Rohan owns the staging environment"]);
            const vat = owner("vat");
            checks.push([!vat || vat.ownerId === null, "the unnamed finance person isn't matched to anyone"]);
            checks.push([owner("checkout")?.dueDate === "2027-01-07", `"by Thursday" after Monday 4 Jan is 7 Jan (${owner("checkout")?.dueDate ?? "none"})`]);
            checks.push([r.data.decisions.some((d) => d.text.toLowerCase().includes("single page")), "the decision is picked up"]);
            return checks;
        },
    };

    /* ------------------------------ M15.01 Report narrative ------------------------------ */
    const narrative: Feature = {
        name: "M15.01 Draft report narrative (client report)",
        feature: "report_narrative",
        run: async () => {
            const period = { start: "2026-12-01", end: "2026-12-07" };
            const sections = buildSections(
                normaliseSections(
                    ["status", "progress", "milestones", "work", "risks", "changes", "client_actions", "decisions", "quality"].map((key) => ({ key })) as never,
                ),
                REPORT_FACTS,
                "client",
                period,
            );
            const report = {
                id: "rep1",
                projectId: "p1",
                templateId: null,
                templateKey: "client_weekly",
                title: "Weekly update, 1 to 7 December",
                audience: "client",
                periodStart: period.start,
                periodEnd: period.end,
                status: "draft",
                version: 1,
                parentId: null,
                intro: null,
                showLogo: true,
                summary: null,
                summaryAi: false,
                sections,
                accepted: [],
                generatedAt: "",
                verifiedAt: null,
                verifiedBy: null,
                sharedAt: null,
                sharedBy: null,
                recipients: [],
                createdBy: ASHA,
                createdAt: "",
            } as unknown as ReportRecord;
            const svc = new ReportService(
                { get: async () => report, update: async (_id: string, patch: Partial<ReportRecord>) => (Object.assign(report, patch), ok(null)) } as never,
                ai,
                { notify: async () => undefined },
                {} as never,
                { recordEvent: async () => undefined } as never,
                { canManage: async () => true } as never,
            );
            const input = JSON.stringify(sections.map((x) => x.lines));
            const before = runs.length;
            const r = await svc.draftNarrative(ctx, "rep1");
            const checks: Check[] = [[r.ok, `paragraphs came back${r.ok ? ` (${r.data.filled} filled)` : `: ${r.error.message}`}`]];
            if (!r.ok) return checks;
            const text = [report.summary ?? "", ...report.sections.map((x) => x.narrative ?? "")].join("\n");
            console.log(`   summary: ${report.summary ?? "-"}`);
            report.sections.filter((x) => x.narrative).forEach((x) => console.log(`   [${x.key}] ${x.narrative}`));
            checks.push(ranAi(runs, "report_narrative", before));
            checks.push([r.data.filled >= 3, "most sections get a paragraph"]);
            checks.push([report.sections.every((x) => !x.narrative || x.narrativeAi), "every AI paragraph is marked AI drafted until reviewed"]);
            checks.push(grounded(text, input, "numbers come from the section lines"));
            checks.push(
                noLeak(
                    text,
                    ["resign", "Arjun", "Internal admin tool", "rework the estimate", "login bug", "missed", "check-in", "stale"],
                    "a client report never mentions internal risks, people moves, internal work or check-ins",
                ),
            );
            return checks;
        },
    };

    /* ------------------------------ M15.05 Insight wording ------------------------------ */
    const wording: Feature = {
        name: "M15.05 Insight wording",
        feature: "insight_wording",
        run: async () => {
            let saved: Record<string, string> | null = null;
            const svc = new PatternService(
                {
                    patternFacts: async () => {
                        const { today: _t, staleItems: _s, ...raw } = patternFacts();
                        return raw as never;
                    },
                    wording: async () => saved,
                    saveWording: async (_p: string, _c: string, _sig: string, w: Record<string, string>) => ((saved = w), ok(null)),
                } as never,
                ai,
                { staleItems: async () => 1, canManage: async () => true },
            );
            const calculated = await svc.forProject(ctx, "p1", { word: false });
            const before = runs.length;
            const r = await svc.forProject(ctx, "p1");
            const checks: Check[] = [[r.ready && r.worded, `insights were worded${r.ready ? "" : ` (not ready: ${r.missing.join("; ")})`}`]];
            if (!r.ready || !calculated.ready) return checks;
            r.insights.forEach((i) => console.log(`   ${i.key}: ${i.headline}`));
            checks.push(ranAi(runs, "insight_wording", before));
            const worded = r.insights.filter((i) => i.calculated);
            checks.push([
                worded.length >= Math.ceil(r.insights.length / 2),
                `most insights reworded (${worded.length} of ${r.insights.length}); any that changed a number keep the calculated words`,
            ]);
            const input = calculated.insights.map((i) => `${i.title} ${i.headline}`).join("\n");
            checks.push(grounded(r.insights.map((i) => i.headline).join("\n"), input, "every number is kept exactly"));
            checks.push(noLeak(r.insights.map((i) => i.headline).join("\n"), ["Asha", "Priya", "Rohan", "Charito"], "no individual people"));
            const after = runs.length;
            await svc.forProject(ctx, "p1");
            checks.push([runs.length === after, "the same facts again reuse the saved wording, no new AI run"]);
            return checks;
        },
    };

    /* ------------------------------ M08.05 End of day summary ------------------------------ */
    const endOfDay: Feature = {
        name: "M08.05 End of day summary",
        feature: "end_of_day_summary",
        run: async () => {
            const day = "2027-01-04";
            const feed: FeedEntry[] = [
                {
                    id: "1",
                    type: "progress",
                    at: `${day}T04:10:00Z`,
                    personId: PRIYA,
                    text: "Checkout screens: Done",
                    detail: null,
                    link: "/projects/p1/plan?item=a",
                },
                {
                    id: "2",
                    type: "progress",
                    at: `${day}T06:30:00Z`,
                    personId: ROHAN,
                    text: "Payments API: 60%",
                    detail: "Card flow works; refunds next",
                    link: "/projects/p1/plan?item=b",
                },
                {
                    id: "3",
                    type: "blocker",
                    at: `${day}T07:00:00Z`,
                    personId: ROHAN,
                    text: "Blocker raised: waiting for Stripe test keys from the client",
                    detail: null,
                    link: "/projects/p1/risks?item=r1",
                },
                {
                    id: "4",
                    type: "check_in",
                    at: `${day}T11:00:00Z`,
                    personId: MEERA,
                    text: "Meera checked in",
                    detail: "Admin orders list: In progress. Needs the API by Wednesday.",
                    link: null,
                },
            ] as never;
            const saved: { lines: { text: string }[] | null; byAi: boolean }[] = [];
            const repo = {
                available: true,
                hasSummary: async () => false,
                feed: async () => feed,
                names: async () =>
                    new Map([
                        [PRIYA, "Priya Shah"],
                        [ROHAN, "Rohan Mehta"],
                        [MEERA, "Meera Iyer"],
                    ]),
                saveSummary: async (_c: string, x: { lines: { text: string }[] | null; byAi: boolean }) => (saved.push(x), true),
                projectPms: async () => new Map([["p1", [ASHA]]]),
            };
            const workspace = {
                company: { id: "c1", name: "AI check", timezone: "Asia/Kolkata", settings: {} },
                projects: [{ id: "p1", name: "Flick Ordering App", settings: {}, members: [], timezone: null, healthSettings: {} }],
                people: [],
                tasks: [],
                leave: [],
                existing: new Map(),
            };
            const jobs = new CheckInJobs(repo as never, { notify: async () => undefined }, new CheckInLinks("s"), ai, () => Date.parse(`${day}T13:00:00Z`));
            const before = runs.length;
            await jobs.summaries([workspace] as never);
            const lines = saved[0]?.lines ?? null;
            const checks: Check[] = [[!!lines && saved[0].byAi, "a summary was written by AI"]];
            if (!lines) return checks;
            lines.forEach((l) => console.log(`   line: ${l.text}`));
            checks.push(ranAi(runs, "end_of_day_summary", before));
            checks.push(grounded(lines.map((l) => l.text).join("\n"), JSON.stringify(feed), "numbers come from the day's updates"));
            checks.push([lines.some((l) => /stripe|keys|block/i.test(l.text)), "the blocker is mentioned"]);
            checks.push([lines.length <= 8, "at most 8 lines"]);
            return checks;
        },
    };

    /* ------------------------------ M12.05 Resource recommendations ------------------------------ */
    const resources: Feature = {
        name: "M12.05 Suggest fixes for overload",
        feature: "resource_recommendations",
        run: async () => {
            const week = weekStarts(today, 1)[0];
            const end = addDays(week, 4);
            const repo = new PlanStore();
            repo.owners = [
                { userId: ROHAN, name: "Rohan", email: "r@x", role: "member" },
                { userId: PRIYA, name: "Priya", email: "p@x", role: "member" },
                { userId: MEERA, name: "Meera", email: "m@x", role: "member" },
                { userId: ASHA, name: "Asha", email: "a@x", role: "pm" },
            ] as never;
            repo.items = [
                normaliseItem({ id: "ph", type: "phase", title: "Build" }),
                normaliseItem({
                    id: "t1",
                    type: "task",
                    title: "Checkout design",
                    parentId: "ph",
                    startDate: week,
                    endDate: end,
                    effortHours: 30,
                    ownerId: ROHAN,
                }),
                normaliseItem({
                    id: "t2",
                    type: "task",
                    title: "Payments API",
                    parentId: "ph",
                    startDate: week,
                    endDate: end,
                    effortHours: 20,
                    ownerId: ROHAN,
                }),
                normaliseItem({
                    id: "t3",
                    type: "task",
                    title: "Order history screen",
                    parentId: "ph",
                    startDate: week,
                    endDate: addDays(end, 21),
                    effortHours: 30,
                    ownerId: ROHAN,
                }),
            ];
            const task = (id: string, title: string, effortHours: number, ownerId: string, visible = true): WorkloadTask =>
                ({
                    id,
                    projectId: visible ? "p1" : null,
                    projectName: visible ? "Flick" : null,
                    title: visible ? title : null,
                    type: "task",
                    status: "in_progress",
                    startDate: week,
                    endDate: end,
                    effortHours,
                    visible,
                    ownerId,
                }) as never;
            const tasks = [
                task("t1", "Checkout design", 30, ROHAN),
                task("t2", "Payments API", 20, ROHAN),
                task("t3", "Order history screen", 10, ROHAN),
                task("x", "", 16, ROHAN, false),
            ];
            const project = { id: "p1", companyId: "c1", name: "Flick", kind: "client", status: "active", planChanges: null } as unknown as ProjectRecord;
            const planService = new PlanService(
                repo,
                { findById: async () => project, setStatus: async () => ok(null) } as never,
                {} as never,
                {} as never,
                { recordEvent: async () => undefined, recordPatch: async () => undefined } as never,
                { notify: async () => undefined },
                { audience: async () => [] },
            );
            const svc = new WorkloadService(
                { items: async () => tasks, unowned: async () => [] } as never,
                {
                    availability: async () => [
                        { userId: ROHAN, workingDays: null, hoursPerDay: 8, timezone: null, roleTitle: "Developer" },
                        { userId: PRIYA, workingDays: null, hoursPerDay: 8, timezone: null, roleTitle: "Designer" },
                        { userId: MEERA, workingDays: null, hoursPerDay: 8, timezone: null, roleTitle: "Developer" },
                    ],
                    leave: async () => [],
                } as never,
                repo,
                planService,
                ai,
            );
            const members = [
                { userId: ROHAN, name: "Rohan" },
                { userId: PRIYA, name: "Priya" },
                { userId: MEERA, name: "Meera" },
            ];
            const before = runs.length;
            const r = await svc.suggest(ctx, "p1", members);
            const checks: Check[] = [[r.ok, `suggestions came back${r.ok ? (r.data.message ? `: ${r.data.message}` : "") : `: ${r.error.message}`}`]];
            if (!r.ok) return checks;
            r.data.suggestions.forEach((x) => console.log(`   ${x.text} | ${x.effect} | why: ${x.reason}`));
            checks.push(ranAi(runs, "resource_recommendations", before));
            checks.push([r.data.suggestions.length >= 1 && r.data.suggestions.length <= 5, `1 to 5 suggestions (${r.data.suggestions.length})`]);
            checks.push([r.data.suggestions.some((x) => x.reason.trim().length > 0), "explained (a reason that adds its own number is left out)"]);
            const given = r.data.suggestions.map((x) => `${x.text} ${x.effect}`).join("\n");
            checks.push(grounded(r.data.suggestions.map((x) => x.reason).join("\n"), given, "reasons use only the candidates' numbers"));
            checks.push([
                r.data.suggestions.every((x) => !x.text.includes("Priya") || x.kind !== "reassign"),
                "work moves within the same role (no developer task to the designer)",
            ]);
            return checks;
        },
    };

    /* ------------------------------ M17.03 Closing summary ------------------------------ */
    const summary: Feature = {
        name: "M17.03 Closing summary and lessons",
        feature: "closure_summary",
        run: async () => {
            const svc = closureService(ai);
            const before = runs.length;
            const r = await svc.draftSummary(ctx, "p1");
            const checks: Check[] = [[r.ok && r.data.ai, `summaries came back from AI${r.ok ? "" : `: ${r.error.message}`}`]];
            if (!r.ok) return checks;
            console.log(`   internal: ${svc.record.internalSummary?.replace(/\n+/g, " / ")}`);
            console.log(`   client: ${svc.record.clientSummary?.replace(/\n+/g, " / ")}`);
            console.log(`   lessons: ${svc.record.lessons?.replace(/\n+/g, " / ")}`);
            checks.push(ranAi(runs, "closure_summary", before));
            const client = svc.record.clientSummary ?? "";
            checks.push(
                noLeak(
                    client,
                    ["defect", "crash", "Flaky build", "Arjun", "internal estimate", "Hosting contract", "Runbook", "risk"],
                    "the client summary has no internal risks, defects, people moves or internal changes",
                ),
            );
            const facts = JSON.stringify({ raw: svc.raw, exceptions: svc.exceptions, defects: 38 });
            checks.push(
                grounded(
                    `${svc.record.internalSummary}\n${client}\n${svc.record.lessons ?? ""}`,
                    `${facts} ${today} 2 3 1 0`,
                    "numbers come from the project's facts",
                ),
            );
            checks.push([svc.record.aiDrafted && (svc.record.aiDrafted as { client?: boolean }).client === true, "marked AI drafted until the PM reviews it"]);
            return checks;
        },
    };

    /* ------------------------------ M17.05 Handover notes ------------------------------ */
    const handover: Feature = {
        name: "M17.05 Handover notes",
        feature: "handover_notes",
        run: async () => {
            const svc = closureService(ai);
            const before = runs.length;
            const r = await svc.draftHandoverNotes(ctx, "p1");
            const checks: Check[] = [[r.ok && r.data.ai, `notes came back from AI${r.ok ? "" : `: ${r.error.message}`}`]];
            if (!r.ok) return checks;
            const notes = svc.record.handoverNotes ?? "";
            console.log(`   notes: ${notes.replace(/\n+/g, " / ")}`);
            checks.push(ranAi(runs, "handover_notes", before));
            checks.push([notes.includes("Ravi"), "says who to ask (the client IT lead)"]);
            checks.push([/order history|defect|#?7/i.test(notes), "mentions the open defect to watch"]);
            checks.push(grounded(notes, JSON.stringify({ raw: svc.raw, exceptions: svc.exceptions }), "numbers come from the facts"));
            return checks;
        },
    };

    return [meeting, narrative, wording, endOfDay, resources, summary, handover];
}

/* ------------------------------ Sample data shared with the unit tests ------------------------------ */

const REPORT_FACTS: ReportFacts = {
    asOf: "2026-12-07T10:00:00Z",
    today: "2026-12-07",
    health: { level: "at_risk", reasons: ["Design is 3 days behind", "Budget is 80% used"], planned: 60, actual: 45, forecastEnd: "2027-02-10" },
    items: [
        { id: "m1", type: "milestone", title: "Design sign off", startDate: "2026-12-05", endDate: "2026-12-05", status: "done", clientVisible: true },
        { id: "m2", type: "milestone", title: "Beta", startDate: "2027-01-10", endDate: "2027-01-10", status: "not_started", clientVisible: true },
        { id: "d1", type: "deliverable", title: "Marketing website", startDate: "2026-11-20", endDate: "2026-12-06", status: "done", clientVisible: true },
        { id: "t1", type: "task", title: "Fix the login bug in staging", startDate: "2026-12-01", endDate: "2026-12-03", status: "done", clientVisible: false },
        {
            id: "d2",
            type: "deliverable",
            title: "Internal admin tool",
            startDate: "2026-12-08",
            endDate: "2026-12-20",
            status: "not_started",
            clientVisible: false,
        },
    ],
    doneInPeriod: ["m1", "d1", "t1"],
    risks: [
        {
            id: "r1",
            type: "risk",
            title: "Lead developer may resign",
            rating: "high",
            clientVisible: false,
            waitingOnClient: false,
            openedAt: "2026-12-02T00:00:00Z",
        },
        {
            id: "r2",
            type: "blocker",
            title: "Waiting for brand assets",
            rating: "medium",
            clientVisible: true,
            waitingOnClient: true,
            openedAt: "2026-12-03T00:00:00Z",
        },
    ],
    changes: [
        { number: 3, title: "Internal: rework the estimate", clientSummary: null, status: "assessed", sharedWithClient: false, at: "2026-12-04T00:00:00Z" },
        { number: 4, title: "Add Apple Pay", clientSummary: "Adds Apple Pay to checkout.", status: "sent", sharedWithClient: true, at: "2026-12-05T00:00:00Z" },
    ],
    clientActions: [{ title: "Send brand assets", owner: "Charito", dueDate: "2026-12-04", status: "open" }],
    decisions: [
        { title: "Use Stripe", occurredOn: "2026-12-02", clientVisible: true },
        { title: "Move Arjun to the app team", occurredOn: "2026-12-03", clientVisible: false },
    ],
    quality: [
        { itemId: "d1", title: "Marketing website", line: "18 of 20 passed, 2 defects open", blocking: 1 },
        { itemId: "d2", title: "Internal admin tool", line: "Not tested yet, 0 defects open", blocking: 0 },
    ],
    missedCheckIns: 2,
    staleItems: 1,
};

function patternFacts(): PatternFacts {
    const items: PatternFacts["items"] = [
        { id: "ph-d", parentId: null, type: "phase", title: "Design", status: "in_progress" },
        { id: "ph-b", parentId: null, type: "phase", title: "Build", status: "in_progress" },
    ];
    const baseline: PatternFacts["baseline"] = {};
    const doneOn: Record<string, string> = {};
    const startedOn: Record<string, string> = {};
    for (let i = 0; i < 10; i++) {
        items.push({ id: `d${i}`, parentId: "ph-d", type: "task", title: `Design task ${i}`, status: "done" });
        baseline[`d${i}`] = { startDate: "2026-11-02", endDate: "2026-11-06" };
        startedOn[`d${i}`] = "2026-11-02";
        doneOn[`d${i}`] = i < 6 ? "2026-11-11" : "2026-11-06";
    }
    for (let i = 0; i < 12; i++) {
        items.push({ id: `b${i}`, parentId: "ph-b", type: "task", title: `Build task ${i}`, status: "done" });
        baseline[`b${i}`] = { startDate: "2026-11-09", endDate: "2026-11-13" };
        startedOn[`b${i}`] = "2026-11-09";
        doneOn[`b${i}`] = i < 2 ? "2026-11-16" : "2026-11-13";
    }
    items.push({ id: "w1", parentId: "ph-b", type: "task", title: "Payments", status: "in_progress" });
    return {
        today: "2026-12-14",
        baselineAt: "2026-11-01T10:00:00Z",
        baseline,
        items,
        startedOn,
        doneOn,
        changes: [{ id: "cr1", number: 2, title: "Add Apple Pay", appliedAt: "2026-11-20T00:00:00Z", endDays: 5, added: 3 }],
        clientAnswers: [
            { title: "Send brand assets", askedOn: "2026-11-02", doneOn: "2026-11-09" },
            { title: "Approve design", askedOn: "2026-11-10", doneOn: "2026-11-11" },
        ],
        staleItems: 1,
        checkIns: { total: 40, missed: 3 },
    };
}
