/**
 * Spec A, M04 Home: ordering, snoozing, the checklist, portfolio order and the start box, checked
 * without a network. The database reads are checked in supabase/checks/20261208170000_home.sql.
 */
import type { CompanyRecord } from "../domain/company";
import {
    ATTENTION_SHOWN,
    type AttentionItem,
    type HomeProject,
    arrangeAttention,
    checklistFor,
    greetingLine,
    healthOf,
    sortWorstFirst,
    startChips,
    startOfNextDay,
    understandStart,
} from "../domain/home";
import { aiStartSchema, fromAiStart, needsAi } from "../domain/home";
import { ok } from "../result";
import { HomeService } from "./home-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const item = (key: string, type: AttentionItem["type"], since: string, level = 1): AttentionItem => ({
    key,
    type,
    title: key,
    detail: null,
    projectId: key.includes("p2") ? "p2" : "p1",
    projectName: null,
    since,
    action: { label: "Open", href: "/" },
    level,
});

/* ------------------------------- Needs your attention ------------------------------- */

const now = new Date("2026-12-08T10:00:00Z");
const listed = arrangeAttention(
    [item("stale:p1", "stale_tasks", "2026-12-01"), item("esc:p1", "escalation", "2026-12-07"), item("setup:p2", "setup", "2026-11-01")],
    [],
    now,
);
assert(listed[0].type === "escalation" && listed[1].type === "stale_tasks", "an escalation is listed before a stale task (M04.03 acceptance)");
const sameType = arrangeAttention([item("setup:p1", "setup", "2026-12-05"), item("setup:p2", "setup", "2026-11-20")], [], now);
assert(sameType[0].key === "setup:p2", "within a type, the longest waiting comes first");

const snoozed = arrangeAttention(
    [item("setup:p1", "setup", "2026-12-01")],
    [{ key: "setup:p1", snoozedUntil: "2026-12-09T00:00:00Z", dismissedAt: null, level: 1 }],
    now,
);
assert(snoozed.length === 0, "a snoozed item is gone today");
const back = arrangeAttention(
    [item("setup:p1", "setup", "2026-12-01")],
    [{ key: "setup:p1", snoozedUntil: "2026-12-09T00:00:00Z", dismissedAt: null, level: 1 }],
    new Date("2026-12-09T00:00:01Z"),
);
assert(back.length === 1, "it returns tomorrow if still unresolved (M04.03 test 2)");
const worse = arrangeAttention(
    [item("limit:x", "plan_limit", "2026-12-01", 2)],
    [{ key: "limit:x", snoozedUntil: null, dismissedAt: "2026-12-07T00:00:00Z", level: 1 }],
    now,
);
assert(worse.length === 1, "an item comes back when it gets worse");
const dismissed = arrangeAttention(
    [item("stale:p1", "stale_tasks", "2026-12-01")],
    [{ key: "stale:p1", snoozedUntil: null, dismissedAt: "2026-12-07T00:00:00Z", level: 1 }],
    now,
);
assert(dismissed.length === 0, "a dismissed suggestion stays gone");
const resolved = arrangeAttention([], [{ key: "setup:p1", snoozedUntil: null, dismissedAt: null, level: 1 }], now);
assert(resolved.length === 0, "an item resolved elsewhere is simply not listed");
assert(ATTENTION_SHOWN === 7, "at most 7 show on Home");

assert(
    startOfNextDay("Asia/Kolkata", new Date("2026-12-08T20:30:00Z")).toISOString() === "2026-12-09T18:30:00.000Z",
    "tomorrow starts at local midnight in the PM's time zone",
);
assert(
    startOfNextDay("America/New_York", new Date("2027-03-13T15:00:00Z")).toISOString() === "2027-03-14T05:00:00.000Z",
    "a clock change overnight is handled",
);

assert(greetingLine([]) === "Nothing needs you right now.", "greeting with nothing to do");
assert(
    greetingLine([{ projectId: "a" }, { projectId: "a" }, { projectId: "b" }]) === "3 things need you today across 2 projects.",
    "greeting counts things and projects (M04.01)",
);

/* --------------------------------- Getting started --------------------------------- */

const facts = { hasProject: true, planApproved: false, teamInvited: false, clientInvited: false, checkInsOn: false, settingsReviewed: false };
assert(
    checklistFor("member", facts, null) === null && checklistFor("leadership", facts, null) === null,
    "Team Members and Internal Leadership never see the checklist",
);
const pmList = checklistFor("pm", facts, "p1")!;
assert(
    pmList.length === 5 && pmList[0].title === "Create your first project" && pmList[0].done,
    "five items in order; Create your first project ticked once a project exists",
);
assert(
    checklistFor("admin", facts, "p1")!.length === 6 && checklistFor("admin", facts, "p1")![5].title === "Review workspace settings",
    "Admins get a sixth item",
);
assert(checklistFor("pm", { ...facts, hasProject: false }, null)![1].href === "/projects/new", "without a project, the plan item leads to creating one");

/* ------------------------------------ Portfolio ------------------------------------ */

const project = (over: Partial<HomeProject>): HomeProject => ({
    id: "p",
    name: "P",
    kind: "client",
    status: "active",
    clientName: null,
    clientOrgId: null,
    startDate: null,
    endDate: null,
    updatedAt: "2026-12-01T00:00:00Z",
    myRole: "pm",
    pmNames: [],
    memberCount: 1,
    contactCount: 0,
    documentCount: 0,
    hasScope: false,
    hasBaseline: false,
    nextMilestone: null,
    clientPeople: 0,
    setupMarks: {},
    ...over,
});
assert(healthOf(project({ hasBaseline: false }), "on_track") === "no_data", "no baseline: Not enough data, never On track (M04.05)");
assert(healthOf(project({ hasBaseline: true }), "off_track") === "off_track", "with a baseline, the computed health shows");
const order = sortWorstFirst([
    { id: "a", health: "on_track" as const, updatedAt: "2026-12-05" },
    { id: "b", health: "off_track" as const, updatedAt: "2026-12-01" },
    { id: "c", health: "on_track" as const, updatedAt: "2026-12-06" },
    { id: "d", health: "on_track" as const, updatedAt: "2026-12-04" },
]);
assert(order[0].id === "b", "one Off track and three On track: Off track first (M04.05 acceptance)");

/* ----------------------------------- Start box ----------------------------------- */

const ctx = {
    projects: [
        { id: "1", name: "Flick Connect" },
        { id: "2", name: "Flick Sales CRM" },
        { id: "3", name: "Lew website" },
    ],
    clients: [{ id: "c", name: "Flick" }],
    canCreate: true,
};
const create = understandStart("create a project for Flick website redesign", ctx);
assert(
    create.kind === "create" && create.name === "Flick website redesign" && create.clientName === "Flick",
    "create a project for Flick website redesign: opens creation with name and client (M04.01 acceptance)",
);
const moon = understandStart("new project for Moonglow catalogue", ctx);
assert(
    moon.kind === "create" && moon.name === "Moonglow catalogue" && moon.clientName === null,
    "new project for Moonglow catalogue: creation prefilled (M04.01 test 1)",
);
assert(
    understandStart("create a project for Flick", { ...ctx, canCreate: false }).kind === "no_create",
    "Internal Leadership has no create actions; the box says so",
);
const blocked = understandStart("what's blocked on Flick Connect", ctx);
assert(
    blocked.kind === "question" && blocked.topic === "blocked" && blocked.project.id === "1",
    "what's blocked on Flick Connect: a question about that project",
);
assert(
    understandStart("what's blocked on Zeta Rollout", ctx).kind === "unknown_project",
    "a project the person can't see: I can't see a project called that (M04.01 test 2)",
);
const unsure = understandStart("summarise flick", ctx);
assert(unsure.kind === "choose" && unsure.projects.length === 2, "unsure: offers Flick Connect or Flick Sales CRM");
assert(understandStart("book me a flight to Goa", ctx).kind === "beyond", "a request beyond Hourswise gets the plain redirect");
assert(understandStart("Lew website", ctx).kind === "open", "a project name opens the project");
assert(understandStart("lew", ctx).kind === "search", "a short word searches");
assert(understandStart("Draft a plan for Lew website", ctx).kind === "question", "draft a plan for a project opens its plan");

assert(
    startChips({ canCreate: true, canInvite: true, projects: [] })
        .map((c) => c.label)
        .join() === "Create a project,Invite your team",
    "empty workspace: only Create a project and Invite your team",
);
const chips = startChips({ canCreate: true, canInvite: true, projects: [{ id: "1", name: "Flick Connect", isPm: true, hasBaseline: false }] }).map(
    (c) => c.label,
);
assert(
    chips.includes("Draft a plan for Flick Connect") && chips.includes("What's blocked on Flick Connect?") && chips.includes("Summarise Flick Connect"),
    "chips from the person's state",
);
assert(
    !startChips({ canCreate: false, canInvite: false, projects: [{ id: "1", name: "Flick Connect" }] }).some(
        (c) => c.label.startsWith("Create") || c.label.startsWith("Draft"),
    ),
    "no create chips without create rights",
);

assert(
    needsAi({ kind: "search", text: "" }, "anything the flick folks need") &&
        !needsAi({ kind: "search", text: "" }, "flick") &&
        needsAi({ kind: "beyond" }, "x y z"),
    "AI is asked only for sentences the rules can't place",
);
assert(
    fromAiStart(aiStartSchema.parse({ kind: "open", projects: ["FLICK CONNECT", "Lew website"] }), ctx, "x").kind === "choose",
    "AI naming two visible projects: the person chooses",
);
assert(!aiStartSchema.safeParse({ kind: "delete_everything" }).success, "AI can only answer the allowed kinds");

/* -------------------------------------- Service -------------------------------------- */

const admin: CompanyRecord = {
    id: "c1",
    name: "Invuric",
    logoUrl: null,
    country: "IN",
    website: null,
    industry: null,
    sizeBand: null,
    timezone: "Asia/Kolkata",
    settings: {},
    aiEnabled: true,
    role: "admin",
};
const calls: { state: unknown[]; snoozes: unknown[] } = { state: [], snoozes: [] };
let checklistState = { hidden: false, doneSeen: false };
let allDone = false;
const homeRepo = {
    projects: async () => [
        project({ id: "p1", name: "Flick Connect", myRole: "pm", updatedAt: "2026-12-01T00:00:00Z" }),
        project({
            id: "p2",
            name: "Done one",
            myRole: "pm",
            startDate: "2026-12-01",
            endDate: "2027-01-01",
            hasScope: true,
            memberCount: 3,
            contactCount: 2,
            documentCount: 1,
            clientPeople: 2,
            hasBaseline: true,
            setupMarks: { no_checkins: true },
            status: "active",
        }),
        project({ id: "p3", name: "Not mine", myRole: null }),
    ],
    snoozes: async () => [],
    checklist: async () => ({
        hasProject: true,
        planApproved: allDone,
        teamInvited: allDone,
        clientInvited: allDone,
        settingsReviewed: allDone,
        ...checklistState,
    }),
    setState: async (_c: string, patch: unknown) => (calls.state.push(patch), ok(null)),
    snooze: async (...a: unknown[]) => (calls.snoozes.push(a), ok(null)),
    myTimezone: async () => null,
};
const peopleRepo = {
    directory: async () => ({
        members: [],
        invites: [],
        requests: [
            {
                id: "r1",
                userId: "u9",
                name: "Kiran",
                email: "k@x.test",
                status: "pending",
                createdAt: "2026-12-07T00:00:00Z",
                decidedAt: null,
                decidedBy: null,
            },
        ],
    }),
};
const clientRepo = {
    list: async () => [
        { id: "c", name: "Flick", archivedAt: null },
        { id: "old", name: "Old", archivedAt: "2026-01-01" },
    ],
};
const limits = {
    summary: async () => ({
        planName: "Free",
        aiEnabled: true,
        items: [
            { key: "active_projects", limit: 2, used: 2 },
            { key: "internal_members", limit: null, used: 3 },
            { key: "ai_credits_per_month", limit: 100, used: 10 },
        ],
    }),
};
let aiCalls: { prompt: string; timeoutMs?: number; feature: string }[] = [];
let aiAnswer: unknown = { ok: false, reason: "disabled", message: "AI is off" };
const ai = {
    askJSON: async (c: { feature: string }, r: { prompt: string; timeoutMs?: number }) => (
        aiCalls.push({ prompt: r.prompt, timeoutMs: r.timeoutMs, feature: c.feature }),
        aiAnswer
    ),
};
const svc = new HomeService(homeRepo as never, peopleRepo as never, clientRepo as never, limits as never, ai as never);

(async () => {
    const v = await svc.view(admin, { isPm: false, canCreate: true, now });
    assert(v.role === "admin", "Admins get the Admin layout");
    assert(
        v.attention.some((i) => i.key === "setup:p1") && !v.attention.some((i) => i.key === "setup:p2"),
        "setup items listed only for projects with something left",
    );
    assert(!v.attention.some((i) => i.key === "setup:p3"), "projects the person doesn't lead add no setup item");
    assert(
        v.attention.some((i) => i.type === "join_request") && v.attention.some((i) => i.key === "limit:active_projects" && i.level === 2),
        "Admins see join requests and a reached plan limit",
    );
    assert(!v.attention.some((i) => i.key === "limit:ai_credits_per_month"), "a limit far from reached adds nothing");
    assert(
        v.attention.findIndex((i) => i.type === "setup") < v.attention.findIndex((i) => i.type === "join_request"),
        "setup (type 8) before join requests (type 9) before plan limit (type 10)",
    );
    assert(v.checklist?.items.length === 6 && !v.checklist.justCompleted, "Admin sees six checklist items");
    assert(v.clients.length === 1, "archived clients aren't offered in the start box");
    assert(
        v.portfolio.every((c) => c.health === "no_data"),
        "every project shows Not enough data until health arrives with Spec B",
    );

    const pmView = await svc.view({ ...admin, role: "member" }, { isPm: true, canCreate: true, now });
    assert(pmView.role === "pm" && !pmView.attention.some((i) => i.type === "join_request" || i.type === "plan_limit"), "a PM sees no Admin only items");
    const member = await svc.view({ ...admin, role: "member" }, { isPm: false, canCreate: true, now });
    assert(member.role === "member" && member.checklist === null, "a Team Member has no checklist");

    checklistState = { hidden: true, doneSeen: false };
    assert((await svc.view(admin, { isPm: false, canCreate: true, now })).checklist === null, "Hide checklist hides it");
    const shownAgain = await svc.view(admin, { isPm: false, canCreate: true, now, showChecklist: true });
    assert(
        shownAgain.checklist !== null && calls.state.some((s) => (s as { checklistHidden?: boolean }).checklistHidden === false),
        "the Help menu brings it back",
    );

    allDone = true;
    checklistState = { hidden: false, doneSeen: false };
    homeRepo.checklist = async () => ({
        hasProject: true,
        planApproved: true,
        teamInvited: true,
        clientInvited: true,
        settingsReviewed: true,
        ...checklistState,
    });
    // Check-ins are on by default (Spec C), so with everything else done the list is complete (close out C1).
    const done = await new HomeService({ ...homeRepo } as never, peopleRepo as never, clientRepo as never, limits as never, ai as never).view(admin, {
        isPm: false,
        canCreate: true,
        now,
    });
    assert(done.checklist !== null && done.checklist.justCompleted, "M04.02: with check-ins on and everything done, You're all set shows once");

    const snooze = await svc.snooze(admin, "setup:p1", 3, false, new Date("2026-12-08T20:30:00Z"));
    assert(snooze.ok && snooze.data.until === "2026-12-09T18:30:00.000Z", "snooze until tomorrow in the workspace's time zone when the person has none");
    const noDismiss = await svc.snooze(admin, "setup:p1", 1, true);
    assert(!noDismiss.ok, "only suggestions can be dismissed");
    const badKey = await svc.snooze(admin, "drop table", 1, false);
    assert(!badKey.ok, "item keys are checked");

    // AI on top of the rules (decision of 8 Dec 2026)
    aiCalls = [];
    const clear = await svc.understand({ id: "u1" }, admin, "summarise Flick Connect", true);
    assert(clear.intent.kind === "question" && !clear.byAi && aiCalls.length === 0, "a request the rules understand never calls AI");
    const short = await svc.understand({ id: "u1" }, admin, "flick", true);
    assert(short.intent.kind !== "beyond" && aiCalls.length === 0, "a short search word never calls AI");
    aiAnswer = { ok: true, data: { kind: "question", topic: "due", projects: ["flick connect"] } };
    const odd = await svc.understand({ id: "u1" }, admin, "anything the flick folks need from us before friday", true);
    assert(
        odd.byAi && odd.intent.kind === "question" && odd.intent.project.id === "p1" && odd.intent.topic === "due",
        "a sentence the rules can't place is understood by AI",
    );
    assert(aiCalls[0].feature === "home_start_box" && aiCalls[0].timeoutMs === 5000, "AI runs as its own feature, within 5 seconds");
    assert(
        aiCalls[0].prompt.includes("Flick Connect") && !aiCalls[0].prompt.includes("Kiran"),
        "AI gets only the names of projects and clients the person can see",
    );
    aiAnswer = { ok: true, data: { kind: "question", topic: "blocked", projects: ["Secret Merger"] } };
    const hidden = await svc.understand({ id: "u1" }, admin, "is anything stuck over at the secret merger thing", true);
    assert(hidden.intent.kind === "unknown_project", "a project the AI names that the person can't see: I can't see a project called that");
    aiAnswer = { ok: true, data: { kind: "create", name: "Spring catalogue shoot", client: "Flick" } };
    const made = await svc.understand({ id: "u1" }, admin, "we should get the spring catalogue shoot going for flick", true);
    assert(
        made.intent.kind === "create" && made.intent.name === "Spring catalogue shoot" && made.intent.clientName === "Flick",
        "AI fills project creation in; nothing is created until the PM confirms",
    );
    const leader = await svc.understand({ id: "u1" }, { ...admin, role: "leadership" }, "we should get the spring catalogue shoot going for flick", false);
    assert(leader.intent.kind === "no_create", "AI can't give Internal Leadership a create action");
    aiAnswer = { ok: false, reason: "disabled", message: "AI is off" };
    const off = await svc.understand({ id: "u1" }, admin, "anything the flick folks need from us before friday", true);
    assert(!off.byAi && off.intent.kind === "search", "AI off: the box falls back to search (M04.01 test 3)");
    aiAnswer = { ok: false, reason: "timeout", message: "slow" };
    assert(
        (await svc.understand({ id: "u1" }, admin, "anything the flick folks need from us before friday", true)).intent.kind === "search",
        "AI too slow: search, nothing lost",
    );

    /* ---------------- Close out (8 Dec 2026): C2, C3, C4, C5, C6 ---------------- */
    const flickHealth = {
        level: "off_track",
        reasons: [{ text: "A red blocker on the critical path: Waiting for assets", itemId: "t1", level: "off_track" }],
        basedOnOutdated: false,
        startsIn: null,
        progress: { planned: 50, actual: 40, forecastEnd: null, baselineEnd: null, daysAhead: -2 },
        nextMilestones: [{ id: "m1", title: "Content freeze", date: "2026-12-04", ownerId: null, state: "late", baselineDate: "2026-12-02" }],
        redItems: 1,
        computedAt: "",
    };
    const lead: CompanyRecord = { ...admin, role: "leadership" };
    const execRepo = {
        risks: {
            mine: async () => [
                {
                    id: "b1",
                    projectId: "p2",
                    type: "blocker",
                    title: "Waiting for assets",
                    status: "open",
                    waitingOn: "client",
                    openedAt: "2026-12-07T00:00:00Z",
                    createdBy: "u7",
                    ownerId: null,
                    linkedItemIds: [],
                    targetDate: null,
                },
            ],
        },
        availability: { leave: async () => [] },
        plans: { loadMany: async () => new Map() },
        escalations: async () => [
            {
                id: "e1",
                projectId: "p2",
                kind: "client",
                actionItemId: "a1",
                riskId: null,
                recipients: ["x"],
                message: "Assets overdue\nsecond line",
                round: 2,
                daysOverdue: 4,
                sentBy: "u1",
                sentAt: "2026-12-07T10:00:00Z",
            },
            {
                id: "e2",
                projectId: "p2",
                kind: "internal",
                actionItemId: "a1",
                riskId: null,
                recipients: ["x"],
                message: "Internal",
                round: 1,
                daysOverdue: 4,
                sentBy: "u1",
                sentAt: "2026-12-07T10:00:00Z",
            },
        ],
    };
    const leadSvc = new HomeService(
        homeRepo as never,
        peopleRepo as never,
        clientRepo as never,
        limits as never,
        ai as never,
        {
            forProjects: async () => new Map([["p2", flickHealth]]),
        } as never,
        execRepo as never,
    );
    const lv = await leadSvc.view(lead, { isPm: false, canCreate: false, now, userId: "u1" });
    assert(
        lv.attention.some((a) => a.key === "project_health:p2" && a.level === 2),
        "C5 M04.03: Leadership sees projects off track or at risk",
    );
    assert(
        lv.attention.some((a) => a.key === "milestone_missed:m1"),
        "C5 M04.03: Leadership sees missed milestones",
    );
    assert(lv.escalations?.length === 1 && lv.escalations[0].projectName === "Done one", "C5 M13.03: Leadership sees escalations sent to clients this week");
    const card = lv.portfolio.find((c) => c.id === "p2")!;
    assert(
        card.redItems === 1 && card.progress?.actual === 40 && card.progress.planned === 50,
        "C3 M04.05: cards count red items and show progress against the baseline",
    );
    assert(lv.summaries.p2.blockers?.[0]?.title === "Waiting for assets", "C4 M04.01: the start box knows the open blockers");
    const adminView = await leadSvc.view(admin, { isPm: false, canCreate: true, now, userId: "u1" });
    assert(!adminView.attention.some((a) => a.type === "project_health") && adminView.escalations === null, "leadership items stay on Leadership's Home");
    const memberCo: CompanyRecord = { ...admin, role: "member" };
    const mv = await leadSvc.view(memberCo, { isPm: false, canCreate: false, now, userId: "u7", checkInDue: { dayLabel: "Tuesday", missed: false } });
    assert(
        mv.attention.some((a) => a.type === "checkin_due"),
        "C6 M04.03: a Team Member sees today's check-in in Needs your attention",
    );
    const setup = (await import("../domain/project")).setupItems("p", "client", {
        hasStart: true,
        documents: 1,
        team: 2,
        clientPeople: 1,
        hasBaseline: true,
        marks: {},
        checkInsOn: true,
    });
    assert(setup.find((i) => i.key === "checkins")!.done, "C2 M05.03: the Check-ins setup item ticks when check-ins are on");

    console.log(failed ? `\n${failed} home checks failed` : "\nall home checks passed");
})();
