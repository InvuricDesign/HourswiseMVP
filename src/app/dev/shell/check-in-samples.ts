import { DEFAULT_CHECK_IN_QUESTIONS } from "@/server/domain/company";
import type { CheckInSettingsView, CheckInView, FeedView, ResponsesView } from "@/server/services/check-in-service";
import { P } from "./project-samples";

/** Sample check-ins, feed and responses for the design gallery (Spec C Part 2). Invented names; nothing is sent. */
const at = (dayOffset: number, hh: number, mm = 0) => {
    const d = new Date();
    d.setDate(d.getDate() - dayOffset);
    d.setHours(hh, mm, 0, 0);
    return d.toISOString();
};
const iso = (dayOffset: number) => at(dayOffset, 12).slice(0, 10);

export const checkInSample = (overrides: Partial<CheckInView> = {}): CheckInView => ({
    id: "ci-1",
    day: iso(0),
    dayLabel: new Date().toLocaleDateString("en-GB", { weekday: "long" }),
    status: "pending",
    late: false,
    noChange: false,
    submittedAt: null,
    open: true,
    closedMessage: null,
    personName: "Priya Nair",
    workspaceName: "Sins of Design",
    viaLink: false,
    projects: [
        {
            projectId: P.flick,
            name: "Flick Connect",
            questions: DEFAULT_CHECK_IN_QUESTIONS,
            answers: {},
            askPm: null,
            pmReply: null,
            blockerCount: 0,
            teammates: [
                { userId: "u1", name: "Asha Rao" },
                { userId: "u2", name: "Dev Menon" },
            ],
            tasks: [
                {
                    id: "t1",
                    title: "Checkout page design",
                    type: "task",
                    status: "in_progress",
                    percent: 60,
                    endDate: iso(-2),
                    overdue: false,
                    reassignedTo: null,
                },
                { id: "t2", title: "Icon set", type: "task", status: "not_started", percent: null, endDate: iso(2), overdue: true, reassignedTo: null },
                {
                    id: "t3",
                    title: "Style guide review",
                    type: "task",
                    status: "in_progress",
                    percent: 20,
                    endDate: iso(-1),
                    overdue: false,
                    reassignedTo: "Asha Rao",
                },
            ],
        },
        {
            projectId: P.lew,
            name: "Lew website",
            questions: DEFAULT_CHECK_IN_QUESTIONS,
            answers: {},
            askPm: null,
            pmReply: null,
            blockerCount: 0,
            teammates: [{ userId: "u1", name: "Asha Rao" }],
            tasks: [
                { id: "t4", title: "Content audit", type: "task", status: "in_progress", percent: null, endDate: iso(-3), overdue: false, reassignedTo: null },
            ],
        },
    ],
    ...overrides,
});

export const feedSample = (empty = false): FeedView => ({
    from: iso(6),
    to: iso(0),
    people: [
        { userId: "u1", name: "Asha Rao" },
        { userId: "u2", name: "Dev Menon" },
        { userId: "u3", name: "Priya Nair" },
    ],
    summaries: empty
        ? []
        : [
              {
                  day: iso(1),
                  dayLabel: "Yesterday",
                  lines: [
                      { text: "Dev finished the payment API stub and started the checkout build.", links: [{ label: "Build checkout", href: "#" }] },
                      { text: "Priya is blocked on the checkout design, waiting on Flick's brand assets.", links: [{ label: "Blocker", href: "#" }] },
                      { text: "Asha didn't check in.", links: [] },
                  ],
              },
          ],
    entries: empty
        ? []
        : [
              {
                  id: "e1",
                  type: "check_in",
                  at: at(0, 10, 12),
                  personId: "u3",
                  personName: "Priya Nair",
                  text: "Checked in (1 blocker)",
                  detail: "Finished the checkout states. Next: icon set.",
                  link: "#",
              },
              {
                  id: "e2",
                  type: "progress",
                  at: at(0, 10, 11),
                  personId: "u3",
                  personName: "Priya Nair",
                  text: "Checkout page design: Blocked at 60%",
                  detail: "Was In progress, from a check-in",
                  link: "#",
              },
              {
                  id: "e3",
                  type: "blocker_raised",
                  at: at(0, 10, 11),
                  personId: "u3",
                  personName: "Priya Nair",
                  text: "Blocker raised: Waiting for Flick's brand assets",
                  detail: null,
                  link: "#",
              },
              {
                  id: "e4",
                  type: "progress",
                  at: at(1, 16, 40),
                  personId: "u2",
                  personName: "Dev Menon",
                  text: "Payment API stub: Done",
                  detail: "Was In progress, from My work",
                  link: "#",
              },
              {
                  id: "e5",
                  type: "document",
                  at: at(1, 11, 5),
                  personId: "u1",
                  personName: "Asha Rao",
                  text: "Document added: Flick brand guidelines v2",
                  detail: null,
                  link: "#",
              },
              {
                  id: "e6",
                  type: "blocker_resolved",
                  at: at(2, 15, 0),
                  personId: null,
                  personName: null,
                  text: "Blocker resolved: Need the test card numbers",
                  detail: null,
                  link: "#",
              },
          ],
});

export const responsesSample = (empty = false): ResponsesView => ({
    day: iso(0),
    dayLabel: new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }),
    rows: empty
        ? []
        : [
              {
                  checkInId: "c1",
                  userId: "u3",
                  name: "Priya Nair",
                  status: "submitted",
                  late: false,
                  noChange: false,
                  submittedAt: at(0, 10, 12),
                  reminders: 0,
                  lastRemindedAt: null,
                  answers: [
                      { question: "What did you finish since your last check-in?", answer: "The checkout states." },
                      { question: "What are you working on next?", answer: "Icon set." },
                  ],
                  askPm: "Can I skip the dark variants for now?",
                  pmReply: null,
                  projectId: P.flick,
                  blockers: 1,
              },
              {
                  checkInId: "c2",
                  userId: "u2",
                  name: "Dev Menon",
                  status: "submitted",
                  late: false,
                  noChange: true,
                  submittedAt: at(0, 10, 3),
                  reminders: 0,
                  lastRemindedAt: null,
                  answers: [],
                  askPm: null,
                  pmReply: null,
                  projectId: P.flick,
                  blockers: 0,
              },
              {
                  checkInId: "c3",
                  userId: "u1",
                  name: "Asha Rao",
                  status: "pending",
                  late: false,
                  noChange: false,
                  submittedAt: null,
                  reminders: 1,
                  lastRemindedAt: at(0, 13, 0),
                  answers: [],
                  askPm: null,
                  pmReply: null,
                  projectId: P.flick,
                  blockers: 0,
              },
          ],
    counts: empty ? { submitted: 0, pending: 0, missed: 0 } : { submitted: 2, pending: 1, missed: 0 },
    lastRemindedAt: empty ? null : at(0, 13, 0),
    canRemind: !empty,
});

export const checkInSettingsSample: CheckInSettingsView = {
    enabled: true,
    excluded: ["u2"],
    ownQuestions: false,
    questions: DEFAULT_CHECK_IN_QUESTIONS,
    workspaceQuestions: DEFAULT_CHECK_IN_QUESTIONS,
    timing: "Sent at 10:00 in each person's own time zone, Monday to Friday. A reminder follows after 3 hours.",
    team: [
        { userId: "u1", name: "Asha Rao", role: "pm" },
        { userId: "u2", name: "Dev Menon", role: "member" },
        { userId: "u3", name: "Priya Nair", role: "member" },
    ],
    canEdit: true,
};
