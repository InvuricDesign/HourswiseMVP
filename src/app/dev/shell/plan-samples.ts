import type { PlanScreenData } from "@/components/hourswise/plan/plan-screen";
import { myWorkGroups } from "@/server/domain/coordination";
import { PlanGraph, type PlanItem, WorkCalendar, comparePlans, inPlan, normaliseItem } from "@/server/domain/plan";
import type { AssignedItem } from "@/server/ports";
import { P } from "./project-samples";

/** Sample plans for the design gallery (no data is read or saved). Dates are worked out by the real plan rules. */

const id = (n: number) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
const U = { ankit: "cccccccc-0000-4000-8000-000000000001", priya: "cccccccc-0000-4000-8000-000000000002", rahul: "cccccccc-0000-4000-8000-000000000003" };
const owners = [
    { userId: U.ankit, name: "Ankit Dev Dumra", email: "ankit@invuric.com", role: "pm" as const },
    { userId: U.priya, name: "Priya Shah", email: "priya@invuric.com", role: "member" as const },
    { userId: U.rahul, name: "Rahul Mehta", email: "rahul@invuric.com", role: "member" as const },
];
const requirements = [
    { id: id(901), code: "R01", statement: "Technicians see their jobs for the day" },
    { id: id(902), code: "R02", statement: "Customers get SMS updates" },
    { id: id(903), code: "R03", statement: "Works offline in the field" },
];

const it = (
    n: number,
    type: PlanItem["type"],
    title: string,
    parent: number | null,
    start: string | null,
    end: string | null,
    extra: Partial<PlanItem> = {},
): PlanItem => normaliseItem({ id: id(n), parentId: parent ? id(parent) : null, type, title, startDate: start, endDate: end, sortOrder: n, ...extra });

const baseItems = (): PlanItem[] => [
    it(1, "phase", "Discovery", null, null, null),
    it(2, "task", "Kickoff workshop", 1, "2027-01-04", "2027-01-05", { ownerId: U.ankit, status: "done" }),
    it(3, "task", "Field interviews", 1, "2027-01-06", "2027-01-12", { ownerId: U.priya, status: "in_progress", effortHours: 24 }),
    it(4, "milestone", "Scope signed", 1, "2027-01-14", "2027-01-14", { basis: "document", sourceRequirement: "SOW section 3" }),
    it(10, "phase", "Design", null, null, null),
    it(11, "task", "Wireframes", 10, "2027-01-15", "2027-01-22", {
        ownerId: U.priya,
        requirementIds: [id(901)],
        checklist: [
            { text: "Job list", done: true },
            { text: "Job detail", done: false },
        ],
    }),
    it(12, "deliverable", "Clickable prototype", 10, "2027-01-25", "2027-02-02", { ownerId: U.priya, requirementIds: [id(901), id(902)] }),
    it(13, "milestone", "Designs approved", 10, "2027-02-04", "2027-02-04"),
    it(20, "phase", "Build", null, null, null),
    it(21, "task", "Technician app", 20, "2027-02-05", "2027-03-03", { ownerId: U.rahul, priority: "high", effortHours: 120 }),
    it(22, "task", "SMS notifications", 20, "2027-02-08", "2027-02-19", { ownerRole: "Developer" }),
    it(23, "task", "Offline sync", 20, "2027-02-22", "2027-03-05", { ownerId: U.rahul }),
    it(30, "phase", "Launch", null, null, null),
    it(31, "task", "Pilot with 10 technicians", 30, "2027-03-08", "2027-03-19", { ownerId: U.ankit }),
    it(32, "milestone", "Go live", 30, "2027-03-24", "2027-03-24"),
];
const deps = [
    [2, 3],
    [3, 4],
    [4, 11],
    [11, 12],
    [12, 13],
    [13, 21],
    [13, 22],
    [21, 23],
    [23, 31],
    [31, 32],
].map(([a, b]) => ({ id: `${a}>${b}`, predecessorId: id(a), successorId: id(b), lagDays: 0 }));

function screenData(items: PlanItem[], over: Partial<PlanScreenData> = {}): PlanScreenData {
    const cal = new WorkCalendar([0, 1, 2, 3, 4], ["2027-01-26"]);
    const plan = inPlan({ items, dependencies: deps });
    const graph = new PlanGraph(plan.items, plan.dependencies, cal);
    const a = graph.analyse();
    const phaseSpans: PlanScreenData["phaseSpans"] = {};
    items.filter((i) => i.type === "phase").forEach((p) => (phaseSpans[p.id] = new PlanGraph(items, [], cal).phaseSpan(p.id)));
    const project = { id: P.flick, name: "Flick Connect", startDate: "2027-01-04", endDate: "2027-03-31", status: "active" as const, kind: "client" as const };
    const pending = items.filter((i) => i.review === "pending" && i.type !== "phase").length;
    return {
        project,
        items,
        dependencies: deps.filter((d) => items.some((i) => i.id === d.predecessorId) && items.some((i) => i.id === d.successorId)),
        phaseSpans,
        critical: [...a.critical],
        slack: Object.fromEntries(a.slack),
        flagged: graph.flagged(),
        violations: a.violations.map((v) => ({ predecessorId: v.predecessorId, successorId: v.successorId })),
        span: { start: a.start, end: a.end },
        workingDays: [0, 1, 2, 3, 4],
        holidays: ["2027-01-26"],
        check: graph.approvalCheck(project, requirements, pending),
        baseline: null,
        baselineCount: 0,
        versions: [],
        draft: null,
        changedSinceBaseline: false,
        planChanges: "pm_decides",
        owners,
        requirements,
        sources: [
            { id: id(801), title: "Flick SOW v2.pdf", outcome: "read" },
            { id: id(802), title: "Kickoff notes.docx", outcome: "not_project" },
        ],
        clientPeople: [{ userId: "dddddddd-0000-4000-8000-000000000001", name: "Paul Andersson" }],
        canEdit: true,
        canApprove: true,
        aiAvailable: true,
        aiOffReason: null,
        hasDocuments: true,
        assignees: [
            { userId: U.ankit, name: "Ankit Dev Dumra", roleTitle: "PM", percent: 45, level: "available", onLeave: false },
            { userId: U.priya, name: "Priya Shah", roleTitle: "Developer", percent: 112, level: "busy", onLeave: false },
            { userId: U.rahul, name: "Rahul Mehta", roleTitle: "Developer", percent: 60, level: "available", onLeave: true },
        ],
        ...over,
    };
}

/** Approved plan; Offline sync slipped 3 working days after approval and now pushes the pilot (flagged). */
export function planApproved(): PlanScreenData {
    const original = baseItems();
    const now = original.map((i) => (i.id === id(23) ? { ...i, startDate: "2027-02-25", endDate: "2027-03-10" } : i));
    const bars: Record<string, { startDate: string; endDate: string }> = {};
    original.forEach((i) => i.startDate && i.endDate && (bars[i.id] = { startDate: i.startDate, endDate: i.endDate }));
    return screenData(now, {
        baseline: { version: 1, approvedAt: "2027-01-03T10:00:00Z", approvedByName: "Ankit Dev Dumra", kind: "approval", bars },
        baselineCount: 1,
        versions: [{ version: 1, approvedAt: "2027-01-03T10:00:00Z" }],
    });
}

/** Not approved yet: 1 task has no owner (only an AI role), one requirement is not delivered. */
export function planNew(): PlanScreenData {
    return screenData(baseItems().map((i) => (i.id === id(23) ? { ...i, requirementIds: [] } : i)));
}

/** An AI draft beside the plan, partly reviewed. */
export function planDraft(): PlanScreenData {
    const drafted: PlanItem[] = [
        it(40, "phase", "Training", null, null, null, { review: "pending", basis: "suggested", createdByAi: true }),
        it(41, "task", "Train dispatchers", 40, "2027-03-22", "2027-03-24", {
            review: "pending",
            basis: "suggested",
            createdByAi: true,
            ownerRole: "Trainer",
            assumptionRefs: [0],
        }),
        it(42, "deliverable", "Training videos", 40, "2027-03-15", "2027-03-19", {
            review: "pending",
            basis: "document",
            sourceRequirement: "R02",
            createdByAi: true,
        }),
        it(43, "milestone", "Handover", 40, "2027-03-26", "2027-03-26", { review: "pending", basis: "suggested", createdByAi: true }),
    ];
    return screenData([...baseItems(), ...drafted], {
        draft: {
            assumptions: [
                "Dispatchers can attend a half day session in the week before go live.",
                "Training videos are recorded by the agency, not the client.",
            ],
            createdAt: "2027-01-05T10:00:00Z",
            mode: "add",
            detail: "tasks",
            partial: [],
            warnings: [],
            assumptionStates: { "1": "accepted" },
            decisions: { [id(42)]: "keep", [id(43)]: "remove" },
            pending: 3,
        },
    });
}

export function planEmpty(): PlanScreenData {
    return screenData([], {});
}

export function planMember(): PlanScreenData {
    return { ...planApproved(), canEdit: false, canApprove: false, sources: [] };
}

export function baselinesSample() {
    const v1 = { items: baseItems(), dependencies: deps };
    const v2 = { items: v1.items.map((i) => (i.id === id(32) ? { ...i, startDate: "2027-03-31", endDate: "2027-03-31" } : i)), dependencies: deps };
    return {
        projectId: P.flick,
        projectName: "Flick Connect",
        canEdit: true,
        planChanges: "pm_decides" as const,
        projectOverride: null,
        workspaceDefault: "pm_decides" as const,
        preview: true,
        baselines: [
            {
                version: 2,
                approvedAt: "2027-02-10T09:00:00Z",
                approvedByName: "Ankit Dev Dumra",
                kind: "apply_now" as const,
                record: {
                    reason: "Flick asked to go live after their quarter end.",
                    agreedByName: "Paul Andersson",
                    agreedHow: "email",
                    agreedOn: "2027-02-09",
                    changes: ["Milestone Go live: +5 working days", "Plan end: +5 working days"],
                },
                clientResponse: null,
            },
            {
                version: 1,
                approvedAt: "2027-01-03T10:00:00Z",
                approvedByName: "Ankit Dev Dumra",
                kind: "approval" as const,
                record: { reason: null, agreedByName: null, agreedHow: null, agreedOn: null, changes: [] },
                clientResponse: null,
            },
        ],
        initialCompare: { ...comparePlans(v1, v2), from: 1, to: 2 },
    };
}

export const myWorkSample: AssignedItem[] = [
    {
        id: id(11),
        projectId: P.flick,
        projectName: "Flick Connect",
        type: "task",
        title: "Wireframes",
        startDate: "2027-01-15",
        endDate: "2027-01-22",
        status: "in_progress",
        priority: "normal",
    },
    {
        id: id(12),
        projectId: P.flick,
        projectName: "Flick Connect",
        type: "deliverable",
        title: "Clickable prototype",
        startDate: "2027-01-25",
        endDate: "2027-02-02",
        status: "not_started",
        priority: "high",
    },
    {
        id: id(3),
        projectId: P.lew,
        projectName: "Lew website",
        type: "task",
        title: "Content audit",
        startDate: "2026-12-01",
        endDate: "2026-12-04",
        status: "in_progress",
        priority: "normal",
    },
];

/** 300 items in 10 phases, chained, for the M07.03 performance rule. */
export function planLarge(): PlanScreenData {
    const items: PlanItem[] = [];
    let n = 1000;
    let day = Date.UTC(2027, 0, 4) / 86_400_000;
    const iso = (d: number) => new Date(d * 86_400_000).toISOString().slice(0, 10);
    for (let ph = 0; ph < 10; ph++) {
        const phaseId = n++;
        items.push(it(phaseId, "phase", `Phase ${ph + 1}`, null, null, null));
        for (let k = 0; k < 29; k++) {
            const start = day + (k % 3);
            items.push(
                it(n++, k % 10 === 9 ? "milestone" : "task", `Work item ${ph + 1}.${k + 1}`, phaseId, iso(start), iso(k % 10 === 9 ? start : start + 2), {
                    ownerId: [U.ankit, U.priya, U.rahul][k % 3],
                }),
            );
            if (k % 3 === 2) day += 3;
        }
    }
    const data = screenData(items);
    const chain = items.filter((i) => i.type !== "phase").slice(0, 120);
    return { ...data, dependencies: chain.slice(1).map((s, k) => ({ id: `l${k}`, predecessorId: chain[k].id, successorId: s.id, lagDays: 0 })) };
}

/** My work's groups for the gallery: the tasks above plus one overdue action item, in the PM's order. */
export function myWorkGroupsSample() {
    const work = [
        ...myWorkSample.map((i) => ({ ...i, kind: "task" as const, dueDate: i.endDate })),
        {
            kind: "action" as const,
            id: id(70),
            projectId: P.flick,
            projectName: "Flick Connect",
            title: "Send Charito the revised sitemap",
            dueDate: "2026-12-07",
            status: "open",
        },
    ];
    const order = new Map([
        [`task:${id(11)}`, 0],
        [`action:${id(70)}`, 1],
    ]);
    return myWorkGroups(work, order, "2026-12-08", new WorkCalendar());
}
