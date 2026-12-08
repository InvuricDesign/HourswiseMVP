import type { WindowView } from "@/components/hourswise/governance/time-zones";
import { communicationWindow } from "@/server/domain/governance";
import type { ProjectMessage } from "@/server/ports";
import type { GovernanceView, StakeholdersView } from "@/server/services/governance-service";

/** Sample data for the governance and communication gallery (Spec D M13). Nothing here is saved or sent. */

const digests = {
    teamMembers: { mode: "daily" as const, day: "fri" as const },
    clientProjectMembers: { mode: "weekly" as const, day: "fri" as const },
    leadership: { mode: "weekly" as const, day: "fri" as const },
    clientExecutives: { mode: "off" as const, day: "fri" as const },
};

export const governanceSample = (canManage = true): GovernanceView => ({
    governance: {
        digests: { ...digests, clientExecutives: { mode: "weekly", day: "fri" } },
        escalationDays: 3,
        escalateTo: { mode: "executives", userIds: [] },
        paused: false,
        escalateOnlyBlocking: true,
        reminders: { beforeDays: 1, onDue: true, overdue: true },
        planChanges: "pm_decides",
        overridden: ["digests.clientExecutives"],
    },
    defaults: { digests, escalationDays: 3, escalateOnlyBlocking: true, reminders: { beforeDays: 1, onDue: true, overdue: true }, planChanges: "pm_decides" },
    planChangesOverride: null,
    canManage,
    kind: "client",
    clientExecutives: [{ userId: "c2", name: "Paul Grant" }],
    clientUsers: [
        { userId: "c1", name: "Charito Reyes" },
        { userId: "c2", name: "Paul Grant" },
    ],
    previewAs: [
        { audience: "teamMembers", userId: "u3", name: "Priya Nair" },
        { audience: "clientProjectMembers", userId: "c1", name: "Charito Reyes" },
        { audience: "clientExecutives", userId: "c2", name: "Paul Grant" },
        { audience: "leadership", userId: "l1", name: "Meera Iyer" },
    ],
});

export const stakeholdersSample = (empty = false): StakeholdersView => ({
    canManage: true,
    people: [
        { userId: "u1", name: "Asha Rao", email: "asha@invuric.co", side: "team", role: "PM", executive: false, approver: false, note: null },
        { userId: "u3", name: "Priya Nair", email: "priya@invuric.co", side: "team", role: "Team Member", executive: false, approver: false, note: null },
        { userId: "c1", name: "Charito Reyes", email: "charito@flick.io", side: "client", role: "Client", executive: false, approver: false, note: null },
        {
            userId: "c2",
            name: "Paul Grant",
            email: "paul@flick.io",
            side: "client",
            role: "Client Executive",
            executive: true,
            approver: true,
            note: "Signs off scope and budget",
        },
    ],
    contacts: empty
        ? []
        : [
              {
                  id: "s1",
                  projectId: "p",
                  name: "Ravi Menon",
                  email: "ravi@flick.io",
                  organisation: "Flick",
                  role: "Finance lead",
                  note: "Approves invoices",
                  timezone: "Europe/London",
              },
          ],
});

export const windowSample = (): WindowView => ({
    teamZone: "Asia/Kolkata",
    clientZone: "Europe/London",
    viewerZone: "Asia/Kolkata",
    hours: { start: "09:00", end: "18:00" },
    days: communicationWindow({
        today: "2026-12-09",
        viewerZone: "Asia/Kolkata",
        team: { zone: "Asia/Kolkata", hours: { start: "09:00", end: "18:00" }, workingDays: [0, 1, 2, 3, 4] },
        client: { zone: "Europe/London", hours: { start: "09:00", end: "18:00" }, workingDays: [0, 1, 2, 3, 4] },
    }),
});

export const messagesSample = (empty = false): ProjectMessage[] =>
    empty
        ? []
        : [
              {
                  id: "m1",
                  projectId: "p",
                  kind: "message",
                  purpose: "status_update",
                  subject: "Flick Connect: status update",
                  body: "Hi all,\n\nFlick Connect needs attention: designs signed off moved to 19 December.\nWaiting on: brand assets (Charito).\n\nThanks,\nAsha",
                  recipients: [
                      { userId: "c2", stakeholderId: null, name: "Paul Grant", email: "paul@flick.io", delivered: true },
                      { userId: "c1", stakeholderId: null, name: "Charito Reyes", email: "charito@flick.io", delivered: true },
                  ],
                  channel: "email",
                  delivery: "sent",
                  occurredOn: "2026-12-07",
                  aiDrafted: true,
                  logEntryId: null,
                  createdBy: "u1",
                  createdAt: "2026-12-07T10:00:00Z",
              },
              {
                  id: "m2",
                  projectId: "p",
                  kind: "meeting_invite",
                  purpose: "meeting",
                  subject: "Design review",
                  body: "2026-12-10T09:30:00.000Z for 60 minutes.",
                  recipients: [{ userId: "c2", stakeholderId: null, name: "Paul Grant", email: "paul@flick.io", delivered: true }],
                  channel: "email",
                  delivery: "sent",
                  occurredOn: "2026-12-10",
                  aiDrafted: false,
                  logEntryId: null,
                  createdBy: "u1",
                  createdAt: "2026-12-06T10:00:00Z",
              },
              {
                  id: "m3",
                  projectId: "p",
                  kind: "message",
                  purpose: "other",
                  subject: "Call with Paul about dates",
                  body: "Agreed to move the design review by a week.",
                  recipients: [{ userId: "c2", stakeholderId: null, name: "Paul Grant", email: "paul@flick.io" }],
                  channel: "outside",
                  delivery: "recorded",
                  occurredOn: "2026-12-04",
                  aiDrafted: false,
                  logEntryId: null,
                  createdBy: "u1",
                  createdAt: "2026-12-04T12:00:00Z",
              },
          ];
