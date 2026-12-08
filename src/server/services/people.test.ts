/**
 * Spec A, M03 People, Roles and Access: the rules and service behaviour, checked without a network.
 * The database rules themselves are checked in supabase/checks/20261208150000_people_and_access.sql.
 */
import { createHash } from "node:crypto";
import type { CompanyRecord } from "../domain/company";
import { looksLikeInviteToken } from "../domain/invitation";
import { clientAccessSummary, emailOutsideClientDomain, footprintSummary, nearClientMatch, parseEmailList } from "../domain/people";
import { fail, ok } from "../result";
import { ClientService } from "./client-service";
import { PeopleService, makeInviteToken } from "./people-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

/* ----------------------------------- Domain ----------------------------------- */

const list = parseEmailList("priya@flick.io, Rahul@Flick.io\nnot-an-email; <sam@flick.io>  priya@flick.io");
assert(
    list.valid.join() === "priya@flick.io,rahul@flick.io,sam@flick.io",
    "emails split by commas, new lines and spaces, lower cased, duplicates once: " + list.valid,
);
assert(list.invalid.join() === "not-an-email", "only the invalid one is flagged (M03.01 test 3)");
assert(parseEmailList("   ").valid.length === 0, "blank input has no emails");

assert(!emailOutsideClientDomain("charito@flick.io", "flick.io"), "same domain: no warning");
assert(!emailOutsideClientDomain("charito@eu.flick.io", "flick.io"), "subdomain counts as the client's");
assert(emailOutsideClientDomain("charito@gmail.com", "flick.io"), "Gmail address warns (M03.04 test 2)");
assert(!emailOutsideClientDomain("charito@gmail.com", null), "no client website: no warning");

const clients = [
    { id: "1", name: "Flick" },
    { id: "2", name: "Anticimex Pvt Ltd" },
    { id: "3", name: "Lew" },
];
assert(nearClientMatch("flick", clients)?.id === "1", "same name in another case is a near match");
assert(nearClientMatch("Flik", clients)?.id === "1", "one typo is a near match: Did you mean Flick?");
assert(nearClientMatch("Anticimex Limited", clients)?.id === "2", "company suffixes don't make a new client");
assert(nearClientMatch("Flick Anticimex", clients)?.id === "1", "a name starting with an existing client is a near match");
assert(nearClientMatch("Brand New Co", clients) === null, "a different name is not a match");
assert(nearClientMatch("Lex", clients) === null, "short names need an exact match");

assert(
    clientAccessSummary({ name: "Charito Reyes", clientName: "Flick", role: "project_member", approver: false, projects: ["Flick Connect"] }).startsWith(
        "Charito will see Flick Connect: status, timeline",
    ),
    "client summary in plain words (M03.04)",
);
assert(
    clientAccessSummary({ name: "Paul", clientName: "Flick", role: "executive", approver: true, projects: [] }).includes(
        "every Flick project, now and in future",
    ),
    "executive sees every project",
);
assert(
    clientAccessSummary({ name: "Paul", clientName: "Flick", role: "executive", approver: true, projects: [] }).includes("can also approve"),
    "approver mentioned",
);
assert(
    footprintSummary([
        { role: "pm", onlyPm: true },
        { role: "member", onlyPm: false },
    ]) === "PM of 1 project, on 2 projects.",
    "what a person leaves behind",
);

const t = makeInviteToken();
assert(looksLikeInviteToken(t.token), "invite token matches the link format");
assert(t.hash === createHash("sha256").update(t.token).digest("hex") && t.hash.length === 64, "only the SHA 256 hash is stored");
assert(makeInviteToken().token !== t.token, "every link is different");

/* ---------------------------------- Services ---------------------------------- */

const admin: CompanyRecord = {
    id: "c1",
    name: "Invuric",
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
const pm: CompanyRecord = { ...admin, role: "member" };
const user = { id: "u1", email: "ankit@invuric.test", fullName: "Ankit Dev", emailVerified: true };
const P1 = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";

type Sent = { email: string; projectRoles: Record<string, string>; role: string | null; tokenHash: string; kind: string; approver: boolean };
const calls = {
    sent: [] as Sent[],
    emails: [] as { to: string; title: string; link: string }[],
    notified: [] as { type: string; recipients: string[] }[],
    history: [] as unknown[][],
};
let seatsAllowed = true;

const peopleRepo = {
    emailStates: async (_c: string, emails: string[]) =>
        new Map(
            emails.map((e) => [e, e.startsWith("member") ? { state: "member" as const, detail: "Member Person" } : { state: "new" as const, detail: null }]),
        ),
    sendInvitation: async (i: Sent) => {
        calls.sent.push(i);
        if (i.email.startsWith("member"))
            return { ok: true as const, data: { outcome: "already_member" as const, added_to_projects: Object.keys(i.projectRoles).length } };
        if (i.email.startsWith("refused")) return { ok: false as const, reason: "not_your_project" };
        return { ok: true as const, data: { outcome: "invited" as const, id: `inv-${calls.sent.length}` } };
    },
    renewInvitation: async (id: string) =>
        id === "gone" ? { ok: false as const, reason: "accepted" } : { ok: true as const, data: { email: "priya@flick.io", kind: "internal" } },
    revokeInvitation: async () => ({ ok: true as const, data: { email: "priya@flick.io" } }),
    answerJoinRequest: async (id: string) =>
        id === "taken" ? { ok: false as const, reason: "answered", data: { by: "Rahul", status: "approved" } } : { ok: true as const, data: { user_id: "u9" } },
    setRole: async (_c: string, u: string) =>
        u === "last" ? { ok: false as const, reason: "last_admin" } : { ok: true as const, data: { from: "member", to: "admin" } },
    setActive: async () => ({ ok: true as const, data: {} }),
    remove: async (_c: string, _u: string, newPms: Record<string, string>) =>
        Object.keys(newPms).length
            ? { ok: true as const, data: { new_pms: 1 } }
            : { ok: false as const, reason: "needs_pm", data: { projects: [{ id: P1, name: "Flick Connect" }] } },
    removeFromProject: async () => ({ ok: false as const, reason: "last_pm" }),
    adminIds: async () => ["admin-1", "admin-2"],
};
const clientRepo = {
    get: async (_c: string, id: string) =>
        id === ORG
            ? {
                  id: ORG,
                  name: "Flick",
                  website: "https://flick.io",
                  domain: "flick.io",
                  logoUrl: null,
                  internalNotes: null,
                  holidays: [],
                  archivedAt: null,
                  projects: [{ id: P1, name: "Flick Connect", status: "active" }],
                  peopleCount: 0,
              }
            : null,
    list: async () => [{ id: ORG, name: "Flick" }],
    create: async () => ok({ id: "new-client" }),
    setArchived: async () => ({ ok: false as const, reason: "active_projects", data: { projects: [{ id: P1, name: "Flick Connect" }] } }),
};
const notifications = {
    emailAddress: async (_f: unknown, to: string, c: { title: string; link: string }) => (calls.emails.push({ to, title: c.title, link: c.link }), "sent"),
    notify: async (_f: unknown, e: { type: string; recipients: string[] }) => (
        calls.notified.push(e),
        { notified: e.recipients.length, emailed: 0, failed: 0 }
    ),
};
const history = { recordEvent: async (...a: unknown[]) => void calls.history.push(a), recordPatch: async (...a: unknown[]) => void calls.history.push(a) };
const limits = {
    check: async () => ({
        allowed: seatsAllowed,
        key: "internal_members",
        limit: seatsAllowed ? null : 3,
        used: 3,
        planName: "Free",
        message: seatsAllowed ? null : "Your Free plan has 3 seats.",
    }),
};

const svc = new PeopleService(
    peopleRepo as never,
    clientRepo as never,
    limits as never,
    notifications as never,
    history as never,
    "https://app.hourswise.test/",
);
const clientSvc = new ClientService(clientRepo as never, history as never);
const names = new Map([[P1, "Flick Connect"]]);

(async () => {
    // M03.01 acceptance: three valid emails, a role and a project.
    const three = await svc.inviteInternal(
        user,
        admin,
        { emails: "a@flick.io, b@flick.io\nc@flick.io", role: "member", projectRoles: { [P1]: "member" } },
        names,
    );
    assert(three.ok && three.data.filter((r) => r.status === "invited").length === 3, "three invites created");
    assert(calls.emails.length === 3 && calls.emails.every((e) => e.link.startsWith("/invite/")), "each person gets the invite email with their own link");
    assert(
        three.ok && three.data.every((r) => r.link?.startsWith("https://app.hourswise.test/invite/")),
        "Copy invite link is ready for each (8 Dec decision)",
    );
    assert(
        calls.sent.every((s) => s.projectRoles[P1] === "member" && s.role === "member"),
        "role and project travel with each invite",
    );
    assert(new Set(calls.sent.map((s) => s.tokenHash)).size === 3, "every invite has its own link");
    assert(calls.notified.length === 0, "an Admin inviting notifies no one else");

    const mixed = await svc.inviteInternal(user, admin, { emails: "member@flick.io, oops, d@flick.io", role: "member", projectRoles: { [P1]: "pm" } }, names);
    const byEmail = mixed.ok ? new Map(mixed.data.map((r) => [r.email, r])) : new Map();
    assert(byEmail.get("oops")?.status === "invalid", "invalid email marked; the valid ones still go");
    assert(
        byEmail.get("member@flick.io")?.status === "already_member" && byEmail.get("member@flick.io")?.message.includes("added them to the project"),
        "existing member is skipped and added to the project instead",
    );
    assert(byEmail.get("d@flick.io")?.status === "invited", "the new one is invited");

    const none = await svc.inviteInternal(user, admin, { emails: "nope, also-nope" }, names);
    assert(!none.ok && none.error.message.includes("look like email"), "no valid emails: a plain message");

    calls.notified.length = 0;
    const byPm = await svc.inviteInternal(user, pm, { emails: "e@flick.io, refused@flick.io", role: "member", projectRoles: { [P1]: "member" } }, names);
    assert(
        byPm.ok && byPm.data.find((r) => r.email === "refused@flick.io")?.message === "You can only invite people into projects you manage.",
        "a refusal from the database becomes plain words",
    );
    assert(
        calls.notified.length === 1 && calls.notified[0].type === "pm_invited" && calls.notified[0].recipients.length === 2,
        "a PM inviting notifies every Admin (M03.01)",
    );

    seatsAllowed = false;
    const full = await svc.inviteInternal(user, admin, { emails: "f@flick.io" }, names);
    assert(!full.ok && full.error.code === "limit", "the limits service is asked on every invite");
    seatsAllowed = true;
    const sentBefore = calls.sent.length;
    const onlyMembers = await svc.inviteInternal(user, admin, { emails: "member2@flick.io" }, names);
    assert(onlyMembers.ok && calls.sent.length === sentBefore + 1, "inviting only existing members needs no seat");

    // M03.04 client invites
    const gmail = await svc.inviteClient(user, admin, {
        clientId: ORG,
        name: "Charito Reyes",
        email: "charito@gmail.com",
        role: "project_member",
        projectIds: [P1],
    });
    assert(
        !gmail.ok && gmail.error.code === "domain_warning" && gmail.error.message === "This email isn't from flick.io. Continue?",
        "domain warning before sending",
    );
    const sent = await svc.inviteClient(
        user,
        admin,
        { clientId: ORG, name: "Charito Reyes", email: "charito@gmail.com", role: "project_member", approver: true, projectIds: [P1] },
        true,
    );
    assert(sent.ok && sent.data.status === "invited" && Boolean(sent.data.link), "sending still works after the warning");
    const last = calls.sent.at(-1)!;
    assert(last.kind === "client" && last.approver && last.projectRoles[P1] === "client", "client invite carries Approver and projects");
    assert(calls.emails.at(-1)!.title.includes("invited you to follow your projects"), "client gets the client invite email");
    const noProjects = await svc.inviteClient(user, admin, { clientId: ORG, name: "Charito", email: "c@flick.io", role: "project_member", projectIds: [] });
    assert(!noProjects.ok && noProjects.error.fieldErrors?.projectIds !== undefined, "Client Project Members need a project");
    const exec = await svc.inviteClient(user, admin, { clientId: ORG, name: "Paul", email: "paul@flick.io", role: "executive", projectIds: [] });
    assert(exec.ok, "a Client Executive needs no project list");

    // Resend, Copy link, Revoke
    const emailsBefore = calls.emails.length;
    const copied = await svc.renew(user, admin, "inv-1", false);
    assert(copied.ok && copied.data.link.includes("/invite/") && calls.emails.length === emailsBefore, "Copy invite link makes a fresh link without emailing");
    const resent = await svc.renew(user, admin, "inv-1", true);
    assert(resent.ok && calls.emails.length === emailsBefore + 1, "Resend emails a fresh link");
    const gone = await svc.renew(user, admin, "gone", false);
    assert(!gone.ok && gone.error.message === "This invite was already accepted.", "an accepted invite can't be renewed");

    // M03.02 join requests
    const taken = await svc.answerRequest(user, admin, { id: "taken", approve: true });
    assert(!taken.ok && taken.error.message === "Rahul already answered this request.", "the first Admin to answer decides; others see who");
    const declined = await svc.answerRequest(user, admin, { id: "r1", approve: false, reason: "Not our team", email: "x@y.test" });
    assert(declined.ok && calls.emails.at(-1)!.title.includes("was declined"), "decline reason goes to the person");

    // M03.07
    const lastAdmin = await svc.changeRole(user, admin, "last", "member");
    assert(
        !lastAdmin.ok && lastAdmin.error.message.startsWith("A workspace needs at least one Admin"),
        "last Admin protected, with an explanation (M03.07 test 2)",
    );
    const promoted = await svc.changeRole(user, admin, "u2", "admin");
    assert(promoted.ok && calls.notified.at(-1)!.type === "role_changed", "the person is told their new role");
    const needsPm = await svc.remove(user, admin, "u2", {});
    assert(!needsPm.ok && needsPm.error.message === "Pick a new PM for Flick Connect.", "removing an only PM asks for a new PM first");
    const removed = await svc.remove(user, admin, "u2", { [P1]: "33333333-3333-4333-8333-333333333333" });
    assert(removed.ok && removed.data.newPms === 1, "remove goes through once a new PM is named");
    const lastPm = await svc.removeFromProject(user, admin, P1, "u1");
    assert(!lastPm.ok && lastPm.error.message === "A project always needs a PM. Add another PM first.", "a project keeps at least one PM (M03.06)");

    // M03.03 clients
    const near = await clientSvc.create(user, admin, { name: "Flik" });
    assert(!near.ok && near.error.message === "Did you mean Flick?", "near match asks Did you mean Flick?");
    const forced = await clientSvc.create(user, admin, { name: "Flik" }, true);
    assert(forced.ok, "a different client can still be added after saying so");
    const leader = await clientSvc.create(user, { ...admin, role: "leadership" }, { name: "Other" });
    assert(!leader.ok, "Internal Leadership can't add clients");
    const badSite = await clientSvc.create(user, admin, { name: "Other", website: "not a site" }, true);
    assert(!badSite.ok && Boolean(badSite.error.fieldErrors?.website), "website checked");
    const archive = await clientSvc.setArchived(user, admin, ORG, true);
    assert(!archive.ok && archive.error.message.startsWith("Close Flick Connect first"), "archive blocked; active projects listed");

    assert(calls.history.length > 5, "changes go to change history");
    console.log(failed ? `\n${failed} people checks failed` : "\nall people checks passed");
})();

void fail;
