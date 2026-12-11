import { type ActionItem, type Gap, type LogEntry, arrangeBoard } from "@/server/domain/coordination";
import { WorkCalendar, normaliseItem } from "@/server/domain/plan";
import type { ActionView, BoardView, LogView } from "@/server/services/coordination-service";
import { P } from "./project-samples";

/** Sample log, actions, board and gaps for the design gallery (Spec C Part 4). Invented names; nothing is sent. */
const today = new Date().toISOString().slice(0, 10);
const add = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const U = { asha: "u1", dev: "u2", priya: "u3", charito: "c1" };
const people = [
    { userId: U.asha, name: "Asha Rao", role: "pm" as const, active: true },
    { userId: U.dev, name: "Dev Menon", role: "member" as const, active: true },
    { userId: U.priya, name: "Priya Nair", role: "member" as const, active: true },
    { userId: U.charito, name: "Charito Reyes", role: "client" as const, active: true },
];
const action = (over: Partial<ActionItem>): ActionItem => ({
    id: "a",
    projectId: P.flick,
    title: "",
    ownerId: null,
    ownerName: null,
    dueDate: null,
    status: "open",
    source: "manual",
    logEntryId: null,
    planItemId: null,
    riskId: null,
    sourceQuote: null,
    completedAt: null,
    createdBy: U.asha,
    createdAt: `${add(-3)}T10:00:00Z`,
    ...over,
});
const actions: ActionItem[] = [
    action({
        id: "a1",
        title: "Send revised wireframes",
        ownerId: U.priya,
        dueDate: add(-1),
        source: "meeting",
        logEntryId: "m1",
        sourceQuote: "Priya to send revised wireframes by Friday",
    }),
    action({
        id: "a2",
        title: "Upload the brand assets",
        ownerId: U.charito,
        dueDate: add(2),
        source: "meeting",
        logEntryId: "m1",
        forClient: true,
        kind: "upload",
    }),
    action({
        id: "a5",
        title: "Test accounts for the staging app",
        ownerId: U.charito,
        dueDate: add(-1),
        forClient: true,
        kind: "upload",
        status: "waiting",
        sharedLink: "https://drive.example.com/f/staging-accounts",
        clientNote: "Two accounts, passwords in the vault.",
        submittedAt: `${add(0)}T08:00:00Z`,
    }),
    action({ id: "a3", title: "Check the hosting quote", ownerName: "Amit", dueDate: add(4), source: "meeting", logEntryId: "m1" }),
    action({ id: "a4", title: "Book the demo room", ownerId: U.dev, status: "done", completedAt: `${add(-1)}T09:00:00Z` }),
];

export const actionsSample = (empty = false): ActionView => {
    const names = new Map(people.map((p) => [p.userId, p.name]));
    return {
        items: empty
            ? []
            : actions.map((a) => ({
                  ...a,
                  ownerLabel: a.ownerId ? (names.get(a.ownerId) ?? null) : a.ownerName,
                  overdue: a.status === "open" && !!a.dueDate && a.dueDate < today,
              })),
        canManage: true,
        canWork: true,
        people,
        me: U.asha,
    };
};

const entry = (over: Partial<LogEntry>): LogEntry => ({
    id: "e",
    projectId: P.flick,
    kind: "decision",
    meetingId: null,
    title: "",
    occurredOn: add(-2),
    attendees: [],
    notes: null,
    decidedBy: null,
    decidedByUserId: null,
    context: null,
    sourceDocumentId: null,
    sourceLink: null,
    clientVisible: false,
    origin: "manual",
    createdBy: U.asha,
    createdAt: `${add(-2)}T10:00:00Z`,
    updatedAt: `${add(-2)}T10:00:00Z`,
    links: { planItemIds: [], riskIds: [], documentIds: [] },
    ...over,
});

export const logSample = (empty = false): LogView => ({
    entries: empty
        ? []
        : [
              {
                  ...entry({
                      id: "d1",
                      title: "Use Stripe for payments",
                      occurredOn: add(-1),
                      decidedBy: "Paul Andersson",
                      context: "Agreed in the SOW review because of the lower fees.",
                      sourceDocumentId: "doc-sow",
                      links: { planItemIds: ["t-pay"], riskIds: [], documentIds: [] },
                  }),
                  authorName: "Asha Rao",
              },
              {
                  ...entry({
                      id: "m1",
                      kind: "meeting",
                      title: "Weekly sync with Flick",
                      occurredOn: add(-2),
                      attendees: [
                          { userId: U.asha, name: "Asha Rao" },
                          { userId: U.charito, name: "Charito Reyes" },
                      ],
                      notes: "Priya to send revised wireframes by Friday.\nWe agreed to launch checkout on 15 Jan.",
                      origin: "meeting_notes",
                  }),
                  authorName: "Asha Rao",
              },
              {
                  ...entry({
                      id: "d2",
                      meetingId: "m1",
                      title: "Launch checkout on 15 January",
                      origin: "meeting_notes",
                      context: 'From the notes: "We agreed to launch checkout on 15 Jan"',
                  }),
                  authorName: "Asha Rao",
              },
              {
                  ...entry({
                      id: "d3",
                      title: "Plan changed: Milestone Launch: +5 working days",
                      occurredOn: add(-6),
                      origin: "apply_now",
                      decidedBy: "Paul Andersson",
                      context: "Client asked to move the launch. Saved as baseline v2.",
                      sourceLink: "#",
                  }),
                  authorName: "Asha Rao",
              },
          ],
    canManage: true,
    canWork: true,
    people: people.filter((p) => p.role !== "client").map(({ userId, name }) => ({ userId, name })),
});

export const logChoices = {
    documents: [{ id: "doc-sow", title: "Flick SOW v2.pdf" }],
    tasks: [{ id: "t-pay", title: "Payment integration" }],
    risks: [{ id: "r1", title: "Waiting for Flick's brand assets" }],
    people,
};

export const boardSample = (): BoardView => {
    const items = [
        normaliseItem({ id: "ph", type: "phase", title: "Build" }),
        normaliseItem({
            id: "t1",
            type: "task",
            title: "Checkout page design",
            parentId: "ph",
            startDate: add(-6),
            endDate: add(-1),
            ownerId: U.priya,
            status: "in_progress",
        }),
        normaliseItem({
            id: "t2",
            type: "task",
            title: "Payment integration",
            parentId: "ph",
            startDate: add(-2),
            endDate: add(12),
            ownerId: U.dev,
            status: "blocked",
        }),
        normaliseItem({ id: "t3", type: "task", title: "QA round 1", parentId: "ph", startDate: add(13), endDate: add(16), ownerId: U.dev }),
        normaliseItem({ id: "t4", type: "task", title: "Help centre copy", parentId: "ph", startDate: add(1), endDate: add(3), ownerId: U.asha }),
        normaliseItem({ id: "t5", type: "task", title: "Launch checklist", parentId: "ph", startDate: add(20), endDate: add(22) }),
    ];
    return {
        columns: arrangeBoard({
            tasks: items,
            dependencies: [{ predecessorId: "t2", successorId: "t3" }],
            critical: new Set(["t2"]),
            actions,
            placements: [{ itemKind: "task", itemId: "t5", column: "now", rank: 1000 }],
            names: new Map(people.map((p) => [p.userId, p.name])),
            projectId: P.flick,
            today,
            cal: new WorkCalendar(),
        }),
        canReorder: true,
    };
};

export const gapsSample = (empty = false): Gap[] =>
    empty
        ? []
        : [
              {
                  key: "stalled:t1:t3",
                  kind: "stalled_handoff",
                  text: "Build checkout hasn't started, though Checkout page design is done",
                  detail: `Checkout page design (Priya Nair) was done ${add(-3)}; Build checkout is with Dev Menon.`,
                  since: add(-3),
                  fix: { kind: "nudge", itemId: "t3" },
              },
              {
                  key: "no_owner:task:t5",
                  kind: "no_owner",
                  text: "Launch checklist has no owner",
                  detail: `It starts ${add(4)}.`,
                  since: add(4),
                  fix: { kind: "assign", itemKind: "task", itemId: "t5" },
              },
              {
                  key: "question:c1",
                  kind: "unanswered_question",
                  text: "Priya Nair is waiting for your answer",
                  detail: "Can I skip the dark variants for now?",
                  since: add(-2),
                  fix: { kind: "reply", checkInId: "c1" },
              },
              {
                  key: "decision:d1",
                  kind: "decision_without_action",
                  text: 'No action yet for "Use Stripe for payments"',
                  detail: `Decided ${add(-5)}.`,
                  since: add(-5),
                  fix: { kind: "add_action", entryId: "d1" },
              },
              {
                  key: "overloaded:u2",
                  kind: "overloaded_owner",
                  text: "Dev Menon is at 135% this week",
                  detail: "Their work on this project includes Payment integration.",
                  since: today,
                  fix: { kind: "reassign", itemKind: "task", itemId: "t2" },
              },
          ];
