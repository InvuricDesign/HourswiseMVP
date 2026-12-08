import type { DefectRecord } from "@/server/domain/quality";
import { defectMoves } from "@/server/domain/quality";
import type { PortalDefect, PortalDemo } from "@/server/ports";
import { QualityService, type QualityView } from "@/server/services/quality-service";

/** Sample data for the Quality section (Spec D M16) in the design gallery. Nothing is sent. */
const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
const ME = "u-priya";
const members = [
    { userId: ME, name: "Priya Shah" },
    { userId: "u-arjun", name: "Arjun Mehta" },
    { userId: "u-neha", name: "Neha Rao" },
];
const clients = [
    { userId: "c-charito", name: "Charito Reyes", approver: true },
    { userId: "c-paul", name: "Paul Grant", approver: false },
];
const items = [
    { id: "i-web", title: "Marketing website", type: "deliverable" },
    { id: "i-app", title: "Mobile app beta", type: "deliverable" },
    { id: "i-copy", title: "Write launch copy", type: "task" },
];
const base: Omit<DefectRecord, "id" | "number" | "title" | "severity" | "status"> = {
    projectId: "p-flick",
    steps: "1. Open the home page on a phone\n2. Tap the menu",
    expected: "The menu opens over the page",
    actual: "The menu opens behind the hero image",
    statusReason: null,
    planItemId: "i-web",
    requirementId: null,
    ownerId: "u-arjun",
    reportedBy: ME,
    fromClient: false,
    origin: "team",
    demoId: null,
    signOffId: null,
    testResultId: null,
    attachments: [],
    closedAt: null,
    createdAt: ago(3),
};

export const qualitySample = (empty = false): QualityView => {
    const defects: DefectRecord[] = empty
        ? []
        : [
              {
                  ...base,
                  id: "d4",
                  number: 4,
                  title: "Checkout button does nothing on Android",
                  severity: "critical",
                  status: "new",
                  fromClient: true,
                  reportedBy: "c-charito",
                  ownerId: null,
                  origin: "sign_off",
                  planItemId: "i-app",
                  createdAt: ago(0),
              },
              { ...base, id: "d3", number: 3, title: "Menu opens behind the hero image", severity: "high", status: "in_progress" },
              { ...base, id: "d2", number: 2, title: "Footer links use the old domain", severity: "medium", status: "fixed", ownerId: "u-neha" },
              { ...base, id: "d1", number: 1, title: "Typo in the pricing table", severity: "low", status: "closed", closedAt: ago(1) },
          ];
    const cases = empty
        ? []
        : [
              {
                  id: "c1",
                  planItemId: "i-web",
                  title: "Home page loads in under 3 seconds",
                  steps: null,
                  expected: "Loads fast on 4G",
                  requirementId: null,
                  origin: "manual" as const,
                  sortOrder: 0,
              },
              {
                  id: "c2",
                  planItemId: "i-web",
                  title: "Menu opens on a phone",
                  steps: "Tap the menu icon",
                  expected: "Menu opens over the page",
                  requirementId: null,
                  origin: "ai" as const,
                  sortOrder: 1,
              },
              {
                  id: "c3",
                  planItemId: "i-web",
                  title: "Contact form sends",
                  steps: null,
                  expected: "Thank you message",
                  requirementId: null,
                  origin: "manual" as const,
                  sortOrder: 2,
              },
          ];
    const runs = empty
        ? []
        : [
              {
                  id: "run1",
                  planItemId: "i-web",
                  runBy: ME,
                  passed: 2,
                  failed: 1,
                  blocked: 0,
                  createdAt: ago(1),
                  results: [
                      { id: "r1", caseId: "c1", title: "Home page loads in under 3 seconds", result: "pass" as const, note: null, defectId: null },
                      { id: "r2", caseId: "c2", title: "Menu opens on a phone", result: "fail" as const, note: "Opens behind the hero", defectId: "d3" },
                      { id: "r3", caseId: "c3", title: "Contact form sends", result: "pass" as const, note: null, defectId: null },
                  ],
              },
          ];
    const evidence = empty
        ? []
        : [
              {
                  id: "e1",
                  planItemId: "i-web",
                  kind: "link" as const,
                  fileName: null,
                  filePath: null,
                  link: "https://staging.flick.example/",
                  testRunId: null,
                  demoId: null,
                  note: "Staging build 1.4",
                  status: "submitted" as const,
                  reviewComment: null,
                  addedBy: "u-arjun",
                  createdAt: ago(1),
              },
          ];
    const signOffs = empty
        ? []
        : [
              {
                  id: "so1",
                  projectId: "p-flick",
                  planItemIds: ["i-app"],
                  titles: ["Mobile app beta"],
                  summary: "Mobile app beta: 14 of 15 passed, 1 defect open.",
                  criticalOpen: 0,
                  version: 1,
                  status: "rejected" as const,
                  recipients: ["c-charito"],
                  responseBy: "c-charito",
                  responseAt: ago(0),
                  responseReason: "Checkout fails on my Android phone.",
                  sentBy: ME,
                  sentAt: ago(2),
              },
          ];
    const demos = empty
        ? []
        : [
              {
                  id: "demo1",
                  projectId: "p-flick",
                  planItemId: "i-web",
                  title: "Website walkthrough, round 2",
                  link: "https://www.loom.com/share/example",
                  filePath: null,
                  fileName: null,
                  notes: "The new home page and pricing. Tell us what you'd change.",
                  sharedWith: ["c-charito", "c-paul"],
                  sharedAt: ago(2),
                  createdBy: ME,
                  createdAt: ago(2),
              },
          ];
    const feedback = empty
        ? []
        : [
              {
                  id: "f1",
                  demoId: "demo1",
                  authorId: "c-charito",
                  authorName: "Charito Reyes",
                  body: "Love the pricing page. The hero image feels too dark.",
                  outcome: null,
                  outcomeId: null,
                  createdAt: ago(1),
              },
              {
                  id: "f2",
                  demoId: "demo1",
                  authorId: "c-paul",
                  authorName: "Paul Grant",
                  body: "Can we add a careers link to the footer?",
                  outcome: "change_request" as const,
                  outcomeId: "cr1",
                  createdAt: ago(1),
              },
          ];
    const names = new Map([...members.map((m) => [m.userId, m.name] as const), ...clients.map((c) => [c.userId, c.name] as const)]);
    const planItems = (empty ? [] : items).map((i) => ({
        ...i,
        status: i.id === "i-copy" ? "done" : "in_progress",
        ownerId: "u-arjun",
        review: null,
    })) as never;
    return {
        userId: ME,
        canManage: true,
        canWork: true,
        rule: "deliverables",
        aiAvailable: true,
        deliverables: QualityService.deliverables(planItems, "deliverables", defects, cases, runs, evidence, signOffs),
        items: empty ? [] : items,
        defects: defects.map((d) => ({
            ...d,
            ownerName: d.ownerId ? (names.get(d.ownerId) ?? null) : null,
            reporterName: d.reportedBy ? (names.get(d.reportedBy) ?? null) : null,
            itemTitle: items.find((i) => i.id === d.planItemId)?.title ?? null,
            moves: defectMoves(d, { userId: ME, isPm: true }),
        })),
        cases,
        runs,
        evidence: evidence.map((e) => ({ ...e, addedByName: names.get(e.addedBy) ?? null })),
        demos: demos.map((d) => ({
            ...d,
            itemTitle: items.find((i) => i.id === d.planItemId)?.title ?? null,
            feedback: feedback.filter((f) => f.demoId === d.id),
        })),
        signOffs: signOffs.map((s) => ({ ...s, responseByName: names.get(s.responseBy) ?? null })),
        members,
        clients,
        requirements: [],
    };
};

export const portalQualitySample = (): { demos: PortalDemo[]; defects: PortalDefect[] } => ({
    demos: [
        {
            id: "demo1",
            title: "Website walkthrough, round 2",
            link: "https://www.loom.com/share/example",
            fileName: null,
            hasFile: false,
            notes: "The new home page and pricing. Tell us what you'd change.",
            deliverable: "Marketing website",
            sharedAt: ago(2),
            feedback: [{ id: "f1", body: "Love the pricing page. The hero image feels too dark.", at: ago(1), by: "Charito Reyes", mine: true, outcome: null }],
        },
    ],
    defects: [
        {
            id: "d4",
            number: 4,
            title: "Checkout button does nothing on Android",
            severity: "critical",
            status: "new",
            reason: null,
            by: "Charito Reyes",
            mine: true,
            at: ago(0),
            demo: null,
        },
        {
            id: "d5",
            number: 5,
            title: "Logo looks stretched on the about page",
            severity: "low",
            status: "declined",
            reason: "This is the approved logo file; we'll swap it when you send the new one.",
            by: "Paul Grant",
            mine: false,
            at: ago(4),
            demo: "Website walkthrough, round 2",
        },
    ],
});
