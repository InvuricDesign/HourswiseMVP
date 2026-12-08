import type { PortalAction, PortalMe } from "@/server/ports";
import type { PortalHome, PortalProjectView } from "@/server/services/portal-service";

/** Sample data for the client portal gallery (Spec D M14). Nothing here is saved or sent. */

const P = "11111111-1111-4111-8111-111111111111";
export const PORTAL_TODAY = "2026-12-08";

const action = (a: Partial<PortalAction> & Pick<PortalAction, "id" | "kind" | "title">): PortalAction => ({
    projectId: P,
    projectName: "Flick Connect",
    details: null,
    ownerId: "c1",
    ownerName: "Charito Reyes",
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
    askedBy: "Ankit Dev Dumra",
    createdAt: "2026-12-01T09:00:00Z",
    blocks: null,
    documents: [],
    ...a,
});

export const portalActions = (): PortalAction[] => [
    action({
        id: "a1",
        kind: "upload",
        title: "Brand guidelines and logo files",
        details: "The latest brand book and the logo in SVG. The design phase starts once we have them.",
        dueDate: "2026-12-03",
        blocks: "Design the onboarding screens",
        escalatedAt: "2026-12-08T09:00:00Z",
        escalationRound: 1,
        escalatedToMe: false,
    }),
    action({
        id: "a2",
        kind: "approve",
        title: "CR-03 Add Apple Pay to checkout",
        summary: "Adds Apple Pay to checkout. Launch moves from 30 January to 6 February. Nothing else changes.",
        subjectType: "change_request",
        subjectId: "cr3",
        subjectVersion: 1,
        dueDate: "2026-12-12",
    }),
    action({
        id: "a-sign",
        kind: "approve",
        title: "Sign off: Mobile app beta",
        summary: "Mobile app beta: 14 of 15 passed, 1 defect open.\n  D-006 Medium: Settings screen scrolls slowly",
        subjectType: "sign_off",
        subjectId: "so2",
        subjectVersion: 1,
        dueDate: "2026-12-14",
    }),
    action({
        id: "a3",
        kind: "information",
        title: "Answer 2 questions about the scope",
        details: "Your answers help us close gaps in the requirements before we plan the work.",
        questions: [
            { gapId: "g1", text: "Which payment providers must checkout support at launch?" },
            { gapId: "g2", text: "Who signs off the store listing copy?" },
        ],
        dueDate: "2026-12-15",
    }),
    action({
        id: "a4",
        kind: "upload",
        title: "Test accounts for the staging app",
        status: "waiting",
        submittedAt: "2026-12-07T15:20:00Z",
        sharedLink: "https://drive.example.com/f/abc",
    }),
    action({ id: "a5", kind: "task", title: "Book the user testing room", ownerId: "c2", ownerName: "Paul Tan", mine: false, dueDate: "2026-12-18" }),
    action({
        id: "a6",
        kind: "upload",
        title: "Signed data processing agreement",
        ownerId: "c3",
        ownerName: "Saurav Das",
        mine: false,
        dueDate: "2026-12-01",
        escalatedAt: "2026-12-07T09:00:00Z",
        escalationRound: 1,
        escalatedToMe: true,
        followUp: null,
    }),
];

export const portalHome = (empty = false): PortalHome =>
    empty
        ? { projects: [], actions: [], overdue: 0 }
        : {
              actions: portalActions().filter((a) => a.status === "open" || a.status === "waiting"),
              overdue: 1,
              projects: [
                  {
                      id: P,
                      name: "Flick Connect",
                      status: "active",
                      startDate: "2026-11-02",
                      endDate: "2027-01-30",
                      statusHidden: false,
                      level: "at_risk",
                      statusAt: "2026-12-08T08:10:00Z",
                      planned: 46,
                      actual: 38,
                      phase: "Design",
                      nextMilestone: { title: "Designs signed off", date: "2026-12-19" },
                      pending: 4,
                      label: "Needs attention",
                  },
                  {
                      id: "22222222-2222-4222-8222-222222222222",
                      name: "Lew website",
                      status: "planning",
                      startDate: "2027-01-11",
                      endDate: null,
                      statusHidden: false,
                      level: null,
                      statusAt: null,
                      planned: null,
                      actual: null,
                      phase: null,
                      nextMilestone: null,
                      pending: 0,
                      label: "Planning",
                  },
              ],
          };

const item = (
    id: string,
    type: "phase" | "milestone" | "deliverable" | "task",
    title: string,
    start: string,
    end: string,
    parentId: string | null,
    sortOrder: number,
    status = "not_started",
    firstStart: string | null = null,
) => ({
    id,
    parentId,
    type,
    title,
    startDate: start,
    endDate: end,
    status,
    sortOrder,
    firstStart: firstStart ?? start,
    firstEnd: end,
});

export const portalProject = (opts: { empty?: boolean } = {}): PortalProjectView => {
    const plan = [
        item("ph1", "phase", "Discovery", "2026-11-02", "2026-11-20", null, 1, "done"),
        item("m1", "milestone", "Scope agreed", "2026-11-20", "2026-11-20", "ph1", 2, "done"),
        item("ph2", "phase", "Design", "2026-11-23", "2026-12-19", null, 3, "in_progress"),
        item("m2", "milestone", "Designs signed off", "2026-12-19", "2026-12-19", "ph2", 4, "not_started", "2026-12-12"),
        item("ph3", "phase", "Build", "2026-12-21", "2027-01-22", null, 5),
        item("d1", "deliverable", "Beta app", "2027-01-04", "2027-01-22", "ph3", 6),
        item("m3", "milestone", "Launch", "2027-01-30", "2027-01-30", "ph3", 7),
    ];
    return {
        project: {
            id: P,
            name: "Flick Connect",
            status: "active",
            startDate: "2026-11-02",
            endDate: "2027-01-30",
            statusHidden: false,
            executive: true,
            approver: true,
            viewer: "c1",
            clientStatus: { level: "at_risk", planned: 46, actual: 38, at: "2026-12-08T08:10:00Z" },
            hasBaseline: true,
            plan: opts.empty ? [] : plan,
            blockers: opts.empty ? [] : [{ id: "b1", title: "Brand guidelines needed to start the screens", openedAt: "2026-12-02", waitingOnClient: true }],
            documents: opts.empty
                ? []
                : [
                      { id: "d1", title: "Statement of work v2", fromClient: false, addedAt: "2026-11-02", version: 2 },
                      { id: "d2", title: "Payment provider contract", fromClient: true, addedAt: "2026-11-18", version: 1 },
                  ],
            changes: opts.empty
                ? []
                : [
                      {
                          id: "cr3",
                          number: 3,
                          title: "Add Apple Pay to checkout",
                          summary: "Launch moves one week.",
                          status: "sent",
                          source: "team",
                          requestedOn: "2026-12-04",
                          sentAt: "2026-12-05T10:00:00Z",
                          appliedAt: null,
                          mine: false,
                      },
                      {
                          id: "cr2",
                          number: 2,
                          title: "Dark mode for the app",
                          summary: null,
                          status: "captured",
                          source: "portal",
                          requestedOn: "2026-12-06",
                          sentAt: null,
                          appliedAt: null,
                          mine: true,
                      },
                  ],
        },
        label: "Needs attention",
        reasons: opts.empty
            ? []
            : [
                  "Designs signed off moved from 12 December to 19 December",
                  "Waiting on your team: Brand guidelines and logo files (Charito Reyes)",
                  "Blocked until your team responds: Brand guidelines needed to start the screens",
              ],
        phase: opts.empty ? null : { id: "ph2", title: "Design" },
        milestones: opts.empty
            ? []
            : [
                  { id: "m2", title: "Designs signed off", date: "2026-12-19", moved: true },
                  { id: "m3", title: "Launch", date: "2027-01-30", moved: false },
              ],
        actions: opts.empty ? [] : portalActions(),
        updates: opts.empty
            ? []
            : [
                  { kind: "decision", text: "Decision: checkout launches with cards and Apple Pay only", at: "2026-12-05T10:00:00Z" },
                  { kind: "baseline", text: "Plan version 2 agreed", at: "2026-11-21T12:00:00Z" },
              ],
        people: [
            { userId: "c1", name: "Charito Reyes", role: "executive", approver: true, awayFrom: null, awayUntil: null, backup: null },
            { userId: "c2", name: "Paul Tan", role: "project_member", approver: true, awayFrom: null, awayUntil: null, backup: null },
        ],
        progress: { planned: 46, actual: 38 },
        statusAt: "2026-12-08T08:10:00Z",
    };
};

export const portalMe: PortalMe = {
    approver: true,
    role: "executive",
    awayFrom: "2026-12-22",
    awayUntil: "2027-01-02",
    backup: "c2",
    colleagues: [{ userId: "c2", name: "Paul Tan" }],
};
