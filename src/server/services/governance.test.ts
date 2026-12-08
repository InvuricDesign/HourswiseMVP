/**
 * Spec D Part 2: governance and communication (M13). The database side is checked in
 * supabase/checks/20261219090000_governance.sql.
 */
import type { GovernanceDefaults } from "../domain/company";
import {
    type DigestProject,
    calendarInvite,
    clientDigest,
    communicationWindow,
    digestDue,
    escalationMessage,
    escalationPrompt,
    executiveDigest,
    governanceChanges,
    leadershipDigest,
    meetingSlots,
    reminderDue,
    resolveGovernance,
    signatureOf,
    teamDigest,
} from "../domain/governance";
import { WorkCalendar } from "../domain/plan";
import type { DigestWorkspace } from "../ports";
import { ok } from "../result";
import { DigestJobs, DigestLinks, DigestSubscriptions, dueDigests } from "./digest-jobs";
import { GovernanceService, ruleDraft } from "./governance-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const defaults: GovernanceDefaults = {
    digests: {
        teamMembers: { mode: "daily", day: "fri" },
        clientProjectMembers: { mode: "weekly", day: "fri" },
        leadership: { mode: "weekly", day: "fri" },
        clientExecutives: { mode: "off", day: "fri" },
    },
    escalationDays: 3,
    escalateOnlyBlocking: true,
    reminders: { beforeDays: 1, onDue: true, overdue: true },
    planChanges: "pm_decides",
    budgetVisibility: "admins",
};

/* ------------------------------ M13.01 ------------------------------ */

let g = resolveGovernance({}, defaults, null);
assert(
    g.digests.teamMembers.mode === "daily" && g.digests.clientExecutives.mode === "off" && g.escalationDays === 3 && !g.paused && g.overridden.length === 0,
    "M13.01: a project starts from the workspace defaults",
);
g = resolveGovernance({ digests: { clientExecutives: { mode: "weekly", day: "mon" } }, escalationDays: 5, paused: true }, defaults, "change_request");
assert(
    g.digests.clientExecutives.mode === "weekly" &&
        g.digests.teamMembers.mode === "daily" &&
        g.escalationDays === 5 &&
        g.paused &&
        g.planChanges === "change_request",
    "M13.01: a project overrides only what it sets",
);
assert(resolveGovernance({ escalationDays: 99 }, defaults, null).escalationDays === 3, "an invalid stored value falls back to the workspace default");
const changes = governanceChanges(resolveGovernance({}, defaults, null), g);
assert(
    changes.some((c) => c.startsWith("Client Executives digest: Off to Weekly on Monday")) && changes.includes("Digests paused"),
    "M13.01: what changed is described for change history",
);

/* ------------------------------ M13.02 timing ------------------------------ */

const cal = new WorkCalendar([0, 1, 2, 3, 4], ["2026-12-25"]);
const at = (iso: string) => Date.parse(iso);
// Friday 11 Dec 2026, 16:05 in Kolkata (10:35 UTC).
assert(
    !!digestDue({ setting: { mode: "weekly", day: "fri" }, now: at("2026-12-11T10:35:00Z"), zone: "Asia/Kolkata", sendAt: "16:00", calendar: cal }),
    "M13.02: a weekly digest is due on the report day from 16:00 local time",
);
assert(
    !digestDue({ setting: { mode: "weekly", day: "fri" }, now: at("2026-12-11T10:00:00Z"), zone: "Asia/Kolkata", sendAt: "16:00", calendar: cal }),
    "and not before 16:00",
);
assert(
    !digestDue({ setting: { mode: "weekly", day: "fri" }, now: at("2026-12-10T10:35:00Z"), zone: "Asia/Kolkata", sendAt: "16:00", calendar: cal }),
    "and not on another day",
);
assert(
    digestDue({ setting: { mode: "daily", day: "fri" }, now: at("2026-12-08T04:00:00Z"), zone: "Asia/Kolkata", sendAt: "09:00", calendar: cal })?.period ===
        "2026-12-08",
    "a daily digest is due from the start of the working day, once per local date",
);
assert(
    !digestDue({ setting: { mode: "daily", day: "fri" }, now: at("2026-12-25T06:00:00Z"), zone: "Asia/Kolkata", sendAt: "09:00", calendar: cal }),
    "no daily digest on a holiday",
);
assert(!digestDue({ setting: { mode: "off", day: "fri" }, now: at("2026-12-11T12:00:00Z"), zone: null, sendAt: "09:00", calendar: cal }), "Off sends nothing");

/* ------------------------------ M13.02 content ------------------------------ */

const TODAY = "2026-12-11";
const project = (over: Partial<DigestProject> = {}): DigestProject => ({
    id: "p1",
    name: "Flick Connect",
    kind: "client",
    clientOrgId: "org1",
    health: { level: "at_risk", reasons: ["Internal: designer away", "Planned complete is 12 points ahead of actual"] },
    client: { label: "Needs attention", planned: 50, actual: 38 },
    milestones: [
        { id: "m1", title: "Designs signed off", date: "2026-12-19" },
        { id: "m2", title: "Launch", date: "2027-01-30" },
    ],
    tasks: [
        { id: "t1", title: "Build login", ownerId: "priya", endDate: "2026-12-09", status: "in_progress", type: "task" },
        { id: "t2", title: "Write tests", ownerId: "priya", endDate: TODAY, status: "not_started", type: "task" },
        { id: "t3", title: "Later work", ownerId: "priya", endDate: "2026-12-30", status: "not_started", type: "task" },
        { id: "t4", title: "Done work", ownerId: "priya", endDate: "2026-12-01", status: "done", type: "task" },
    ],
    blockers: [{ id: "b1", title: "Waiting for API keys", linkedItemIds: ["t1"], red: true }],
    clientActions: [
        { id: "a1", title: "Brand assets", ownerId: "charito", ownerName: "Charito", dueDate: "2026-12-04", status: "open", daysOverdue: 5, blocking: true },
        { id: "a2", title: "Test accounts", ownerId: "charito", ownerName: "Charito", dueDate: "2026-12-15", status: "open", daysOverdue: 0, blocking: false },
    ],
    escalation: { days: 3, onlyBlocking: true },
    changes: [{ id: "c1", code: "CR-02", title: "Apple Pay", status: "applied", clientVisible: true, at: "2026-12-10T10:00:00Z", itemIds: ["t2"] }],
    escalations: [{ title: "Brand assets overdue", at: "2026-12-09T10:00:00Z", to: "Paul" }],
    daySummary: "AI: two tasks moved",
    ...over,
});

const team = teamDigest({ userId: "priya", today: TODAY, projects: [project()], checkInToday: true, workspaceName: "Invuric" });
const lines = team.sections[0].lines.map((l) => l.text);
assert(lines[0].startsWith("Overdue since") && lines[1] === "Due today: Write tests", "M13.02 team: overdue first, then due today");
assert(!lines.some((l) => l.includes("Later work") || l.includes("Done work")), "only work due today or overdue");
assert(lines.some((l) => l === "Blocked: Waiting for API keys") && lines.some((l) => l.includes("CR-02")), "blockers on my work and changes affecting me");
assert(team.intro.includes("check-in"), "today's check-in is mentioned");
assert(
    teamDigest({ userId: "nobody", today: TODAY, projects: [project()], checkInToday: true, workspaceName: "Invuric" }).empty,
    "M13.02 rule: nothing for me means no digest, check-in or not",
);

const client = clientDigest({ userId: "charito", today: TODAY, project: project(), vendorName: "Invuric" });
assert(
    client.sections[0].heading === "Waiting on you" && client.sections[0].lines[0].text.startsWith("Brand assets: overdue, was due 4 Dec"),
    "M13.02 AC: Charito's overdue upload is listed first with its due date",
);
assert(
    !JSON.stringify(client).includes("Internal") && !JSON.stringify(client).includes("AI:"),
    "M13.02 rule: client digests carry no internal reasons and no AI text",
);
assert(
    client.sections.some((s) => s.lines.some((l) => l.text === "Designs signed off: 19 Dec")) && !JSON.stringify(client).includes("Launch"),
    "milestones in the next 2 weeks only",
);
const quiet = clientDigest({ userId: "someone", today: TODAY, project: project({ milestones: [], changes: [] }), vendorName: "Invuric" });
assert(quiet.empty, "M13.02 AC: a week with nothing new for the client sends no client digest");
assert(
    clientDigest({ userId: "charito", today: TODAY, project: project(), vendorName: "Invuric" }).signature === client.signature,
    "the same facts give the same signature (so a repeat is skipped)",
);

const leaders = leadershipDigest({
    today: TODAY,
    projects: [project({ id: "p2", name: "Lew", health: { level: "on_track", reasons: [] }, blockers: [], escalations: [] }), project()],
    workspaceName: "Invuric",
});
assert(
    leaders.sections[0].heading === "Flick Connect: At risk" &&
        leaders.sections[0].lines.some((l) => l.text === "Red blocker: Waiting for API keys") &&
        leaders.sections[0].lines.some((l) => l.text.startsWith("Escalated to Paul")),
    "M13.02 leadership: health and reasons, red items and escalations, worst first",
);
const exec = executiveDigest({ today: TODAY, projects: [project()], vendorName: "Invuric" });
assert(
    exec.sections[0].lines[0].text === "Needs attention; next: Designs signed off, 19 Dec; holding up the work: Charito (1)",
    "M13.02 executive: one line per project, naming who holds up the work",
);
const notBlocking = executiveDigest({
    today: TODAY,
    projects: [project({ clientActions: project().clientActions.map((a) => ({ ...a, blocking: false })) })],
    vendorName: "Invuric",
});
assert(
    !notBlocking.sections[0].lines[0].text.includes("Charito"),
    "Ankit 8 Dec: an overdue item that isn't holding up work stays between the PM and the owner",
);
const early = executiveDigest({ today: TODAY, projects: [project({ escalation: { days: 6, onlyBlocking: true } })], vendorName: "Invuric" });
assert(!early.sections[0].lines[0].text.includes("Charito"), "and executives hear nothing before the project's escalation threshold");
assert(signatureOf({ a: 1 }) !== signatureOf({ a: 2 }), "different facts give different signatures");

/* ------------------------------ M13.03 escalation ------------------------------ */

const item = { id: "x", dueDate: "2026-12-03", status: "open", escalatedAt: null, round: 0 };
assert(escalationPrompt(item, "2026-12-08", cal, 3)?.daysOverdue === 3, "M13.03 AC: 3 working days overdue with a threshold of 3 prompts the PM");
assert(!escalationPrompt(item, "2026-12-07", cal, 3), "2 working days overdue does not");
const holidays = new WorkCalendar([0, 1, 2, 3, 4], ["2026-12-07"]);
assert(!escalationPrompt(item, "2026-12-08", holidays, 3), "M13.03 AC: the client's holiday is skipped when counting overdue days");
const first = escalationPrompt(item, "2026-12-08", cal, 3)!;
assert(
    escalationPrompt(item, "2026-12-09", cal, 3)!.key === first.key && escalationPrompt(item, "2026-12-10", cal, 3)!.key !== first.key,
    "M13.03 rule: a dismissed prompt returns after 2 working days if still overdue",
);
const sent = { ...item, escalatedAt: "2026-12-08T10:00:00Z", round: 1 };
assert(!escalationPrompt(sent, "2026-12-09", cal, 3), "after an escalation, no prompt for 2 working days");
const again = escalationPrompt(sent, "2026-12-10", cal, 3);
assert(again?.round === 2 && again.key.includes(":r2:"), "M13.03 rule: then it can be escalated again as a second round");
assert(!escalationPrompt({ ...item, status: "waiting" }, "2026-12-10", cal, 3), "nothing to escalate once the client has answered");
const message = escalationMessage({
    kind: "client",
    to: ["Paul"],
    ownerName: "Charito",
    title: "brand assets",
    daysOverdue: 4,
    blocks: "Design",
    projectName: "Flick Connect",
    pmName: "Asha",
    round: 2,
});
assert(
    message.startsWith("Hi Paul,") &&
        message.includes("second escalation") &&
        message.includes("4 working days overdue") &&
        message.includes("holding up Design"),
    "M13.03: the template names the item, owner, days, blocked work and the round",
);

/* ------------------------------ Client reminders (Ankit, 8 Dec 2026) ------------------------------ */

const rules = { beforeDays: 1, onDue: true, overdue: true };
const none = new Set<"before" | "due" | "overdue">();
const open = { dueDate: "2026-12-14", status: "open" };
assert(reminderDue(open, "2026-12-11", cal, rules, none) === "before", "a reminder the working day before (Friday for a Monday due date)");
assert(reminderDue(open, "2026-12-10", cal, rules, none) === null, "not earlier than asked");
assert(reminderDue(open, "2026-12-14", cal, rules, none) === "due", "a reminder on the due date");
assert(
    reminderDue(open, "2026-12-15", cal, rules, none) === "overdue" && reminderDue(open, "2026-12-16", cal, rules, none) === null,
    "one overdue reminder on the first working day after, then escalation takes over",
);
assert(reminderDue(open, "2026-12-14", cal, rules, new Set(["due"])) === null, "each reminder goes once");
assert(reminderDue(open, "2026-12-11", cal, { beforeDays: 0, onDue: false, overdue: false }, none) === null, "reminders can be turned off");
assert(reminderDue({ ...open, status: "waiting" }, "2026-12-14", cal, rules, none) === null, "no reminder once the client has answered");
assert(reminderDue({ dueDate: "2026-12-26", status: "open" }, "2026-12-25", cal, rules, none) === null, "no reminders on a holiday");

/* ------------------------------ M13.06 meeting slots ------------------------------ */

const attendees = [
    {
        id: "a",
        name: "Asha",
        zone: "Asia/Kolkata",
        workingDays: [0, 1, 2, 3, 4],
        hours: { start: "09:00", end: "18:00" },
        holidays: [],
        away: new Set<string>(),
    },
    {
        id: "p",
        name: "Paul",
        zone: "Europe/London",
        workingDays: [0, 1, 2, 3, 4],
        hours: { start: "09:00", end: "18:00" },
        holidays: [],
        away: new Set<string>(),
    },
];
const slots = meetingSlots({ attendees, minutes: 60, from: "2026-12-14", to: "2026-12-18", now: at("2026-12-11T00:00:00Z") });
assert(slots.length === 5, "M13.06: up to 5 suggestions");
assert(
    slots.every((s) => {
        const ist = new Date(s.start + 330 * 60_000).getUTCHours() * 60 + new Date(s.start + 330 * 60_000).getUTCMinutes();
        const uk = new Date(s.start).getUTCHours() * 60 + new Date(s.start).getUTCMinutes();
        return ist >= 9 * 60 && ist + 60 <= 18 * 60 && uk >= 9 * 60 && uk + 60 <= 18 * 60;
    }),
    "every slot is inside both people's working hours (Kolkata and London)",
);
assert(slots[0].score >= slots[slots.length - 1].score, "best overlap first");
const away = meetingSlots({
    attendees: [attendees[0], { ...attendees[1], away: new Set(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"]) }],
    minutes: 60,
    from: "2026-12-14",
    to: "2026-12-18",
    now: 0,
});
assert(
    away.every((s) => new Date(s.start).toISOString().startsWith("2026-12-18")),
    "M13.06: leave is avoided",
);
assert(
    meetingSlots({
        attendees: [
            { ...attendees[0], hours: { start: "09:00", end: "10:00" } },
            { ...attendees[1], hours: { start: "09:00", end: "10:00" } },
        ],
        minutes: 30,
        from: "2026-12-14",
        to: "2026-12-18",
        now: 0,
    }).length === 0,
    "no overlap, no slots",
);
const ics = calendarInvite({
    uid: "u1",
    start: at("2026-12-14T09:30:00Z"),
    end: at("2026-12-14T10:30:00Z"),
    title: "Design review, round 2",
    description: "Agenda",
    organizer: { name: "Asha", email: "asha@x.io" },
    attendees: [{ name: "Paul", email: "paul@y.io" }],
    now: 0,
});
assert(
    ics.includes("BEGIN:VEVENT") &&
        ics.includes("DTSTART:20261214T093000Z") &&
        ics.includes("SUMMARY:Design review\\, round 2") &&
        ics.includes("mailto:paul@y.io"),
    "M13.06: a standard calendar invite",
);

/* ------------------------------ M13.07 window ------------------------------ */

const w = communicationWindow({
    today: "2026-12-09",
    viewerZone: "Asia/Kolkata",
    team: { zone: "Asia/Kolkata", hours: { start: "09:00", end: "18:00" }, workingDays: [0, 1, 2, 3, 4] },
    client: { zone: "Europe/London", hours: { start: "09:00", end: "18:00" }, workingDays: [0, 1, 2, 3, 4] },
});
assert(w.length === 5 && w[0].day === "2026-12-07", "M13.07: one strip per working day of this week");
assert(w[0].overlap?.[0] === 14 * 60 + 30 && w[0].overlap?.[1] === 18 * 60, "Kolkata team and London client overlap 14:30 to 18:00 Kolkata time");

/* ------------------------------ Digest job ------------------------------ */

(async () => {
    const ws = (over: Partial<DigestWorkspace> = {}): DigestWorkspace => ({
        company: { id: "c1", name: "Invuric", timezone: "Asia/Kolkata", settings: { governance: defaults } },
        members: [
            { userId: "priya", name: "Priya", email: "priya@x.io", role: "member", timezone: null, workingDays: null },
            { userId: "meera", name: "Meera", email: "meera@x.io", role: "leadership", timezone: null, workingDays: null },
        ],
        projectMembers: [
            { projectId: "p1", userId: "priya", role: "member" },
            { projectId: "p1", userId: "charito", role: "client" },
        ],
        clientUsers: [
            { userId: "charito", name: "Charito", email: "charito@y.io", clientOrgId: "org1", executive: false },
            { userId: "paul", name: "Paul", email: "paul@y.io", clientOrgId: "org1", executive: true },
        ],
        projects: [
            {
                id: "p1",
                name: "Flick Connect",
                kind: "client",
                clientOrgId: "org1",
                clientTimezone: "Asia/Kolkata",
                governance: {},
                planChanges: null,
                healthSettings: {},
                startDate: null,
                endDate: null,
                statusHidden: false,
            },
        ],
        unsubscribed: new Set(),
        checkIns: new Map(),
        leaveDays: new Map(),
        ...over,
    });
    // Friday 11 Dec 2026 at 16:10 in Kolkata.
    const friday = at("2026-12-11T10:40:00Z");
    let due = dueDigests(ws(), friday);
    assert(
        due.some((d) => d.userId === "priya" && d.audience === "teamMembers") &&
            due.some((d) => d.userId === "charito" && d.audience === "clientProjectMembers" && d.scope === "p1") &&
            due.some((d) => d.userId === "meera" && d.audience === "leadership"),
        "M13.02: on the report day the team, client and leadership digests are due",
    );
    assert(!due.some((d) => d.userId === "paul"), "Client Executive digests are off by default");
    due = dueDigests(ws({ projects: [{ ...ws().projects[0], governance: { digests: { clientExecutives: { mode: "weekly", day: "fri" } } } }] }), friday);
    assert(
        due.some((d) => d.userId === "paul" && d.audience === "clientExecutives"),
        "M13.01 AC: Client Executives set to Weekly on a project get its digest on the report day",
    );
    assert(!dueDigests(ws({ projects: [{ ...ws().projects[0], governance: { paused: true } }] }), friday).length, "paused digests send nothing");
    assert(!dueDigests(ws({ unsubscribed: new Set(["priya"]) }), friday).some((d) => d.userId === "priya"), "an unsubscribed person gets no digest");
    assert(
        !dueDigests(ws({ leaveDays: new Map([["priya", new Set(["2026-12-11"])]]) }), friday).some((d) => d.userId === "priya"),
        "no team digest on a day of leave",
    );
    assert(!dueDigests(ws(), at("2026-12-10T10:40:00Z")).some((d) => d.audience === "clientProjectMembers"), "no weekly digest on other days");

    const claims: { id: string; kind: "before" | "due" | "overdue" }[] = [];
    const runs: { userId: string; audience: string; scope: string; period: string; signature: string; sent: boolean }[] = [];
    const queued: { toEmail: string; subject: string; html: string }[] = [];
    const system = {
        available: true,
        workspaces: async () => [ws()],
        lastRuns: async () => {
            const m = new Map<string, { period: string; signature: string; sent: boolean }>();
            for (const r of runs)
                m.set(`${r.userId}|${r.audience}|${r.scope}`, {
                    period: r.period,
                    signature: r.sent ? r.signature : (m.get(`${r.userId}|${r.audience}|${r.scope}`)?.signature ?? ""),
                    sent: r.sent || !!m.get(`${r.userId}|${r.audience}|${r.scope}`)?.sent,
                });
            return m;
        },
        saveRun: async (_c: string, r: (typeof runs)[number]) => {
            if (runs.some((x) => x.userId === r.userId && x.audience === r.audience && x.scope === r.scope && x.period === r.period)) return false;
            runs.push(r);
            return true;
        },
        unsubscribe: async () => true,
        resubscribe: async () => true,
        openClientActions: async () => [
            { id: "r1", projectId: "p1", title: "Test accounts", ownerId: "charito", dueDate: "2026-12-14", status: "open" },
            { id: "r2", projectId: "p1", title: "Someone else's", ownerId: "nobody", dueDate: "2026-12-14", status: "open" },
        ],
        remindersSent: async () => new Map(claims.map((c) => [c.id, new Set([c.kind])])),
        claimReminder: async (_c: string, id: string, kind: "before" | "due" | "overdue") => {
            if (claims.some((c) => c.id === id && c.kind === kind)) return false;
            claims.push({ id, kind });
            return true;
        },
    };
    const p = project();
    const facts = {
        plans: {
            loadMany: async () =>
                new Map([
                    [
                        "p1",
                        {
                            items: p.tasks.map((t) => ({
                                ...t,
                                parentId: null,
                                description: null,
                                startDate: t.endDate,
                                effortHours: null,
                                percent: null,
                                priority: null,
                                sortOrder: 0,
                                review: null,
                                requirementIds: [],
                            })) as never,
                            dependencies: [],
                        },
                    ],
                ]),
        },
        health: {
            forProjects: async () =>
                new Map([["p1", { level: "at_risk", reasons: [{ text: "Internal: designer away" }], progress: { planned: 50, actual: 38 } } as never]]),
        },
        risks: { openBlockers: async () => new Map() },
        actions: {
            clientActions: async () => [
                { id: "a1", projectId: "p1", title: "Brand assets", ownerId: "charito", ownerName: null, dueDate: "2026-12-04", status: "open" } as never,
            ],
        },
        repo: {
            changeFacts: async () => [],
            escalations: async () => [],
            clientStatuses: async () => new Map(),
            daySummaries: async () => new Map(),
            names: async () => new Map([["charito", { name: "Charito", email: "charito@y.io" }]]),
            clientHolidays: async () => new Map(),
        },
    };
    const queue = {
        durable: true,
        queue: async (_c: string | null, e: { toEmail: string; subject: string; html: string }) => (queued.push(e), ok({} as never)),
        mark: async () => undefined,
        due: async () => [],
    };
    const links = new DigestLinks("secret");
    const job = new DigestJobs(system, facts as never, queue as never, links, "https://app.hourswise.io", () => friday);
    const report = await job.run();
    const toCharito = queued.find((q) => q.toEmail === "charito@y.io");
    assert(
        report.ran && !!toCharito && toCharito.html.includes("Brand assets: overdue, was due 4 Dec"),
        "M13.02 AC: the client's weekly digest is queued with the overdue upload first",
    );
    assert(
        !toCharito!.html.includes("Internal") && toCharito!.html.includes("/digests/unsubscribe/"),
        "it has no internal reasons and carries an unsubscribe link",
    );
    assert(
        queued.some((q) => q.toEmail === "charito@y.io" && q.subject === "Reminder: Test accounts is due Monday 14 December"),
        "Ankit 8 Dec: Charito gets a reminder the working day before her action is due",
    );
    assert(claims.length === 1, "only the owner is reminded, once");
    const before = queued.length;
    await job.run();
    assert(queued.length === before, "the same period is never sent twice");
    const nextWeek = new DigestJobs(system, facts as never, queue as never, links, "https://app.hourswise.io", () => friday + 7 * 86_400_000);
    await nextWeek.run();
    assert(!queued.slice(before).some((q) => q.toEmail === "charito@y.io"), "M13.02 rule: with nothing new the next week, no client digest is sent");
    assert(
        runs.some((r) => r.userId === "charito" && r.period === "2026-12-18" && !r.sent),
        "the skipped week is recorded",
    );

    const token = links.path("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222").split("/").pop()!;
    assert(
        !!links.verify(token) && !links.verify(token.replace(/.$/, "x")) && !new DigestLinks("other").verify(token),
        "unsubscribe links are signed and can't be forged",
    );
    const subs = new DigestSubscriptions(links, system);
    assert((await subs.set(token, false)).ok && !(await subs.set("nope", false)).ok, "the unsubscribe link works only when it is genuine");

    /* ------------------------------ GovernanceService ------------------------------ */

    const notified: { type: string; recipients: string[]; link: string }[] = [];
    const escalations: Record<string, unknown>[] = [];
    const mails: { to: string; replyTo: string | null; attachments?: unknown[] }[] = [];
    const messages: Record<string, unknown>[] = [];
    let isPm = true;
    let leadership = [{ userId: "meera", name: "Meera Iyer", email: "meera@x.io" }];
    const repo = {
        governance: async () => ({ stored: {}, planChanges: null, companyId: "c1" }),
        setGovernance: async () => ok(null),
        escalations: async () => [],
        addEscalation: async (_c: string, e: Record<string, unknown>) => (escalations.push(e), ok({ id: "e1" })),
        stakeholders: async () => [
            {
                id: "s1",
                projectId: "p1",
                name: "Ravi (finance)",
                email: "ravi@y.io",
                organisation: "Flick",
                role: "Finance",
                note: "Signs off budget",
                timezone: "Europe/London",
            },
        ],
        notes: async () => new Map([["paul", "Signs off scope"]]),
        setNote: async () => ok(null),
        messages: async () => [],
        addMessage: async (_c: string, m: Record<string, unknown>) => (messages.push(m), ok({ id: "m1" })),
        leadership: async () => leadership,
        clientHolidays: async () => new Map([["p1", ["2026-12-07"]]]),
        changeFacts: async () => [],
        clientStatuses: async () => new Map(),
        daySummaries: async () => new Map(),
        names: async () => new Map([["paul", { name: "Paul Grant", email: "paul@y.io" }]]),
    };
    const team = {
        team: async () => ({
            canManage: true,
            candidates: [],
            members: [
                {
                    userId: "asha",
                    name: "Asha",
                    email: "asha@x.io",
                    role: "pm" as const,
                    clientRole: null,
                    approver: false,
                    membershipId: null,
                    active: true,
                    canEditPlan: true,
                },
                {
                    userId: "priya",
                    name: "Priya",
                    email: "priya@x.io",
                    role: "member" as const,
                    clientRole: null,
                    approver: false,
                    membershipId: null,
                    active: true,
                    canEditPlan: false,
                },
                {
                    userId: "charito",
                    name: "Charito Reyes",
                    email: "charito@y.io",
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
    const portal = {
        people: async () => [
            { userId: "charito", name: "Charito Reyes", role: "project_member" as const, approver: false, awayFrom: null, awayUntil: null, backup: null },
            { userId: "paul", name: "Paul Grant", role: "executive" as const, approver: true, awayFrom: null, awayUntil: null, backup: null },
        ],
    };
    const projectRecord = {
        id: "p1",
        name: "Flick Connect",
        companyId: "c1",
        kind: "client" as const,
        clientOrgId: "org1",
        clientTimezone: "Europe/London",
        startDate: null,
        endDate: null,
        healthSettings: {},
        clientStatusHidden: false,
        archivedAt: null,
        planChanges: null,
    };
    const svc = new GovernanceService(
        repo as never,
        { ...facts, repo } as never,
        { findById: async () => projectRecord },
        { canApprove: async () => isPm },
        {
            action: async () =>
                ({
                    id: "a1",
                    projectId: "p1",
                    title: "brand assets",
                    ownerId: "charito",
                    ownerName: null,
                    dueDate: "2026-12-02",
                    status: "open",
                    riskId: "r1",
                    escalationRound: 0,
                }) as never,
        },
        {
            find: async () => ({
                id: "r1",
                projectId: "p1",
                title: "Design the onboarding screens",
                ownerId: "priya",
                openedAt: "2026-12-01",
                status: "open",
                type: "blocker",
            }),
        },
        team,
        portal,
        { notify: async (_s: unknown, e: { type: string; recipients: string[]; link: string }) => void notified.push(e) },
        { recordPatch: async () => undefined, recordEvent: async () => undefined },
        { kind: "provider", send: async (e: { to: string; replyTo: string | null; attachments?: unknown[] }) => (mails.push(e), ok({ providerId: "x" })) },
        { status: async () => ({ available: false }), askText: async () => ({ ok: false, reason: "disabled", message: "AI is off." }) } as never,
        { addEntry: async () => ok({ id: "log1" }) },
        () => at("2026-12-08T06:00:00Z"),
    );
    const ctx = {
        user: { id: "asha", email: "asha@x.io", fullName: "Asha Rao", emailVerified: true },
        company: { id: "c1", name: "Invuric", settings: { governance: defaults }, timezone: "Asia/Kolkata" },
    } as never;

    const draft = await svc.escalationDraft(ctx, { actionId: "a1" });
    assert(
        draft.ok && draft.data.preselected.join() === "paul" && draft.data.daysOverdue === 3,
        "M13.03: Escalate preselects the Client Executives and counts the client's holidays",
    );
    assert(
        draft.ok && draft.data.message.startsWith("Hi Paul,") && draft.data.message.includes("Design the onboarding screens"),
        "the message names who it is for and what it blocks",
    );
    isPm = false;
    assert(!(await svc.escalate(ctx, { actionId: "a1", recipients: ["paul"], message: "x" })).ok, "only the PM escalates");
    isPm = true;
    assert(!(await svc.escalate(ctx, { actionId: "a1", recipients: ["priya"], message: "x" })).ok, "an escalation goes to client users of the project only");
    const esc = await svc.escalate(ctx, { actionId: "a1", recipients: ["paul"], message: "Hi Paul, please help." });
    assert(
        esc.ok && escalations[0].round === 1 && (escalations[0].recipients as string[])[0] === "paul",
        "M13.03: the escalation is recorded on the client action",
    );
    assert(
        notified.at(-1)?.type === "escalation" && notified.at(-1)?.recipients[0] === "paul" && notified.at(-1)!.link.startsWith("/portal/projects/p1"),
        "M13.03 AC: Paul gets an email and a portal item",
    );
    const internal = await svc.escalationDraft(ctx, { riskId: "r1" });
    assert(
        internal.ok && internal.data.kind === "internal" && internal.data.choices[0].userId === "meera",
        "M13.03 decision: a blocker inside the team escalates to Internal Leadership",
    );
    leadership = [];
    assert(!(await svc.escalationDraft(ctx, { riskId: "r1" })).ok, "without Internal Leadership there is no one to escalate to, and the PM is told");

    const view = await svc.view((ctx as { company: never }).company, "p1");
    assert(
        view?.clientExecutives[0]?.userId === "paul" && view.previewAs.some((p) => p.audience === "clientProjectMembers" && p.userId === "charito"),
        "M13.01: Preview digest can show any recipient",
    );
    const shown = await svc.preview((ctx as { company: never }).company, "p1", "clientProjectMembers", "charito");
    assert(shown.ok && shown.data.html.includes("Brand assets"), "Preview digest shows exactly what they would receive");

    const stake = await svc.stakeholders("p1");
    assert(
        stake.people.some((p) => p.userId === "paul" && p.executive && p.note === "Signs off scope") && stake.contacts[0].name === "Ravi (finance)",
        "M13.04: members, client users and contacts without a login, with decision notes",
    );

    const draftMsg = await svc.draft(ctx, "p1", { purpose: "status_update", tone: "friendly", toClient: true, useAi: true });
    assert(
        draftMsg.ok && !draftMsg.data.ai && !!draftMsg.data.note && !draftMsg.data.body.includes("Internal"),
        "M13.05: with AI off the rule draft is offered, and a client draft has no internal reasons",
    );
    const sentMsg = await svc.send(ctx, "p1", {
        purpose: "status_update",
        subject: "Update",
        body: "Hello",
        recipients: [{ userId: null, stakeholderId: "33333333-3333-4333-8333-333333333333", name: "Ravi", email: "ravi@y.io" }],
        channel: "email",
    });
    assert(
        sentMsg.ok && mails.at(-1)?.to === "ravi@y.io" && mails.at(-1)?.replyTo === "asha@x.io" && messages.at(-1)?.delivery === "sent",
        "M13.05: sent from Hourswise, replies go to the PM, kept in the log",
    );
    const logged = await svc.send(ctx, "p1", {
        purpose: "other",
        subject: "Call",
        body: "Agreed dates on a call",
        recipients: [],
        channel: "outside",
        occurredOn: "2026-12-07",
    });
    assert(
        logged.ok && messages.at(-1)?.delivery === "recorded" && messages.at(-1)?.occurredOn === "2026-12-07",
        "M13.05: a message sent elsewhere is logged with its date",
    );

    const found = await svc.slots(ctx, "p1", { userIds: ["asha", "charito"], stakeholderIds: ["s1"], minutes: 30, from: "2026-12-09", to: "2026-12-11" });
    assert(found.ok && found.data.slots.length > 0 && found.data.names.length === 3, "M13.06: times for team, client users and contacts");
    const inv = await svc.invite(ctx, "p1", {
        userIds: ["asha", "charito"],
        stakeholderIds: ["s1"],
        start: found.ok ? found.data.slots[0].start : 0,
        minutes: 30,
        title: "Design review",
        agenda: "Screens",
    });
    assert(
        inv.ok && inv.data.sent === 3 && mails.slice(-3).every((m) => (m.attachments ?? []).length === 1) && inv.data.logEntryId === "log1",
        "M13.06: everyone gets a calendar invite and the meeting is logged",
    );

    const win = await svc.window((ctx as { company: never }).company, "p1", "Asia/Kolkata");
    assert(!!win?.days.some((d) => d.overlap), "M13.07: the window uses the workspace hours in the client's time zone");

    assert(
        !ruleDraft(project(), "status_update", "formal", true, "Asha", TODAY).body.includes("Internal") &&
            ruleDraft(project(), "status_update", "formal", false, "Asha", TODAY).body.includes("Internal"),
        "the team draft may use internal reasons; the client draft never does",
    );

    console.log(failed ? `${failed} governance check(s) failed` : "all governance checks passed");
})();
