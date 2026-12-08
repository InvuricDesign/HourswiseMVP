import { type ClosureException, type ClosureFacts, closeBlock, closureChecklist } from "@/server/domain/closure";
import type { ClosureRecord, PortalClosure } from "@/server/ports";
import type { ClosureView } from "@/server/services/closure-service";

/** Sample data for Closure (Spec D M17) in the design gallery. Nothing is sent. */
const BASE = Math.floor(Date.now() / 86400000) * 86400000;
const at = (days: number) => new Date(BASE + days * 86400000).toISOString();
const day = (days: number) => at(days).slice(0, 10);

const facts = (ready: boolean, projectId: string): ClosureFacts => ({
    projectId,
    kind: "client",
    requirements: [
        { id: "r1", code: "R-001", statement: "Visitors can book a demo from any page", status: "verified" },
        { id: "r2", code: "R-002", statement: "The site loads in under two seconds on a phone", status: ready ? "verified" : "delivered" },
        { id: "r3", code: "R-003", statement: "Content editors can publish without a developer", status: ready ? "verified" : "open" },
    ],
    deliverables: [
        { id: "d1", title: "Marketing website", status: "done", owner: "Priya Shah", endDate: day(-6), evidence: "verified", signOff: "approved" },
        {
            id: "d2",
            title: "Mobile app beta",
            status: ready ? "done" : "in_progress",
            owner: "Arjun Mehta",
            endDate: day(3),
            evidence: ready ? "verified" : "waiting",
            signOff: ready ? "approved" : null,
        },
    ],
    milestones: [{ id: "m1", title: "Launch", status: ready ? "done" : "not_started", owner: "Priya Shah", endDate: day(5) }],
    tasks: ready ? [] : [{ id: "t1", title: "Write the editor guide", status: "in_progress", owner: "Neha Rao", endDate: day(2) }],
    defects: ready
        ? []
        : [
              { id: "x1", number: 14, title: "Menu opens behind the hero image", severity: "high", owner: "Arjun Mehta" },
              { id: "x2", number: 17, title: "Booking form loses the time zone", severity: "high", owner: null },
          ],
    risks: [],
    clientActions: ready ? [] : [{ id: "a1", title: "Send the final logo files", owner: "Charito Reyes", dueDate: day(-2), request: false }],
    changes: [],
    signOffs: [],
});

const record = (over: Partial<ClosureRecord> = {}): ClosureRecord => ({
    projectId: "p",
    startedAt: at(-2),
    internalSummary: null,
    clientSummary: null,
    lessons: null,
    aiDrafted: {},
    acceptanceStatus: "not_sent",
    acceptanceVersion: 0,
    acceptanceApprover: null,
    acceptanceReason: null,
    acceptanceBy: null,
    acceptanceAt: null,
    handoverNotes: null,
    handoverReceiver: null,
    handoverStatus: "not_sent",
    handoverQuestion: null,
    handoverSentAt: null,
    handoverAnsweredAt: null,
    ...over,
});

export type ClosureSample = "none" | "open" | "ready" | "closed";

export const closureSample = (projectId: string, kind: ClosureSample): ClosureView => {
    const ready = kind === "ready" || kind === "closed";
    const exceptions: ClosureException[] = ready
        ? [
              {
                  id: "e1",
                  itemKey: "requirement:r4",
                  itemTitle: "R-004 Live chat on every page",
                  reason: "The client chose to add chat next quarter.",
                  impact: "Visitors email instead of chatting.",
                  clientFacing: true,
                  createdAt: at(-1),
              },
          ]
        : [];
    const checklist = closureChecklist(facts(ready, projectId), exceptions);
    const closure =
        kind === "none"
            ? null
            : record(
                  ready
                      ? {
                            internalSummary: "Delivered the website and the app beta two days late. Two change requests added the booking flow.",
                            clientSummary:
                                "Your website and mobile app beta are live. Every agreed requirement is delivered and verified, with live chat moved to next quarter by agreement.",
                            lessons: "Agree the content freeze date in week one. Book device testing before the last sprint.",
                            acceptanceStatus: "accepted",
                            acceptanceAt: at(-1),
                            handoverNotes: "The site runs on the client's hosting. Editors log in at /admin. Ask Neha about content and Arjun about the app.",
                            handoverReceiver: "c-charito",
                            handoverStatus: "accepted",
                            handoverSentAt: at(-1),
                        }
                      : { internalSummary: "Draft: the website is live; the app beta is still in progress.", aiDrafted: { internal: true } },
              );
    return {
        project: {
            id: projectId,
            name: "Flick Connect",
            kind: "client",
            status: kind === "closed" ? "closed" : "active",
            closedAt: kind === "closed" ? at(0) : null,
            closedWithoutAcceptance: null,
        },
        closure,
        checklist,
        exceptions,
        canManage: true,
        isAdmin: true,
        isApprover: false,
        isReceiver: false,
        aiAvailable: true,
        people: {
            members: [
                { userId: "u-priya", name: "Priya Shah" },
                { userId: "u-arjun", name: "Arjun Mehta" },
                { userId: "u-neha", name: "Neha Rao" },
            ],
            clients: [
                { userId: "c-charito", name: "Charito Reyes", approver: true },
                { userId: "c-paul", name: "Paul Grant", approver: false },
            ],
        },
        block: closeBlock(checklist, closure?.acceptanceStatus ?? "not_sent", null),
    };
};

export const portalClosureSample = (): PortalClosure => ({
    closedAt: at(0),
    summary:
        "Your website and mobile app beta are live. Every agreed requirement is delivered and verified, with live chat moved to next quarter by agreement.",
    acceptance: "accepted",
    exceptions: [{ title: "R-004 Live chat on every page", reason: "Moved to next quarter by agreement.", impact: "Visitors email instead of chatting." }],
    handover: { status: "sent", notes: "The site runs on your hosting. Editors log in at /admin. Ask Neha about content.", question: null, sentAt: at(-1) },
});
