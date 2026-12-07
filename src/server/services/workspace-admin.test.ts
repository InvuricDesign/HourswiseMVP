/**
 * Spec A, M02 Workspace Administration: the rules behind Settings, checked without a network.
 * Run with `npm test`.
 */
import { countryFromTimezone } from "../../lib/countries";
import { currentZoneName } from "../../lib/time-zones";
import { type CompanyRecord, WorkspaceConfig, canCreateProjects, parseHolidayRows, readCsv, readHolidayDate } from "../domain/company";
import { WorkCalendar, toDay } from "../domain/plan";
import { fail, ok } from "../result";
import { WorkspaceAdminService } from "./workspace-admin-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

/* --------------------------- Working calendar with holidays --------------------------- */

const mon = new WorkCalendar([0, 1, 2, 3, 4], ["2027-01-06"]);
// M02.02 acceptance: a task from Tuesday to Thursday with Wednesday a holiday counts 2 working days.
assert(mon.workingDaysBetween(toDay("2027-01-05"), toDay("2027-01-07")) === 2, "Tue to Thu with a Wednesday holiday = 2 working days");
assert(new WorkCalendar().workingDaysBetween(toDay("2027-01-05"), toDay("2027-01-07")) === 3, "Tue to Thu without holidays = 3 working days");
assert(!mon.isWorkingDay(toDay("2027-01-06")), "a holiday is not a working day");
assert(mon.isWorkingDay(toDay("2027-01-07")), "the day after a holiday is a working day");
assert(mon.nextWorkingDay(toDay("2027-01-06")) === toDay("2027-01-07"), "next working day skips the holiday");
const many = new WorkCalendar([0, 1, 2, 3, 4], ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"]);
assert(many.workingDaysBetween(toDay("2027-01-04"), toDay("2027-01-15")) === 5, "a full holiday week leaves 5 working days in two weeks");
assert(many.nextWorkingDay(toDay("2027-01-04")) === toDay("2027-01-11"), "a holiday week moves the next working day to Monday after");
assert(mon.workingDaysBetween(toDay("2027-01-07"), toDay("2027-01-05")) === 0, "an end before the start counts 0");

/* ----------------------------------- Defaults ----------------------------------- */

const empty = WorkspaceConfig.fromStored({});
assert(empty.workTime.workingHours.start === "09:00" && empty.workTime.workingHours.end === "18:00", "default working hours 9 to 6");
assert(empty.checkIns.enabled && empty.checkIns.questions.length === 3, "check-ins on by default with 3 questions");
assert(empty.checkIns.questions.filter((q) => q.blocker).length === 1, "exactly one blocker question");
assert(
    empty.governance.digests.teamMembers.mode === "daily" && empty.governance.digests.clientExecutives.mode === "off",
    "digest defaults: team daily, client executives off",
);
assert(empty.governance.escalationDays === 3, "escalation after 3 working days by default");
assert(
    empty.projects.whoCanCreate === "all" && empty.projects.documentVisibility === "internal" && empty.projects.uploaders === "pms_and_members",
    "project defaults",
);
const garbage = WorkspaceConfig.fromStored({ checkIns: { enabled: "yes" }, governance: 42, projects: null });
assert(garbage.checkIns.questions.length === 3 && garbage.governance.escalationDays === 3, "invalid stored values fall back to defaults");
const round = WorkspaceConfig.fromStored(empty.with("checkIns", { ...empty.checkIns, sendTime: "10:30", reminderHours: 6 }).toStored());
assert(round.checkIns.sendTime === "10:30" && round.workTime.checkInTime === "10:30", "check-in send time stays in step with the work time check-in time");
assert(round.checkIns.reminderHours === 6, "check-in settings survive saving and loading");
const noBlocker = WorkspaceConfig.fromStored({ checkIns: { ...empty.checkIns, questions: empty.checkIns.questions.filter((q) => !q.blocker) } });
assert(
    noBlocker.checkIns.questions.some((q) => q.blocker),
    "stored check-ins without the blocker question are not accepted",
);

/* --------------------------------- Who can create --------------------------------- */

const chosen = { whoCanCreate: "chosen" as const, creators: ["u2"], documentVisibility: "internal" as const, uploaders: "pms_only" as const };
assert(canCreateProjects("admin", "u1", chosen), "Admins can always create projects");
assert(canCreateProjects("member", "u2", chosen), "chosen Team Member can create");
assert(!canCreateProjects("member", "u3", chosen), "other Team Members can't when only chosen people can");
assert(canCreateProjects("member", "u3", empty.projects), "every Team Member can when all can");
assert(
    !canCreateProjects("leadership", "u2", { ...chosen, creators: ["u2"] }) && !canCreateProjects("leadership", "u4", empty.projects),
    "Internal Leadership never creates projects",
);

/* --------------------------------- Holiday upload --------------------------------- */

assert(readHolidayDate("2027-01-26") === "2027-01-26", "ISO dates read");
assert(readHolidayDate("26/01/2027") === "2027-01-26", "day/month/year dates read");
assert(readHolidayDate("26 Jan 2027") === "2027-01-26", "26 Jan 2027 reads");
assert(readHolidayDate("31/02/2027") === null, "impossible dates are refused");
const parsed = parseHolidayRows(
    [
        ["Date", "Name"],
        ["2027-01-26", "Republic Day"],
        ["2027-08-15", "Independence Day"],
        ["2027-01-26", "Again"],
        ["soon", "Diwali"],
        ["2027-10-02", ""],
        ["", ""],
        ["2027-12-25", "Christmas"],
    ],
    new Set(["2027-12-25"]),
);
assert(parsed.good.length === 2, "two good rows imported: " + JSON.stringify(parsed.good));
assert(parsed.problems.length === 4, "four problem rows listed: " + JSON.stringify(parsed.problems));
assert(Boolean(parsed.problems.find((p) => p.row === 5)?.reason.includes("couldn't read")), "unreadable date names its row");
assert(
    parsed.problems.some((p) => p.reason.includes("twice")),
    "duplicate dates in the file are flagged",
);
assert(
    parsed.problems.some((p) => p.reason.includes("already a holiday")),
    "dates already saved are flagged, not duplicated",
);
const csv = readCsv('Date,Name\r\n2027-01-26,"Republic Day, India"\n"2027-03-14","Holi ""festival"""\n');
assert(csv.length === 3 && csv[1][1] === "Republic Day, India" && csv[2][1] === 'Holi "festival"', "CSV with quotes and commas reads");

/* --------------------------------- Time zone names --------------------------------- */

assert(
    countryFromTimezone("Asia/Calcutta") === "IN" && countryFromTimezone("Asia/Kolkata") === "IN",
    "Chrome's old name for India's time zone still finds India",
);
assert(currentZoneName("Asia/Calcutta") === "Asia/Kolkata" && currentZoneName("Europe/London") === "Europe/London", "old zone names become current ones");

/* ------------------------------- Admin service rules ------------------------------- */

const admin: CompanyRecord = {
    id: "c1",
    name: "Acme",
    logoUrl: null,
    country: "IN",
    website: null,
    industry: null,
    sizeBand: null,
    timezone: "Asia/Kolkata",
    settings: {},
    aiEnabled: true,
    role: "admin",
};
const member: CompanyRecord = { ...admin, role: "member" };
const user = { id: "u1", email: "a@acme.test", fullName: "Asha", emailVerified: true };

const calls: { updates: unknown[]; history: unknown[]; notified: unknown[]; emails: string[]; deleted: string[] } = {
    updates: [],
    history: [],
    notified: [],
    emails: [],
    deleted: [],
};
const companies = {
    updateCompany: async (_id: string, patch: unknown) => (calls.updates.push(patch), ok(null)),
    members: async () => [
        { userId: "u1", name: "Asha", email: "a@acme.test", role: "admin" },
        { userId: "u2", name: "Ben", email: "b@acme.test", role: "member" },
        { userId: "u5", name: "Lee", email: "l@acme.test", role: "leadership" },
        { userId: "u6", name: "Ola", email: "o@acme.test", role: "admin" },
    ],
    activeProjectPms: async () => [
        { projectId: "p1", projectName: "Website", pmIds: ["u2"] },
        { projectId: "p2", projectName: "No PM yet", pmIds: [] },
    ],
    holidays: async () => [{ id: "h1", day: "2027-12-25", name: "Christmas" }],
    addHolidays: async (_id: string, rows: unknown[]) => ok(rows.length),
    deleteWorkspace: async (id: string, name: string) =>
        name.trim().toLowerCase() === "acme"
            ? (calls.deleted.push(id), ok(null))
            : fail("invalid", "Type the workspace name exactly.", { confirm: "Type the workspace name exactly." }),
};
const history = {
    recordPatch: async (...a: unknown[]) => void calls.history.push(a),
    recordEvent: async (...a: unknown[]) => void calls.history.push(a),
};
const notifications = {
    notify: async (_from: unknown, e: unknown) => (calls.notified.push(e), { notified: 1, emailed: 1, failed: 0 }),
    emailAddress: async (_from: unknown, to: string) => (calls.emails.push(to), ok(null)),
};
const svc = new WorkspaceAdminService(companies as never, {} as never, {} as never, history as never, {} as never, notifications as never);

(async () => {
    const denied = await svc.saveCheckIns(user, member, empty.checkIns);
    assert(!denied.ok && calls.updates.length === 0, "Team Members can't change settings");

    const bad = await svc.saveCheckIns(user, admin, { ...empty.checkIns, questions: empty.checkIns.questions.filter((q) => !q.blocker) });
    assert(!bad.ok && calls.updates.length === 0, "removing the blocker question is refused");
    const tooMany = await svc.saveCheckIns(user, admin, {
        ...empty.checkIns,
        questions: [...empty.checkIns.questions, ...["a", "b", "c"].map((id) => ({ id, text: id, blocker: false }))],
    });
    assert(!tooMany.ok, "more than 5 questions is refused");

    const saved = await svc.saveGovernance(user, admin, { ...empty.governance, escalationDays: 5 });
    assert(saved.ok && calls.updates.length === 1, "governance saves");
    const h = calls.history.at(-1) as [unknown, string, string, Record<string, unknown>, Record<string, unknown>];
    assert(
        h[1] === "workspace" && h[4]["governance.escalationDays"] === 5 && h[3]["governance.escalationDays"] === 3,
        "change history names the exact setting, before and after",
    );

    const u2 = "22222222-2222-4222-8222-222222222222";
    const u5 = "55555555-5555-4555-8555-555555555555";
    const svc2 = new WorkspaceAdminService(
        {
            ...companies,
            members: async () => [
                { userId: u2, name: "Ben", email: "b@acme.test", role: "member" },
                { userId: u5, name: "Lee", email: "l@acme.test", role: "leadership" },
            ],
        } as never,
        {} as never,
        {} as never,
        history as never,
        {} as never,
        notifications as never,
    );
    const before = calls.updates.length;
    const policy = await svc2.saveProjectPolicy(user, admin, { ...empty.projects, whoCanCreate: "chosen", creators: [u2, u5] });
    const stored = calls.updates.at(-1) as { settings: { projects: { creators: string[] } } };
    assert(
        policy.ok && calls.updates.length === before + 1 && JSON.stringify(stored.settings.projects.creators) === JSON.stringify([u2]),
        "Internal Leadership can't be chosen to create projects",
    );

    const days = await svc.saveWorkingTime(user, admin, {
        workingDays: ["mon", "tue", "wed", "thu"],
        workingHours: { start: "09:00", end: "17:00" },
        timezone: "Asia/Kolkata",
    });
    assert(days.ok && days.data.toldPms === 1 && calls.notified.length === 1, "changing working days tells the PMs of active projects");
    const sameDays = await svc.saveWorkingTime(user, admin, {
        workingDays: ["mon", "tue", "wed", "thu", "fri"],
        workingHours: { start: "10:00", end: "18:00" },
        timezone: "Asia/Kolkata",
    });
    assert(sameDays.ok && sameDays.data.toldPms === 0, "changing only the hours doesn't notify anyone");
    const badHours = await svc.saveWorkingTime(user, admin, { workingDays: ["mon"], workingHours: { start: "18:00", end: "09:00" }, timezone: "Asia/Kolkata" });
    assert(!badHours.ok, "a day that ends before it starts is refused");
    const noDays = await svc.saveWorkingTime(user, admin, { workingDays: [], workingHours: { start: "09:00", end: "18:00" }, timezone: "Asia/Kolkata" });
    assert(!noDays.ok, "at least one working day is required");

    const imported = await svc.importHolidays(user, admin, [
        ["2027-01-26", "Republic Day"],
        ["2027-12-25", "Christmas"],
    ]);
    assert(imported.ok && imported.data.imported === 1 && imported.data.problems.length === 1, "upload adds new dates and lists the ones already there");
    const huge = await svc.importHolidays(
        user,
        admin,
        Array.from({ length: 2001 }, () => ["2027-01-01", "x"]),
    );
    assert(!huge.ok, "uploads over 2,000 rows are refused");

    const off = await svc.setAi(user, admin, false);
    const ai = calls.updates.at(-1) as { aiEnabled: boolean };
    assert(off.ok && ai.aiEnabled === false, "AI can be turned off for the workspace");

    const wrong = await svc.deleteWorkspace(user, admin, "Acme Inc");
    assert(!wrong.ok && calls.deleted.length === 0 && calls.emails.length === 0, "delete needs the exact workspace name");
    const memberDelete = await svc.deleteWorkspace(user, member, "Acme");
    assert(!memberDelete.ok && calls.deleted.length === 0, "only Admins can delete");
    const gone = await svc.deleteWorkspace(user, admin, "acme");
    assert(gone.ok && calls.deleted.length === 1, "delete with the name typed (any case) locks the workspace");
    assert(calls.emails.length === 2 && calls.emails.includes("o@acme.test"), "every Admin is emailed about the delete");

    console.log(failed ? `\n${failed} workspace admin checks failed` : "\nall workspace admin checks passed");
})();
