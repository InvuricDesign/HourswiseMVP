import { type ChangeOp, type ChangeStatus, approvalRule, emptyImpact, nextSteps, sendKinds } from "@/server/domain/change";
import type { ChangeRequestRecord } from "@/server/ports";
import type { ChangeDetailView, ChangeLogView } from "@/server/services/change-service";
import type { ScanView } from "@/server/services/risk-scan-service";
import { P } from "./project-samples";

/** Gallery samples for change control (Spec C M11) and the risk scan (M10.05). Ids are made up; nothing is saved. */

export const changeLogSample = (empty = false): ChangeLogView => ({
    canWork: true,
    canManage: true,
    canSeeBudget: true,
    total: empty ? 0 : 4,
    rows: empty
        ? []
        : [
              {
                  id: "c4",
                  code: "CR-04",
                  title: "Add Apple Pay to checkout",
                  requestedBy: "Paul Grant",
                  requestedOn: "2026-12-07",
                  status: "sent",
                  types: ["scope", "schedule"],
                  agreed: null,
                  endEffect: 3,
                  cost: "+USD 2,400",
                  baselineVersion: null,
                  progress: null,
              },
              {
                  id: "c3",
                  code: "CR-03",
                  title: "Move launch after the Diwali sale",
                  requestedBy: "Charito Reyes",
                  requestedOn: "2026-12-02",
                  status: "applied",
                  types: ["schedule"],
                  agreed: "Agreed outside Hourswise: call, 3 Dec, with Paul Grant",
                  endEffect: 5,
                  cost: null,
                  baselineVersion: 3,
                  progress: { done: 1, total: 2 },
              },
              {
                  id: "c2",
                  code: "CR-02",
                  title: "Extra QA round for payments",
                  requestedBy: "Priya Nair",
                  requestedOn: "2026-11-28",
                  status: "applied",
                  types: ["scope"],
                  agreed: "Approved by Paul Grant, 29 Nov (version 1)",
                  endEffect: 2,
                  cost: "+USD 900",
                  baselineVersion: 2,
                  progress: { done: 2, total: 2 },
              },
              {
                  id: "c1",
                  code: "CR-01",
                  title: "Drop the loyalty widget",
                  requestedBy: "Paul Grant",
                  requestedOn: "2026-11-20",
                  status: "rejected",
                  types: ["scope"],
                  agreed: null,
                  endEffect: null,
                  cost: null,
                  baselineVersion: null,
                  progress: null,
              },
          ],
});

const PH = "a0000000-0000-4000-8000-000000000001";
const DESIGN = "a0000000-0000-4000-8000-000000000002";
const BUILD = "a0000000-0000-4000-8000-000000000003";
const LIVE = "a0000000-0000-4000-8000-000000000004";
const PAUL = "u4";

const ops: ChangeOp[] = [
    {
        op: "add",
        key: "testing",
        type: "task",
        parentId: PH,
        title: "Apple Pay testing",
        startDate: "2027-01-11",
        endDate: "2027-01-13",
        ownerId: "u3",
        effortHours: 24,
        after: [DESIGN],
        before: [BUILD],
        requirementIds: [],
    },
];

export function changeDetailSample(status: ChangeStatus = "assessed"): ChangeDetailView {
    const applied = status === "applied";
    const cr: ChangeRequestRecord = {
        id: "c4",
        projectId: P.flick,
        companyId: "c",
        number: 4,
        title: "Add Apple Pay to checkout",
        description: "Paul asked for Apple Pay next to card payments, for the iPhone launch audience.",
        requestedByUser: PAUL,
        requestedByName: null,
        requestedOn: "2026-12-07",
        reason: "Most of their mobile buyers use Apple Pay.",
        types: ["scope", "schedule"],
        source: "manual",
        sourceDocumentId: null,
        sourceLogEntryId: null,
        impact: {
            ...emptyImpact(),
            scope: "Adds a second payment method to checkout.",
            effortHours: 24,
            ops,
            draft:
                status === "assessed"
                    ? {
                          affectedItems: [{ id: BUILD, reason: "Checkout build needs the second payment method." }],
                          affectedRequirements: [],
                          newTasks: [{ title: "Apple Pay merchant setup", effortHours: 6, phaseId: PH, reason: "A merchant ID is needed before testing." }],
                          documents: [{ title: "Payment flow spec", reason: "Describes card payments only." }],
                          tests: [{ what: "Checkout regression", reason: "The payment step changes." }],
                          effortHours: 30,
                          scopeNote: "Checkout gains Apple Pay beside cards.",
                      }
                    : null,
        },
        affectedItemIds: [DESIGN, BUILD],
        endEffectDays: 3,
        status,
        decidedBy: status === "assessed" ? null : "u1",
        decidedAt: status === "assessed" ? null : "2026-12-07T10:00:00Z",
        decisionReason: null,
        deferUntil: null,
        version: 1,
        sendKind: ["sent", "approved", "applied"].includes(status) ? "approve" : null,
        sentVersion: ["sent", "approved", "applied"].includes(status) ? 1 : null,
        sentAt: ["sent", "approved", "applied"].includes(status) ? "2026-12-07T11:00:00Z" : null,
        sentBy: "u1",
        recipients: [PAUL],
        dueOn: "2026-12-11",
        showCost: false,
        clientSummary: null,
        response: status === "approved" || applied ? "approved" : null,
        responseBy: status === "approved" || applied ? PAUL : null,
        responseVersion: status === "approved" || applied ? 1 : null,
        responseAt: status === "approved" || applied ? "2026-12-08T09:00:00Z" : null,
        responseReason: null,
        appliedAt: applied ? "2026-12-08T10:00:00Z" : null,
        appliedBy: applied ? "u1" : null,
        baselineVersion: applied ? 4 : null,
        agreed: applied ? { mode: "approved", by: PAUL, byName: null, on: "2026-12-08", version: 1 } : null,
        createdItemIds: [],
        broadcastAt: null,
        attachments: [],
        createdBy: "u1",
        createdAt: "2026-12-07T09:00:00Z",
    };
    const rule = approvalRule("pm_decides");
    return {
        cr,
        code: "CR-04",
        project: { id: P.flick, name: "Flick Connect", kind: "client", archived: false },
        canManage: true,
        canEdit: !applied,
        canSeeBudget: true,
        cost: { amount: 2400, currency: "USD", note: null },
        currency: "USD",
        rule,
        kinds: sendKinds(rule),
        steps: nextSteps({ status, ready: true }, rule),
        missing: [],
        duplicate: status === "assessed" ? { id: "c3", number: 3 } : null,
        preview: null,
        plan: [
            { id: PH, title: "Build", type: "phase", parentId: null, startDate: null, endDate: null, owner: null },
            { id: DESIGN, title: "Checkout design", type: "task", parentId: PH, startDate: "2027-01-04", endDate: "2027-01-08", owner: "Priya Nair" },
            { id: BUILD, title: "Checkout build", type: "task", parentId: PH, startDate: "2027-01-11", endDate: "2027-01-15", owner: "Rohan Shah" },
            { id: LIVE, title: "Go live", type: "milestone", parentId: PH, startDate: "2027-01-18", endDate: "2027-01-18", owner: null },
        ],
        dependencies: [
            { predecessorId: DESIGN, successorId: BUILD, lagDays: 0 },
            { predecessorId: BUILD, successorId: LIVE, lagDays: 0 },
        ],
        critical: [],
        workingDays: [0, 1, 2, 3, 4],
        holidays: [],
        team: [
            { userId: "u1", name: "Asha Rao", role: "pm", approver: false },
            { userId: "u3", name: "Priya Nair", role: "member", approver: false },
            { userId: "u2", name: "Rohan Shah", role: "member", approver: false },
            { userId: PAUL, name: "Paul Grant", role: "client", approver: true },
            { userId: "u5", name: "Charito Reyes", role: "client", approver: false },
        ],
        requirements: [{ id: "r1", code: "R-04", statement: "Buyers can pay by card" }],
        names: { u1: "Asha Rao", u2: "Rohan Shah", u3: "Priya Nair", [PAUL]: "Paul Grant" },
        progress: applied ? { done: 0, total: 1 } : null,
        agreedLabel: applied ? "Approved by Paul Grant, 8 Dec (version 1)" : null,
        hasBaseline: true,
        aiAvailable: true,
        aiOffReason: null,
        source: null,
    };
}

export const scanSample: ScanView = {
    scannedAt: "2026-12-08T09:00:00Z",
    reused: false,
    suggestions: [
        {
            key: "s1",
            signature: "s1",
            title: "Checkout design finishes late and holds up the build",
            reason: "Two of the three design tasks have had no update for 4 working days, and Design ends in 3 working days.",
            factIds: ["F2"],
            likelihood: "high",
            impact: "medium",
            state: "open",
            riskId: null,
            evidence: [
                {
                    id: "F2",
                    text: "In Design, 2 of the 3 items have had no update for 4 or more working days; Design ends 2026-12-11 (3 working days away).",
                    link: null,
                },
            ],
        },
        {
            key: "s2",
            signature: "s2",
            title: "Brand assets from the client arrive too late for build",
            reason: "The client action for brand assets is overdue, and build starts on 11 Jan.",
            factIds: ["F5"],
            likelihood: "medium",
            impact: "high",
            state: "open",
            riskId: null,
            evidence: [{ id: "F5", text: "Client action for Paul Grant: Send brand assets, due 2026-12-04, overdue.", link: null }],
        },
    ],
};
