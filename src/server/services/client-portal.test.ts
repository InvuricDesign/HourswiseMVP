/**
 * Spec D Part 1: the client portal (M14) and client actions on the team's side. The database side (who may see,
 * answer, upload, reassign, and the first answer closing the others) is checked in
 * supabase/checks/20261218090000_client_portal.sql.
 */
import {
    type PortalPlanItem,
    clientLevel,
    clientReasons,
    currentPhase,
    nextMilestones,
    portalChangeStatus,
    questionsFromGaps,
    withBackups,
    workingDaysOverdue,
} from "../domain/client-action";
import type { ActionItem } from "../domain/coordination";
import type { HealthView } from "../domain/health";
import type { PortalAction, PortalProject } from "../ports";
import { ok } from "../result";
import { CoordinationService } from "./coordination-service";
import { HealthService } from "./health-service";
import { PortalService } from "./portal-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const TODAY = "2026-12-08";
const item = (p: Partial<PortalPlanItem> & Pick<PortalPlanItem, "id" | "type" | "title">): PortalPlanItem => ({
    parentId: null,
    startDate: null,
    endDate: null,
    status: "not_started",
    sortOrder: 0,
    firstStart: null,
    firstEnd: null,
    ...p,
});

/* ------------------------------ Domain ------------------------------ */

assert(clientLevel("on_track", true) === "on_track" && clientLevel("off_track", true) === "off_track", "M14.02: health maps to the client's status");
assert(clientLevel("on_track", false) === "planning" && clientLevel("no_data", true) === "planning", "M14.02: no baseline or no data shows Planning");

const plan = [
    item({ id: "ph1", type: "phase", title: "Discovery", sortOrder: 1, status: "done" }),
    item({ id: "t1", type: "task", title: "Interviews", parentId: "ph1", startDate: "2026-11-02", endDate: "2026-11-10", status: "done" }),
    item({ id: "ph2", type: "phase", title: "Design", sortOrder: 2 }),
    item({ id: "t2", type: "task", title: "Screens", parentId: "ph2", startDate: "2026-12-01", endDate: "2026-12-12", status: "in_progress" }),
    item({ id: "m1", type: "milestone", title: "Designs signed off", parentId: "ph2", startDate: "2026-12-19", firstStart: "2026-12-12" }),
    item({ id: "m2", type: "milestone", title: "Launch", startDate: "2027-01-30", firstStart: "2027-01-30" }),
    item({ id: "m0", type: "milestone", title: "Kickoff", startDate: "2026-11-02", firstStart: "2026-11-02", status: "done" }),
];
const reasons = clientReasons({
    plan,
    blockers: [
        { title: "Brand guidelines needed", waitingOnClient: true },
        { title: "Internal: designer off sick", waitingOnClient: false },
    ],
    overdue: [{ title: "Upload logo files", ownerName: "Charito" }],
});
assert(
    reasons.some((r) => r.startsWith("Designs signed off moved from")),
    "M14.02 AC: a moved milestone is a reason",
);
assert(
    reasons.some((r) => r.includes("Upload logo files (Charito)")),
    "M14.02 AC: an overdue client action is a reason",
);
assert(
    reasons.some((r) => r.includes("Brand guidelines needed")),
    "M14.02 AC: a blocker waiting on the client is a reason",
);
assert(!reasons.some((r) => r.includes("Internal")), "M14.02 AC: internal blockers never show to the client");
assert(!reasons.some((r) => r.startsWith("Launch")), "an unmoved milestone is not a reason");
assert(currentPhase(plan, TODAY)?.id === "ph2", "the current phase is the first one with unfinished work");
assert(
    nextMilestones(plan, TODAY)
        .map((m) => m.id)
        .join() === "m1,m2",
    "next milestones are the upcoming ones in date order, done ones left out",
);
assert(
    portalChangeStatus("sent") === "Sent for your approval" &&
        portalChangeStatus("applied") === "Agreed" &&
        portalChangeStatus("client_rejected") === "Declined" &&
        portalChangeStatus("captured") === "Received" &&
        portalChangeStatus("assessed") === "Under review",
    "M14.08: change request status in client words",
);
assert(
    workingDaysOverdue("2026-12-04", TODAY) === 2 && workingDaysOverdue("2026-12-08", TODAY) === 0 && workingDaysOverdue(null, TODAY) === 0,
    "overdue counts working days only",
);
assert(withBackups(["a", "b"], [{ userId: "a", backup: "c" }]).join() === "a,b,c", "M14.05: an away approver's backup also gets the request");
assert(withBackups(["a"], [{ userId: "z", backup: "c" }]).join() === "a", "a backup is added only for someone who was asked");
assert(
    questionsFromGaps([
        { id: "g1", question: "Which providers?", text: "Payment providers unclear" },
        { id: "g2", question: null, text: "Who signs off copy?" },
        { id: "g3", question: "  ", text: "" },
    ]).length === 2,
    "M06.06: one question per gap, the PM's wording first, empty ones dropped",
);

/* ------------------------------ The team's side (CoordinationService) ------------------------------ */

const PM = "pm-1";
const MEMBER = "member-1";
const CLIENT = "client-1";
const EXEC = "exec-1";
const BACKUP = "client-2";
const PROJECT = "p1";

const action = (p: Partial<ActionItem>): ActionItem =>
    ({
        id: "x",
        projectId: PROJECT,
        title: "Upload logo files",
        ownerId: CLIENT,
        ownerName: null,
        dueDate: null,
        status: "open",
        source: "manual",
        logEntryId: null,
        planItemId: null,
        riskId: null,
        sourceQuote: null,
        createdBy: PM,
        createdAt: "2026-12-01T09:00:00Z",
        ...p,
    }) as ActionItem;

(async () => {
    const saved: Record<string, unknown>[] = [];
    const notified: { type: string; recipients: string[]; link?: string }[] = [];
    const riskPatches: { id: string; patch: Record<string, unknown> }[] = [];
    const gapPatches: { id: string; patch: Record<string, unknown> }[] = [];
    const confirmed: string[] = [];
    let isPm = true;
    let stored: ActionItem[] = [];
    let n = 0;
    const repo = {
        addActions: async (_c: string, _by: string, items: Record<string, unknown>[]) => (saved.push(...items), ok({ ids: items.map(() => `a-${++n}`) })),
        action: async (id: string) => stored.find((a) => a.id === id) ?? null,
        actions: async () => stored,
        confirm: async (id: string) => (confirmed.push(id), ok(null)),
        clientActions: async () => stored.filter((a) => a.forClient),
    };
    const member = (userId: string, name: string, role: "pm" | "member" | "client") => ({
        userId,
        name,
        email: `${userId}@x`,
        role,
        clientRole: null,
        approver: false,
        membershipId: null,
        active: true,
        canEditPlan: false,
    });
    const team = {
        team: async () => ({
            canManage: true,
            candidates: [],
            members: [member(PM, "Asha", "pm"), member(MEMBER, "Priya", "member"), member(CLIENT, "Charito", "client"), member(BACKUP, "Paul", "client")],
        }),
    };
    const portal = {
        people: async () => [
            { userId: CLIENT, name: "Charito", role: "project_member" as const, approver: true, awayFrom: null, awayUntil: null, backup: null },
            { userId: BACKUP, name: "Paul", role: "project_member" as const, approver: true, awayFrom: null, awayUntil: null, backup: null },
            { userId: EXEC, name: "Maria", role: "executive" as const, approver: false, awayFrom: null, awayUntil: null, backup: null },
        ],
        backups: async (_p: string, users: string[]) => (users.includes(CLIENT) ? [{ userId: CLIENT, backup: BACKUP }] : []),
    };
    const plans = {
        canApprove: async () => isPm,
        canEdit: async () => isPm,
        load: async () => ({ items: [], dependencies: [] }),
        latestBaseline: async () => ({ version: 2 }),
    };
    const svc = new CoordinationService(
        repo as never,
        plans as never,
        {} as never,
        team as never,
        {} as never,
        {} as never,
        {} as never,
        { notify: async (_s: unknown, e: { type: string; recipients: string[]; link?: string }) => void notified.push(e) },
        { recordPatch: async () => undefined, recordEvent: async () => undefined },
        portal,
        { update: async (id: string, patch: Record<string, unknown>) => (riskPatches.push({ id, patch }), ok(null)) },
        {
            gaps: async () => [
                { id: "g1", text: "Payment providers unclear" },
                { id: "g2", text: "Who signs off copy?" },
            ],
            updateGap: async (id: string, patch: Record<string, unknown>) => (gapPatches.push({ id, patch }), ok(null)),
        } as never,
    );
    const ctx = {
        user: { id: PM, email: "pm@x", fullName: "Asha", emailVerified: true },
        company: { id: "c1", name: "Invuric", settings: {}, timezone: null },
    } as never;

    const people = await svc.clientUsers(PROJECT);
    assert(
        people.some((p) => p.userId === EXEC),
        "M14.01: a Client Executive counts as a client user of the project without being on the team",
    );
    assert(
        people.find((p) => p.userId === CLIENT)?.approver === true && !people.some((p) => p.userId === MEMBER),
        "client users carry Approver; team members are not client users",
    );

    let r = await svc.addClientAction(ctx, PROJECT, { title: "Upload logo files", ownerId: MEMBER, kind: "upload", details: null, dueDate: null });
    assert(!r.ok, "M14.03: a client action goes to a client user only");
    r = await svc.addClientAction(ctx, PROJECT, { title: "Answer", ownerId: CLIENT, kind: "information", details: null, dueDate: null, questions: [] });
    assert(!r.ok, "M14.03: Answer questions needs at least one question");
    r = await svc.addClientAction(ctx, PROJECT, { title: "Upload logo files", ownerId: CLIENT, kind: "upload", details: "SVG please", dueDate: "2026-12-12" });
    assert(
        r.ok && saved.at(-1)?.kind === "upload" && saved.at(-1)?.details === "SVG please",
        "M14.03: the PM gives a client user an upload with details and a due date",
    );
    assert(notified.at(-1)?.recipients[0] === CLIENT && notified.at(-1)?.link === "/portal", "the client is told, with a link to their portal");

    r = await svc.clientActionFromBlocker(ctx, PROJECT, "risk-1", { title: "Send brand book", ownerId: CLIENT, kind: "upload", details: null, dueDate: null });
    assert(r.ok && saved.at(-1)?.riskId === "risk-1" && saved.at(-1)?.source === "risk", "M10.01: Create client action links the action to the blocker");
    assert(
        riskPatches.some((p) => p.id === "risk-1" && p.patch.clientVisible === true && p.patch.waitingOn === "client"),
        "M14.02: the blocker becomes visible to the client",
    );

    r = await svc.sendQuestions(ctx, PROJECT, {
        ownerId: CLIENT,
        dueDate: null,
        questions: [
            { gapId: "g1", question: "Which payment providers at launch?" },
            { gapId: "nope", question: "x" },
        ],
    });
    const q = saved.at(-1) as { kind: string; questions: { gapId: string; text: string }[]; source: string };
    assert(
        r.ok && q.kind === "information" && q.source === "gaps" && q.questions.length === 1 && q.questions[0].text === "Which payment providers at launch?",
        "M06.06: gap questions go to the client as one Answer questions action",
    );
    assert(gapPatches.length === 1 && gapPatches[0].patch.askedHow === "client_action", "M06.06: the gaps are marked asked through a client action");

    const before = saved.length;
    const sent = await svc.requestResponse(ctx, PROJECT, {
        kind: "approve",
        subjectType: "change_request",
        subjectId: "cr-1",
        version: 2,
        title: "CR-01 Apple Pay",
        summary: "Launch moves one week.",
        recipients: [CLIENT],
        dueDate: null,
    });
    const rows = saved.slice(before) as { ownerId: string; subjectVersion: number; kind: string }[];
    assert(
        sent.ok &&
            sent.data.sent === 2 &&
            rows
                .map((x) => x.ownerId)
                .sort()
                .join() === [BACKUP, CLIENT].sort().join(),
        "M14.05 AC: an away approver's backup gets their own request",
    );
    assert(
        rows.every((x) => x.subjectVersion === 2 && x.kind === "approve"),
        "M14.05: each request names the exact version",
    );
    assert(
        !(
            await svc.requestResponse(ctx, PROJECT, {
                kind: "acknowledge",
                subjectType: "baseline",
                subjectId: PROJECT,
                version: 2,
                title: "Plan",
                summary: "s",
                recipients: [MEMBER],
                dueDate: null,
            })
        ).ok,
        "requests go to client users only",
    );

    assert(
        !(await svc.sendBaseline(ctx, PROJECT, { version: 1, kind: "acknowledge", summary: "Plan", recipients: [CLIENT], dueDate: null })).ok,
        "M14.05: an older plan version can't be sent",
    );
    assert(
        !(await svc.sendBaseline(ctx, PROJECT, { version: 2, kind: "approve", summary: "Plan", recipients: [EXEC], dueDate: null })).ok,
        "M14.05: approval goes to Approvers only",
    );
    assert(
        (await svc.sendBaseline(ctx, PROJECT, { version: 2, kind: "approve", summary: "Plan", recipients: [CLIENT], dueDate: null })).ok,
        "M14.05: the PM sends the newest plan for approval",
    );

    stored = [
        action({
            id: "w1",
            status: "waiting",
            forClient: true,
            riskId: "risk-9",
            sharedLink: "https://drive.example.com/x",
            submittedAt: "2026-12-07T10:00:00Z",
        }),
    ];
    isPm = false;
    assert(!(await svc.confirmReceived(ctx, "w1")).ok, "M14.04: only the PM confirms receipt");
    isPm = true;
    const c = await svc.confirmReceived(ctx, "w1");
    assert(c.ok && confirmed.includes("w1"), "M14.04 AC: Confirm received completes the action");
    assert(
        riskPatches.some((p) => p.id === "risk-9" && p.patch.status === "resolved"),
        "M14.04 AC: confirming resolves the blocker it was holding up",
    );
    assert(notified.at(-1)?.type === "client_action_confirmed" && notified.at(-1)?.recipients[0] === CLIENT, "M14.04: the client is told it was received");

    // Needs your attention and Requests I'm chasing (M04.03, M04.04).
    stored = [
        action({ id: "w1", status: "waiting", forClient: true, submittedAt: "2026-12-07T10:00:00Z" }),
        action({ id: "o1", status: "open", forClient: true, dueDate: "2026-12-02", riskId: "risk-1" }),
        action({ id: "o2", status: "open", forClient: true, dueDate: "2026-12-02" }),
        action({
            id: "r1",
            status: "done",
            forClient: true,
            kind: "approve",
            response: "rejected",
            responseReason: "Too late",
            respondedAt: "2026-12-07T09:00:00Z",
            subjectType: "change_request",
            subjectId: "cr-1",
        }),
        action({ id: "t1", status: "open", ownerId: MEMBER, dueDate: "2026-12-02" }),
    ];
    (svc as unknown as { gaps: () => Promise<{ gaps: [] }> }).gaps = async () => ({ gaps: [] });
    const company = { id: "c1", name: "Invuric", settings: {}, timezone: null } as never;
    const att = await svc.attentionFor(company, [{ id: PROJECT, name: "Flick Connect" }]);
    assert(
        att.some((a) => a.type === "client_waiting" && a.key === "client_waiting:w1"),
        "M14.04 AC: what the client shared shows in the PM's Needs your attention",
    );
    assert(
        att.some((a) => a.type === "escalation" && a.key.startsWith("escalation:o1:r1") && a.action.href.endsWith("escalate=1")),
        "M13.03: a client action overdue past the threshold (3 working days by default) and holding up work prompts the PM to escalate",
    );
    assert(
        att.some((a) => a.type === "client_action_overdue" && a.key === "client_overdue:o2") && !att.some((a) => a.key.startsWith("escalation:o2")),
        "Ankit 8 Dec: one that isn't holding up work shows as overdue, without the escalation prompt",
    );
    assert(
        att.some((a) => a.type === "request_rejected" && a.action.href.endsWith("/changes/cr-1")),
        "M04.03: a rejected request shows and opens the change request",
    );
    const chasing = await svc.chasing(company, [{ id: PROJECT, name: "Flick Connect" }]);
    assert(
        chasing[0]?.id === "w1" && chasing.some((x) => x.id === "o1" && x.daysOverdue > 0),
        "M04.04: Requests I'm chasing puts what waits on me first, then overdue ones",
    );
    const pending = await svc.pendingClientActions([PROJECT]);
    assert(pending.get(PROJECT) === 3, "Clients list: open and waiting client actions count as pending");

    /* ------------------------------ The client's side (PortalService) ------------------------------ */

    const pa = (p: Partial<PortalAction> & Pick<PortalAction, "id">): PortalAction =>
        ({
            projectId: PROJECT,
            projectName: "Flick",
            kind: "task",
            title: p.id,
            details: null,
            ownerId: CLIENT,
            ownerName: "Charito",
            mine: true,
            dueDate: null,
            status: "open",
            questions: [],
            answers: null,
            summary: null,
            subjectType: null,
            subjectId: null,
            subjectVersion: null,
            response: null,
            responseReason: null,
            respondedAt: null,
            sharedLink: null,
            clientNote: null,
            submittedAt: null,
            askedBy: null,
            createdAt: "",
            blocks: null,
            documents: [],
            ...p,
        }) as PortalAction;
    const project: PortalProject = {
        id: PROJECT,
        name: "Flick",
        status: "active",
        startDate: null,
        endDate: null,
        statusHidden: false,
        executive: false,
        approver: true,
        viewer: CLIENT,
        clientStatus: { level: "at_risk", planned: 50, actual: 40, at: "2026-12-08T08:00:00Z" },
        hasBaseline: true,
        plan,
        blockers: [{ id: "b", title: "Brand guidelines needed", openedAt: TODAY, waitingOnClient: true }],
        documents: [],
        changes: [],
    };
    const saves: unknown[][] = [];
    const uploads: string[] = [];
    let submitted: unknown[] | null = null;
    const portalRepo = {
        projects: async () => [],
        actions: async () => [
            pa({ id: "later", dueDate: "2026-12-20" }),
            pa({ id: "late", dueDate: "2026-12-01" }),
            pa({ id: "done", status: "done" }),
            pa({ id: "theirs", mine: false, dueDate: "2026-12-10" }),
        ],
        project: async () => project,
        updates: async () => [],
        people: async () => [],
        saveClientStatus: async (...a: unknown[]) => void saves.push(a),
        addUpload: async (_id: string, f: { fileName: string }) => (uploads.push(f.fileName), ok({ documentId: "d" })),
        submit: async (...a: unknown[]) => ((submitted = a), ok({ waiting: true })),
    };
    const storage = {
        upload: async (_c: string, _p: string, f: File) =>
            ok({ path: `c1/client/${PROJECT}/${f.name}`, fileName: f.name, mimeType: f.type, sizeBytes: f.size }),
        signedUrl: async () => ok("u"),
    };
    const portalSvc = new PortalService(portalRepo as never, storage as never);
    const home = await portalSvc.home("c1", TODAY);
    assert(
        home.actions.map((a) => a.id).join() === "late,later,theirs" && home.overdue === 1,
        "M14.01 AC: open requests only, overdue first, mine before my team's",
    );
    const view = await portalSvc.project("c1", PROJECT, TODAY);
    assert(view?.label === "Needs attention" && view.reasons.length >= 2, "M14.02: the client sees Needs attention with client visible reasons");
    project.statusHidden = true;
    const hidden = await portalSvc.project("c1", PROJECT, TODAY);
    assert(
        hidden?.label === null && hidden.reasons.length === 0 && hidden.progress === null,
        "M14.02: when the PM hides the status, no label, reasons or progress show",
    );
    project.statusHidden = false;
    project.hasBaseline = false;
    assert((await portalSvc.project("c1", PROJECT, TODAY))?.label === "Planning", "M14.02: before the plan is agreed the client sees Planning");

    const r1 = await portalSvc.submit("c1", { id: "u1", projectId: PROJECT, kind: "upload" }, { link: null, note: null, answers: null, files: [] });
    assert(!r1.ok, "M14.04: an upload needs a file or a link");
    const r2 = await portalSvc.submit(
        "c1",
        { id: "u1", projectId: PROJECT, kind: "upload" },
        { link: null, note: "Here", answers: null, files: [new File(["x"], "logo.svg", { type: "image/svg+xml" })] },
    );
    assert(
        r2.ok && uploads.includes("logo.svg") && submitted !== null,
        "M14.04 AC: a client upload is stored with the project and the action waits for the PM",
    );
    const r3 = await portalSvc.submit(
        "c1",
        { id: "u1", projectId: PROJECT, kind: "upload" },
        { link: null, note: null, answers: null, files: Array.from({ length: 11 }, (_, i) => new File(["x"], `${i}.pdf`)) },
    );
    assert(!r3.ok, "at most 10 files at a time");

    const health = (level: HealthView["level"], planned: number | null) => ({ level, progress: { planned, actual: 10 } }) as HealthView;
    await portalSvc.recordStatus(PROJECT, health("off_track", 30), true);
    assert(saves.length === 0, "M14.02: a hidden status is never saved for clients");
    await portalSvc.recordStatus(PROJECT, health("off_track", 30), false);
    await portalSvc.recordStatus(PROJECT, health("on_track", null), false);
    assert(saves[0]?.[1] === "off_track" && saves[1]?.[1] === "planning", "the status snapshot is saved, Planning without a baseline");

    // M05.05: a client action overdue past the escalation threshold (3 working days by default) makes the project At risk.
    const healthSvc = new HealthService(
        { loadMany: async () => new Map(), latestBaselines: async () => new Map([[PROJECT, { items: [], dependencies: [] }]]) } as never,
        null,
        null,
        { clientActions: async () => [{ projectId: PROJECT, title: "Upload logo files", status: "open", dueDate: "2026-01-01" }] },
    );
    const h = await healthSvc.forProject({ id: PROJECT, startDate: "2025-12-01", endDate: "2027-12-01" }, { settings: {}, timezone: null });
    assert(
        h.level === "at_risk" && h.reasons.some((x) => x.text.includes("Upload logo files")),
        "M05.05: an overdue client action past the threshold makes the project At risk",
    );

    console.log(failed ? `${failed} client portal check(s) failed` : "all client portal checks passed");
})();
