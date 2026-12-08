import {
    type FeedEntry,
    arrangeFeed,
    checkAnswer,
    checkInAnswerSchema,
    checkInSettingsFor,
    dueCheckIns,
    endOfNextWorkingDay,
    localClock,
    missedNow,
    missedTwiceInARow,
    openForAnswers,
    reminderDue,
    staleFlags,
    summaryLines,
    zonedInstant,
} from "../domain/check-in";
import { DEFAULT_CHECK_IN_QUESTIONS } from "../domain/company";
import { WorkCalendar } from "../domain/plan";
import type { CheckInPart, CheckInRow, CheckInSystemRepository, CheckInWorkspace } from "../ports";
import { fail, ok } from "../result";
import { CheckInJobs, CheckInLinks, CheckInService, missedTwice } from "./check-in-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const PM = "33333333-3333-4333-8333-333333333333";
const P1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const P2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const T1 = "c1111111-1111-4111-8111-111111111111";
const T2 = "c2222222-2222-4222-8222-222222222222";
const T3 = "c3333333-3333-4333-8333-333333333333";

const defaults = {
    enabled: true,
    sendTime: "10:00",
    days: ["mon", "tue", "wed", "thu", "fri"] as ("mon" | "tue" | "wed" | "thu" | "fri")[],
    reminderHours: 3,
    questions: DEFAULT_CHECK_IN_QUESTIONS,
};
const projects = [
    {
        id: P1,
        name: "Website",
        settings: null,
        members: [
            { userId: U1, role: "member" as const },
            { userId: PM, role: "pm" as const },
        ],
    },
    {
        id: P2,
        name: "App",
        settings: null,
        members: [
            { userId: U1, role: "member" as const },
            { userId: U2, role: "member" as const },
        ],
    },
];
const tasks = [
    { id: T1, projectId: P1, ownerId: U1, title: "Homepage", type: "task", status: "in_progress", endDate: "2027-01-20" },
    { id: T2, projectId: P2, ownerId: U1, title: "Login", type: "task", status: "not_started", endDate: "2027-01-05" },
    { id: T3, projectId: P2, ownerId: U1, title: "Later work", type: "task", status: "not_started", endDate: "2027-03-01" },
];
// Monday 4 January 2027, 10:30 in Kolkata (05:00 UTC).
const mondayKolkata = Date.parse("2027-01-04T05:00:00Z");
const plan = (over: Partial<Parameters<typeof dueCheckIns>[0]> = {}) =>
    dueCheckIns({
        now: mondayKolkata,
        defaults,
        workingHours: { start: "09:00", end: "18:00" },
        workspaceDays: [0, 1, 2, 3, 4],
        holidays: [],
        companyZone: "Asia/Kolkata",
        people: [
            { userId: U1, timeZone: null, workingDays: null },
            { userId: U2, timeZone: null, workingDays: null },
            { userId: PM, timeZone: null, workingDays: null },
        ],
        projects,
        tasks,
        leave: [],
        existing: new Map(),
        ...over,
    });

/* ------------------------------ Time zones ------------------------------ */
assert(
    localClock(mondayKolkata, "Asia/Kolkata").day === "2027-01-04" && localClock(mondayKolkata, "Asia/Kolkata").minutes === 10 * 60 + 30,
    "local clock in Kolkata",
);
assert(zonedInstant("2027-01-04", "10:00", "Asia/Kolkata") === Date.parse("2027-01-04T04:30:00Z"), "10:00 in Kolkata is 04:30 UTC");
assert(zonedInstant("2027-07-05", "10:00", "America/New_York") === Date.parse("2027-07-05T14:00:00Z"), "daylight saving time is respected (New York in July)");
assert(zonedInstant("2027-01-04", "10:00", "America/New_York") === Date.parse("2027-01-04T15:00:00Z"), "New York in January");

/* ------------------------------ M08.02 who and when ------------------------------ */
{
    const due = plan();
    const u1 = due.find((d) => d.userId === U1);
    assert(!!u1 && u1.projects.length === 2, "M08.02 AC: a person on two projects gets ONE check-in listing both projects");
    assert(
        !!u1 && u1.projects.find((p) => p.projectId === P1)!.taskIds.join() === T1 && u1.projects.find((p) => p.projectId === P2)!.taskIds.join() === T2,
        "M08.03: lists tasks in progress, due within 3 working days or overdue; not later work",
    );
    assert(due.length === 2 && !due.some((d) => d.userId === PM), "PMs get none for projects they manage unless they own tasks there");
    assert(due.find((d) => d.userId === U2)!.projects[0].taskIds.length === 0, "a Team Member without tasks still gets the questions");
    assert(plan({ now: Date.parse("2027-01-04T04:00:00Z") }).length === 0, "nothing before the person's send time");
    assert(plan({ people: [{ userId: U1, timeZone: "America/New_York", workingDays: null }] }).length === 0, "send time is in each person's own time zone");
    const leave = [{ id: "l1", userId: U1, fromDate: "2027-01-04", toDate: "2027-01-05", halfDay: false, kind: "leave" as const, note: null, createdBy: null }];
    assert(!plan({ leave }).some((d) => d.userId === U1), "M08.02 AC: a person on leave today gets no check-in");
    assert(
        plan({ leave: [{ ...leave[0], toDate: "2027-01-04", halfDay: true }] }).some((d) => d.userId === U1),
        "a half day of leave still gets the check-in",
    );
    assert(plan({ holidays: ["2027-01-04"] }).length === 0, "holidays are skipped");
    assert(plan({ now: Date.parse("2027-01-09T05:00:00Z") }).length === 0, "weekends are skipped");
    assert(!plan({ people: [{ userId: U1, timeZone: null, workingDays: [1, 2, 3, 4] }] }).some((d) => d.userId === U1), "a person's own working days count");
    assert(
        plan({ existing: new Map([[U1, new Set(["2027-01-04"])]]) }).every((d) => d.userId !== U1),
        "one per person per day",
    );
    assert(
        plan({ projects: [{ ...projects[0], settings: { enabled: false, excluded: [], questions: null } }, projects[1]] }).find((d) => d.userId === U1)!
            .projects.length === 1,
        "a project with check-ins off is left out",
    );
    assert(
        !plan({ projects: [projects[0], { ...projects[1], settings: { enabled: true, excluded: [U2], questions: null } }] }).some((d) => d.userId === U2),
        "the PM can leave people out",
    );
    const mine = plan().find((d) => d.userId === U1)!;
    assert(mine.dueBy === Date.parse("2027-01-04T12:30:00Z"), "missed at the end of the person's working day (18:00 Kolkata)");
    const cal = new WorkCalendar();
    assert(
        endOfNextWorkingDay("2027-01-08", "Asia/Kolkata", cal) === zonedInstant("2027-01-11", "23:59", "Asia/Kolkata") + 59_000,
        "a Friday link works until the end of Monday",
    );
    const own = checkInSettingsFor({ enabled: true, excluded: [], questions: [{ id: "x", text: "Anything else?", blocker: true }] }, defaults);
    assert(own.ownQuestions && own.questions.length === 1, "a project's own questions replace the workspace's");
    assert(
        !checkInSettingsFor({ enabled: true, excluded: [], questions: [{ id: "x", text: "No blocker", blocker: false }] }, defaults).ownQuestions,
        "questions without the blocker question are not accepted",
    );
}

/* ------------------------------ M08.03 answers ------------------------------ */
{
    const allowed = { projects: new Set([P1]), tasks: new Map([[T1, P1]]) };
    const a = (raw: unknown) => checkInAnswerSchema.parse(raw);
    assert(
        checkAnswer(a({ tasks: [{ itemId: T1, status: "blocked" }] }), allowed) === "Say what is blocking each task you mark Blocked.",
        "Blocked needs a blocker",
    );
    assert(
        checkAnswer(
            a({ tasks: [{ itemId: T1, status: "blocked" }], blockers: [{ projectId: P1, itemId: T1, title: "Brand assets", waitingOn: "client" }] }),
            allowed,
        ) === null,
        "a blocker waiting on the client is accepted",
    );
    assert(
        checkAnswer(a({ blockers: [{ projectId: P1, itemId: T1, title: "x", waitingOn: "teammate" }] }), allowed) === "Pick the teammate it waits on.",
        "waiting on a teammate needs the teammate",
    );
    assert(checkAnswer(a({ tasks: [{ itemId: T2, status: "done" }] }), allowed) !== null, "a task not in this check-in is refused");
    assert(checkInAnswerSchema.safeParse({ tasks: [{ itemId: T1, status: "in_progress", percent: 45 }] }).success === false, "percent goes in steps of 10");
    assert(checkInAnswerSchema.parse({ noChange: true }).noChange, "No change today is a valid answer");
    const state = { closedAt: null, linkExpiresAt: "2027-01-05T18:29:59Z" };
    assert(
        openForAnswers(state, Date.parse("2027-01-05T10:00:00Z"), true) && !openForAnswers(state, Date.parse("2027-01-06T00:00:00Z"), true),
        "the email link stops at its expiry",
    );
    assert(
        !openForAnswers({ ...state, closedAt: "2027-01-05T04:30:00Z" }, Date.parse("2027-01-05T05:00:00Z"), false),
        "answers can't change after the next check-in is sent",
    );
}

/* ------------------------------ M08.04 reminders and missed ------------------------------ */
{
    const c = {
        id: "c",
        status: "pending" as const,
        sentAt: "2027-01-04T04:30:00Z",
        dueBy: "2027-01-04T12:30:00Z",
        reminders: 0,
        lastRemindedAt: null,
        closedAt: null,
        linkExpiresAt: "2027-01-05T18:29:59Z",
    };
    assert(
        !reminderDue(c, 3, Date.parse("2027-01-04T07:00:00Z")) && reminderDue(c, 3, Date.parse("2027-01-04T07:31:00Z")),
        "the automatic reminder goes after the reminder delay",
    );
    assert(!reminderDue({ ...c, reminders: 1 }, 3, Date.parse("2027-01-04T08:00:00Z")), "only one automatic reminder");
    assert(missedNow(c, Date.parse("2027-01-04T12:30:00Z")) && !missedNow(c, Date.parse("2027-01-04T12:29:00Z")), "missed at the end of the working day");
    assert(
        missedTwiceInARow([
            { day: "2027-01-05", status: "missed" },
            { day: "2027-01-04", status: "missed" },
        ]),
        "two missed in a row",
    );
    assert(
        !missedTwiceInARow([
            { day: "2027-01-05", status: "missed" },
            { day: "2027-01-04", status: "submitted" },
            { day: "2027-01-01", status: "missed" },
        ]),
        "not when the day before was answered",
    );
    assert(
        missedTwice([
            { userId: U1, projectId: P1, day: "2027-01-04", status: "missed" },
            { userId: U1, projectId: P1, day: "2027-01-05", status: "missed" },
        ]).length === 1,
        "Home finds who missed twice",
    );
}

/* ------------------------------ M08.06 stale ------------------------------ */
{
    const cal = new WorkCalendar();
    const items = [{ id: T1, type: "task", status: "in_progress", startDate: "2027-01-01" }];
    const updatedMonday = new Map([[T1, { lastActivityAt: "2027-01-04T09:00:00Z" }]]);
    const s = { staleDays: 3, notStartedDays: 1 };
    assert(staleFlags(items, updatedMonday, s, cal, "2027-01-06").length === 0, "2 working days without an update is not stale");
    const flagged = staleFlags(items, updatedMonday, s, cal, "2027-01-07");
    assert(flagged.length === 1 && flagged[0].kind === "stale" && flagged[0].days === 3, "M08.06 AC: In progress, last updated 3 working days ago, is Stale");
    const reset = new Map([[T1, { lastActivityAt: "2027-01-07T10:00:00Z" }]]);
    assert(
        staleFlags(items, reset, s, cal, "2027-01-08").length === 0 && staleFlags(items, reset, s, cal, "2027-01-12").length === 1,
        "M08.06 AC: after Still on track, flagged again 3 working days later",
    );
    const ns = [{ id: T2, type: "task", status: "not_started", startDate: "2027-01-04" }];
    assert(
        staleFlags(ns, new Map(), s, cal, "2027-01-04").length === 0 && staleFlags(ns, new Map(), s, cal, "2027-01-05")[0]?.kind === "not_started",
        "Not started 1 working day after its start",
    );
    assert(
        staleFlags(ns, new Map([[T2, { lastActivityAt: "2027-01-05T08:00:00Z" }]]), s, cal, "2027-01-05").length === 0,
        "Still on track also clears a Not started flag",
    );
}

/* ------------------------------ M08.05 feed and summary ------------------------------ */
{
    const entries: FeedEntry[] = [
        { id: "a", type: "progress", at: "2027-01-04T05:00:00Z", personId: U1, text: "Homepage: Done", detail: null, link: "/x" },
        { id: "b", type: "check_in", at: "2027-01-04T06:00:00Z", personId: U2, text: "Checked in", detail: null, link: "/y" },
        { id: "c", type: "document", at: "2027-01-03T06:00:00Z", personId: U1, text: "Document added", detail: null, link: null },
    ];
    assert(arrangeFeed(entries)[0].id === "b", "the feed is newest first");
    assert(
        arrangeFeed(entries, { personId: U1 }).length === 2 &&
            arrangeFeed(entries, { types: ["check_in"] }).length === 1 &&
            arrangeFeed(entries, { from: "2027-01-04" }).length === 2,
        "filters by person, type and date",
    );
    const lines = summaryLines(
        {
            lines: [
                { text: "Homepage was finished [1].", refs: [1] },
                { text: "Invented line.", refs: [9] },
                { text: "Two people checked in.", refs: [] },
            ],
        },
        entries,
    );
    assert(
        lines.length === 2 && lines[0].text === "Homepage was finished." && lines[0].links[0]?.href === "/x",
        "summary lines cite real feed items; invented references are dropped",
    );
}

/* ------------------------------ Services ------------------------------ */

const row = (over: Partial<CheckInRow> = {}): CheckInRow => ({
    id: "ci1",
    companyId: "co1",
    userId: U1,
    day: "2027-01-04",
    status: "pending",
    late: false,
    noChange: false,
    sentAt: "2027-01-04T04:30:00Z",
    dueBy: "2027-01-04T12:30:00Z",
    linkExpiresAt: "2027-01-05T18:29:59Z",
    reminders: 0,
    lastRemindedAt: null,
    submittedAt: null,
    updatedAt: null,
    closedAt: null,
    ...over,
});
const part: CheckInPart = {
    checkInId: "ci1",
    projectId: P1,
    projectName: "Website",
    questions: DEFAULT_CHECK_IN_QUESTIONS,
    taskIds: [T1, T2],
    answers: {},
    askPm: null,
    askPmAt: null,
    blockerIds: [],
};

async function services() {
    const submitted: unknown[] = [];
    const notified: { type: string; recipients: string[]; link: string; email?: boolean }[] = [];
    const reminders = new Map<string, number>();
    const repo = {
        latestFor: async () => ({ checkIn: row(), parts: [part] }),
        tasks: async () => [
            {
                id: T1,
                projectId: P1,
                title: "Homepage",
                type: "task",
                status: "in_progress",
                percentComplete: 40,
                endDate: "2027-01-20",
                ownerId: U1,
                ownerName: "Asha",
            },
            // Reassigned to Priya after the check-in was sent.
            {
                id: T2,
                projectId: P1,
                title: "Login",
                type: "task",
                status: "not_started",
                percentComplete: null,
                endDate: "2027-01-05",
                ownerId: U2,
                ownerName: "Priya",
            },
        ],
        teammates: async () =>
            new Map([
                [
                    P1,
                    [
                        { userId: U1, name: "Asha", role: "member" as const },
                        { userId: PM, name: "Paul", role: "pm" as const },
                    ],
                ],
            ]),
        submit: async (_id: string, a: unknown) => {
            submitted.push(a);
            return ok({
                userId: U1,
                companyId: "co1",
                first: true,
                blockers: [{ id: "b1", projectId: P1, title: "Brand assets", waitingOn: "client", itemTitle: "Homepage" }],
                updated: [],
                asked: [P1],
            });
        },
        forProject: async () => [
            { checkIn: row({ id: "p1" }), part },
            { checkIn: row({ id: "p2", userId: U2, reminders: 2 }), part },
            { checkIn: row({ id: "p3", userId: PM, status: "submitted", submittedAt: "2027-01-04T05:00:00Z" }), part },
        ],
        noteReminder: async (id: string) => {
            const n = reminders.get(id) ?? (id === "p2" ? 2 : 0);
            if (n >= 2) return fail("limit", "They've had 2 reminders already.");
            reminders.set(id, n + 1);
            return ok({ userId: U1, companyId: "co1", reminders: n + 1 });
        },
        names: async () =>
            new Map([
                [U1, "Asha"],
                [U2, "Priya"],
                [PM, "Paul"],
            ]),
    };
    const notifier = { notify: async (_f: unknown, e: { type: string; recipients: string[]; link: string; email?: boolean }) => notified.push(e) };
    const system = { projectPms: async () => new Map([[P1, [PM]]]) } as unknown as CheckInSystemRepository;
    const svc = new CheckInService(
        repo as never,
        notifier,
        { recordPatch: async () => {} },
        new CheckInLinks("secret"),
        { repo: system, notifications: notifier },
        () => Date.parse("2027-01-04T06:00:00Z"),
    );
    return { svc, submitted, notified };
}

const ctx = { user: { id: U1, email: "asha@x.com", fullName: "Asha" }, company: { id: "co1", name: "Acme", timezone: "Asia/Kolkata", settings: {} } } as never;

(async () => {
    {
        const { svc, submitted, notified } = await services();
        const view = await svc.mine(ctx);
        assert(
            !!view && view.projects[0].tasks.find((t) => t.id === T2)?.reassignedTo === "Priya",
            "a task reassigned since sending shows Reassigned to Priya",
        );
        const r = await svc.submit(ctx, "ci1", {
            tasks: [
                { itemId: T1, status: "blocked", percent: 40 },
                { itemId: T2, status: "done" },
            ],
            blockers: [{ projectId: P1, itemId: T1, title: "Brand assets", waitingOn: "client" }],
            askPm: { [P1]: "Can I start the footer?" },
        });
        const sent = submitted[0] as { tasks: { itemId: string }[] };
        assert(r.ok && sent.tasks.length === 1 && sent.tasks[0].itemId === T1, "M08.03 AC: tasks update; a reassigned task's update is skipped");
        assert(
            notified.some((n) => n.type === "blocker_raised" && n.recipients.join() === PM && n.link.includes("/risks?item=b1")),
            "M08.03 test 2: a blocker waiting on the client reaches the PM",
        );
        assert(
            notified.some((n) => n.type === "check_in_question" && n.recipients.join() === PM),
            "Ask your PM reaches the PM",
        );
        const wrong = await svc.submit(ctx, "other", {});
        assert(!wrong.ok && wrong.error.code === "closed", "an older check-in can't be answered once a new one arrived");
    }
    {
        const { svc, notified } = await services();
        const r = await svc.remindPending(ctx, P1);
        assert(r.ok && r.data.sent === 1, "M08.04 AC: Remind all pending reminds each pending person once; never past 2 reminders");
        assert(
            notified.filter((n) => n.type === "check_in_reminder").some((n) => n.email && n.link.startsWith("/check-in/")),
            "the reminder email carries the no sign in link",
        );
        const view = await svc.responses({ id: "co1", timezone: "Asia/Kolkata", settings: {} } as never, P1, "2027-01-04");
        assert(view.counts.pending === 2 && view.counts.submitted === 1, "responses count submitted and pending");
    }
    {
        const links = new CheckInLinks("secret");
        assert(
            links.token("abc") === links.token("abc") &&
                links.token("abc") !== links.token("abd") &&
                new CheckInLinks("other").token("abc") !== links.token("abc"),
            "links are derived from the check-in and the server secret",
        );
        assert(CheckInLinks.hash(links.token("abc")).length === 64, "only a hash of the link is stored");
    }
    {
        // End of day summary: nothing moved means no AI call and no credit (M08.05 AC).
        let aiCalls = 0;
        const saved: { lines: unknown; entryCount: number }[] = [];
        const workspace: CheckInWorkspace = {
            company: { id: "co1", name: "Acme", timezone: "Asia/Kolkata", settings: {} },
            projects: [{ ...projects[0], timezone: null, healthSettings: {} }],
            people: [],
            tasks: [],
            leave: [],
            existing: new Map(),
        };
        let feed: FeedEntry[] = [];
        const repo = {
            available: true,
            hasSummary: async () => false,
            feed: async () => feed,
            names: async () => new Map(),
            saveSummary: async (_c: string, s: { lines: unknown; entryCount: number }) => (saved.push(s), true),
            projectPms: async () => new Map([[P1, [PM]]]),
        } as unknown as CheckInSystemRepository;
        const ai = {
            askJSON: async () => {
                aiCalls++;
                return { ok: true as const, data: { lines: [{ text: "Homepage was finished.", refs: [1] }] }, credits: 1 };
            },
        };
        const jobs = new CheckInJobs(repo, { notify: async () => {} }, new CheckInLinks("s"), ai as never, () => Date.parse("2027-01-04T13:00:00Z"));
        await jobs.summaries([workspace]);
        assert(
            aiCalls === 0 && saved[0]?.entryCount === 0 && saved[0]?.lines === null,
            "M08.05 AC: a day with no updates generates no summary and uses no AI credit",
        );
        feed = [{ id: "a", type: "progress", at: "2027-01-04T05:00:00Z", personId: U1, text: "Homepage: Done", detail: null, link: "/x" }];
        await jobs.summaries([workspace]);
        assert(aiCalls === 1 && Array.isArray(saved[1]?.lines), "a day with updates gets one AI summary");
        const early = new CheckInJobs(repo, { notify: async () => {} }, new CheckInLinks("s"), ai as never, () => Date.parse("2027-01-04T10:00:00Z"));
        await early.summaries([workspace]);
        assert(aiCalls === 1, "no summary before the end of the working day");
    }
    console.log(failed ? `\n${failed} failed` : "\nall check-in checks passed");
})();
