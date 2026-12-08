/**
 * Spec C Part 4: Decision and Meeting Log (M09.01), action items (M09.02), Priority Board (M09.04) and coordination
 * gaps (M09.05). The database side is checked in supabase/checks/20261216090000_coordination.sql.
 */
import {
    type ActionItem,
    type LogEntry,
    arrangeBoard,
    boardOrder,
    checkEntry,
    checkExtraction,
    coordinationGaps,
    matchOwner,
    matchesSearch,
    myWorkGroups,
    placementsForDrop,
} from "../domain/coordination";
import { WorkCalendar, normaliseItem } from "../domain/plan";
import { ok } from "../result";
import { CoordinationService } from "./coordination-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const cal = new WorkCalendar();
const PRIYA = "22222222-2222-4222-8222-222222222222";
const ROHAN = "11111111-1111-4111-8111-111111111111";
const CHARITO = "33333333-3333-4333-8333-333333333333";
const members = [
    { userId: PRIYA, name: "Priya Nair" },
    { userId: ROHAN, name: "Rohan Shah" },
    { userId: CHARITO, name: "Charito Reyes" },
];
const entry = (over: Partial<LogEntry>): LogEntry => ({
    id: "e1",
    projectId: "p1",
    kind: "decision",
    meetingId: null,
    title: "Use Stripe for payments",
    occurredOn: "2027-01-04",
    attendees: [],
    notes: null,
    decidedBy: "Paul",
    decidedByUserId: null,
    context: "Agreed in the SOW review because of the fees.",
    sourceDocumentId: "doc-sow",
    sourceLink: null,
    clientVisible: false,
    origin: "manual",
    createdBy: PRIYA,
    createdAt: "2027-01-04T10:00:00Z",
    updatedAt: "2027-01-04T10:00:00Z",
    links: { planItemIds: [], riskIds: [], documentIds: [] },
    ...over,
});
const action = (over: Partial<ActionItem>): ActionItem => ({
    id: "a1",
    projectId: "p1",
    title: "Send wireframes",
    ownerId: PRIYA,
    ownerName: null,
    dueDate: "2027-01-08",
    status: "open",
    source: "manual",
    logEntryId: null,
    planItemId: null,
    riskId: null,
    sourceQuote: null,
    completedAt: null,
    createdBy: ROHAN,
    createdAt: "2027-01-04T10:00:00Z",
    ...over,
});

/* ------------------------------ M09.01 Log ------------------------------ */
{
    const e = entry({});
    assert(matchesSearch(e, "fees") && matchesSearch(e, "stripe payments") && !matchesSearch(e, "paypal"), "M09.01 AC: a decision is found by a word from it");
    assert(e.sourceDocumentId === "doc-sow", "and it keeps its link to the SOW");
    assert(checkEntry({ kind: "decision", title: "", occurredOn: "2027-01-04" }) === "Say what was decided.", "a decision needs what was decided");
    assert(
        checkEntry({ kind: "decision", title: "X", occurredOn: "2027-01-04", sourceLink: "javascript:alert(1)" }) !== null,
        "a source link must be a web address or a path in Hourswise",
    );
}

/* ------------------------------ M09.02 Extraction ------------------------------ */
{
    const notes = "Weekly sync\nPriya to send revised wireframes by Friday.\nWe agreed to launch checkout on 15 Jan.\nAmit will check the hosting quote.";
    const checked = checkExtraction(
        {
            actions: [
                { title: "Send revised wireframes", owner: "Priya", due: "2027-01-08", quote: "Priya to send revised wireframes by Friday" },
                { title: "Check the hosting quote", owner: "Amit", due: null, quote: "Amit will check the hosting quote" },
                { title: "Book the venue", owner: "Rohan", due: "2027-01-09", quote: "Rohan books the venue" },
            ],
            decisions: [{ text: "Launch checkout on 15 January", quote: "We agreed to launch checkout on 15 Jan" }],
        },
        notes,
        members,
    );
    const priya = checked.actions.find((a) => a.title === "Send revised wireframes");
    assert(
        !!priya && priya.ownerId === PRIYA && priya.dueDate === "2027-01-08" && priya.quote.includes("by Friday"),
        "M09.02 AC: Priya's action, due that Friday, with the line quoted",
    );
    assert(
        checked.actions.some((a) => a.ownerId === null && a.ownerName === "Amit"),
        "an unknown name stays as text to fix",
    );
    assert(checked.dropped === 1 && !checked.actions.some((a) => a.title === "Book the venue"), "an item quoting something not in the notes is dropped");
    assert(checked.decisions.length === 1, "decisions are kept with their line");
    assert(
        matchOwner("priya", members) === PRIYA && matchOwner("Priya Nair", members) === PRIYA && matchOwner("Pri", members) === null,
        "owners are matched by full name or a unique first name",
    );
}

/* ------------------------------ M09.04 Priority Board ------------------------------ */
{
    const today = "2027-01-06";
    const items = [
        normaliseItem({ id: "ph", type: "phase", title: "Build" }),
        normaliseItem({
            id: "late",
            type: "task",
            title: "Overdue task",
            parentId: "ph",
            startDate: "2027-01-01",
            endDate: "2027-01-05",
            ownerId: PRIYA,
            status: "in_progress",
        }),
        normaliseItem({ id: "soon", type: "task", title: "Due soon", parentId: "ph", startDate: "2027-01-06", endDate: "2027-01-11", ownerId: PRIYA }),
        normaliseItem({ id: "far", type: "task", title: "Far away", parentId: "ph", startDate: "2027-02-01", endDate: "2027-02-05", ownerId: PRIYA }),
        normaliseItem({
            id: "block",
            type: "task",
            title: "Blocked API",
            parentId: "ph",
            startDate: "2027-01-04",
            endDate: "2027-02-20",
            ownerId: ROHAN,
            status: "blocked",
        }),
        normaliseItem({ id: "after", type: "task", title: "Waits on API", parentId: "ph", startDate: "2027-02-22", endDate: "2027-02-26" }),
    ];
    const deps = [{ predecessorId: "block", successorId: "after" }];
    const names = new Map(members.map((m) => [m.userId, m.name]));
    const board = (placements = [] as Parameters<typeof arrangeBoard>[0]["placements"]) =>
        arrangeBoard({
            tasks: items,
            dependencies: deps,
            critical: new Set(),
            actions: [action({ id: "act", dueDate: "2027-01-07" })],
            placements,
            names,
            projectId: "p1",
            today,
            cal,
        });
    const b = board();
    assert(
        b.now
            .map((c) => c.id)
            .sort()
            .join() === "block,late",
        "Now: overdue work and blocked work others wait on",
    );
    assert(
        b.next
            .map((c) => c.id)
            .sort()
            .join() === "act,soon",
        "Next: due within 5 working days",
    );
    assert(b.later.map((c) => c.id).join() === "far,after", "Later: the rest, by due date");
    // The PM drags "Far away" to the top of Now.
    const placed = placementsForDrop(b.now, { kind: "task", id: "far" }, "now", 0);
    const b2 = board(placed);
    assert(b2.now[0].id === "far" && b2.now[0].placed, "a dragged card stays where the PM put it");
    const order = boardOrder(b2);
    const groups = myWorkGroups(
        [
            { kind: "task" as const, id: "late", projectId: "p1", dueDate: "2027-01-05", status: "in_progress" },
            { kind: "task" as const, id: "far", projectId: "p1", dueDate: "2027-01-06", status: "not_started" },
            { kind: "action" as const, id: "act", projectId: "p1", dueDate: "2027-01-06", status: "open" },
        ],
        order,
        today,
        cal,
    );
    assert(groups.today[0].id === "far", "M09.04 AC: the task the PM put at the top of Now is first in Priya's Today list, ahead of overdue work");
    const later = board([{ itemKind: "task", itemId: "late", column: "later", rank: 1000 }]);
    const moved = later.later.find((c) => c.id === "late")!;
    assert(!!moved && moved.overdue && moved.placed, "a card the PM placed is marked overdue but not moved");
    assert(
        myWorkGroups([{ kind: "task", id: "x", projectId: "p1", dueDate: "2027-01-07", status: "blocked" }], new Map(), today, cal).waiting.length === 1,
        "blocked work sits in Waiting on others",
    );
}

/* ------------------------------ M09.05 Coordination gaps ------------------------------ */
{
    const today = "2027-01-06"; // Wednesday
    const items = [
        normaliseItem({ id: "ph", type: "phase", title: "Design" }),
        normaliseItem({
            id: "design",
            type: "task",
            title: "Design checkout",
            parentId: "ph",
            startDate: "2026-12-28",
            endDate: "2027-01-04",
            ownerId: PRIYA,
            status: "done",
        }),
        normaliseItem({ id: "build", type: "task", title: "Build checkout", parentId: "ph", startDate: "2027-01-05", endDate: "2027-01-15", ownerId: ROHAN }),
        normaliseItem({ id: "orphan", type: "task", title: "Icons", parentId: "ph", startDate: "2027-01-08", endDate: "2027-01-12" }),
        normaliseItem({ id: "gone", type: "task", title: "Copy", parentId: "ph", startDate: "2027-01-07", endDate: "2027-01-12", ownerId: "left-user" }),
    ];
    const gaps = coordinationGaps({
        today,
        cal,
        items,
        dependencies: [{ predecessorId: "design", successorId: "build" }],
        doneAt: new Map([["design", "2027-01-04T17:00:00Z"]]), // Monday
        actions: [action({ id: "na", ownerId: null, ownerName: "Amit" })],
        members: [
            { userId: PRIYA, name: "Priya", role: "member", active: true },
            { userId: ROHAN, name: "Rohan", role: "member", active: true },
            { userId: "left-user", name: "Sam", role: "member", active: false },
        ],
        questions: [
            { checkInId: "c1", userId: PRIYA, askPm: "Can I skip dark mode?", askPmAt: "2027-01-04T05:00:00Z", replied: false },
            { checkInId: "c2", userId: ROHAN, askPm: "Answered already", askPmAt: "2027-01-04T05:00:00Z", replied: true },
        ],
        decisions: [
            entry({ id: "d1", title: "Use Stripe", occurredOn: "2026-12-30", createdAt: "2026-12-30T10:00:00Z" }),
            entry({ id: "d2", title: "Fresh decision", occurredOn: "2027-01-05", createdAt: "2027-01-05T10:00:00Z" }),
        ],
        actionsByEntry: new Map(),
        loadThisWeek: new Map([
            [ROHAN, 125],
            [PRIYA, 90],
        ]),
    });
    const kinds = (k: string) => gaps.filter((g) => g.kind === k);
    const stalled = kinds("stalled_handoff")[0];
    assert(
        !!stalled &&
            stalled.text.includes("Build checkout") &&
            stalled.text.includes("Design checkout") &&
            (stalled.detail ?? "").includes("Priya") &&
            (stalled.detail ?? "").includes("Rohan"),
        "M09.05 AC: done Monday, the next task not started Wednesday: a stalled handoff naming both tasks and owners",
    );
    assert(
        kinds("no_owner").some((g) => g.key === "no_owner:task:orphan") && kinds("no_owner").some((g) => g.key === "no_owner:action:na"),
        "no owner: a task in the next 10 working days, and an action whose owner isn't on the project",
    );
    assert(
        kinds("owner_gone").some((g) => g.key.startsWith("owner_gone:task:gone")),
        "owner gone: deactivated or removed",
    );
    assert(
        kinds("unanswered_question").length === 1 && kinds("unanswered_question")[0].fix.kind === "reply",
        "an unanswered question after 1 working day, with Reply",
    );
    assert(
        kinds("decision_without_action")
            .map((g) => g.key)
            .join() === "decision:d1",
        "a decision 3 working days old with no action; a fresh one isn't flagged",
    );
    assert(kinds("overloaded_owner").length === 1 && kinds("overloaded_owner")[0].text.includes("125%"), "an owner above 120% this week");
    const handled = coordinationGaps({
        today,
        cal,
        items: [],
        dependencies: [],
        doneAt: new Map(),
        actions: [],
        members: [],
        questions: [],
        decisions: [entry({ id: "d1", meetingId: "m1", occurredOn: "2026-12-30", createdAt: "2026-12-30T10:00:00Z" })],
        actionsByEntry: new Map([["m1", 2]]),
        loadThisWeek: new Map(),
    });
    assert(handled.length === 0, "a decision whose meeting has actions isn't flagged");
}

/* ------------------------------ Services ------------------------------ */
(async () => {
    const added: { entries: unknown[]; actions: unknown[] } = { entries: [], actions: [] };
    const notified: { type: string; recipients: string[] }[] = [];
    let n = 0;
    const repo = {
        addEntry: async (_c: string, _by: string, e: unknown) => (added.entries.push(e), ok({ id: `entry-${++n}` })),
        addActions: async (_c: string, _by: string, items: unknown[]) => (added.actions.push(...items), ok({ ids: items.map(() => `a-${++n}`) })),
    };
    const team = {
        team: async () => ({
            canManage: true,
            candidates: [],
            members: [
                {
                    userId: PRIYA,
                    name: "Priya Nair",
                    email: "p@x",
                    role: "member" as const,
                    clientRole: null,
                    approver: false,
                    membershipId: null,
                    active: true,
                    canEditPlan: false,
                },
                {
                    userId: CHARITO,
                    name: "Charito Reyes",
                    email: "c@x",
                    role: "client" as const,
                    clientRole: null,
                    approver: false,
                    membershipId: null,
                    active: true,
                    canEditPlan: false,
                },
            ],
        }),
    };
    const ai = {
        status: async () => ({ available: true }),
        askJSON: async () => ({
            ok: true,
            data: {
                actions: [
                    { title: "Send revised wireframes", owner: "Priya", due: "2027-01-08", quote: "Priya to send revised wireframes by Friday" },
                    { title: "Upload brand assets", owner: "Charito", due: "2027-01-07", quote: "Charito will upload the brand assets" },
                ],
                decisions: [],
            },
        }),
    };
    const svc = new CoordinationService(
        repo as never,
        {} as never,
        {} as never,
        team,
        {} as never,
        {} as never,
        ai as never,
        { notify: async (_s: unknown, e: { type: string; recipients: string[] }) => void notified.push(e) },
        { recordPatch: async () => undefined, recordEvent: async () => undefined },
    );
    const ctx = { user: { id: ROHAN, email: "r@x", fullName: "Rohan", emailVerified: true }, company: { id: "c1", name: "Acme", settings: {} } } as never;
    const notes = "Priya to send revised wireframes by Friday. Charito will upload the brand assets tomorrow.";
    const ex = await svc.extract(ctx, "p1", { notes, file: null, meetingDate: "2027-01-04" });
    assert(
        ex.ok && ex.data.actions.length === 2 && ex.data.actions[0].ownerId === PRIYA && ex.data.actions[1].ownerId === CHARITO,
        "extracted actions are matched to project members, client users included",
    );
    if (ex.ok) {
        const saved = await svc.saveMeeting(ctx, "p1", {
            title: "Weekly sync",
            occurredOn: "2027-01-04",
            attendees: [],
            notes,
            clientVisible: false,
            decisions: [{ text: "Launch on 15 Jan", quote: "" }],
            actions: ex.data.actions,
        });
        const a = added.actions as { ownerId: string; logEntryId: string; source: string }[];
        assert(
            saved.ok && added.entries.length === 2 && a.length === 2 && a.every((x) => x.logEntryId === "entry-1" && x.source === "meeting"),
            "kept items are saved with the meeting entry",
        );
        assert(
            notified.some((x) => x.recipients.includes(PRIYA)) && notified.some((x) => x.recipients.includes(CHARITO)),
            "owners are told, the client owner included (her client action in the portal arrives with Spec D)",
        );
    }
    const noAi = new CoordinationService(
        repo as never,
        {} as never,
        {} as never,
        team,
        {} as never,
        {} as never,
        {
            status: async () => ({ available: false }),
            askJSON: async () => ({ ok: false, reason: "disabled", message: "AI is switched off for this workspace. You can continue manually." }),
        } as never,
        { notify: async () => undefined },
        { recordPatch: async () => undefined, recordEvent: async () => undefined },
    );
    const off = await noAi.extract(ctx, "p1", { notes, file: null, meetingDate: "2027-01-04" });
    assert(!off.ok && off.error.code === "disabled", "AI unavailable says so; the notes stay for adding items by hand");
    console.log(failed ? `\n${failed} failed` : "\nall coordination checks passed");
})();
