/**
 * Spec A, M01 Onboarding: checks for each story that can be tested without a browser or network.
 * In-memory fakes of the ports; run with npm test.
 */
import { countryFromTimezone, workspaceDefaultsFor } from "../../lib/countries";
import { FIELD_CHECKS, signUpSchema } from "../../lib/validation/auth";
import { WorkspaceSettings, websiteDomainOf } from "../domain/company";
import type { Membership } from "../domain/company";
import type { Invitation } from "../domain/invitation";
import { extractPage, isPrivateAddress } from "../domain/website";
import type {
    AIProvider,
    AIResult,
    AuthGateway,
    CompanyRepository,
    EmailQueue,
    EmailSender,
    InvitationRepository,
    RateLimiter,
    SetupDraft,
    WebsiteReader,
} from "../ports";
import { fail, ok } from "../result";
import { AIService } from "./ai-service";
import { AuthService, LIMITS } from "./auth-service";
import { InvitationService } from "./invitation-service";
import { LimitsService } from "./limits-service";
import { NotificationService } from "./notification-service";
import { type CompanyDetails, WorkspaceService, companyDetailsSchema } from "./workspace-service";

const assert = (c: boolean, m: string) => {
    if (!c) {
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

/** Same rules as the rate_limit database function. */
class MemoryLimiter implements RateLimiter {
    counts = new Map<string, number>();
    async hit(key: string, max: number, windowSeconds: number, consume = true) {
        const n = this.counts.get(key) ?? 0;
        if (n >= max) return { allowed: false, retryAfter: windowSeconds };
        if (consume) this.counts.set(key, n + 1);
        return { allowed: true, retryAfter: 0 };
    }
    async clear(key: string) {
        this.counts.delete(key);
    }
}

async function main() {
    /* ---------------- M01.01 validation ---------------- */
    assert(FIELD_CHECKS.email("ankit@") === "Enter a valid email address", "M01.01 test 2: invalid email message on leaving the field");
    assert(FIELD_CHECKS.newPassword("abcdefgh") === "Add at least one number", "M01.01 test 3: password without a number");
    assert(
        FIELD_CHECKS.newPassword("12345678") === "Add at least one letter" && FIELD_CHECKS.newPassword("ab1") === "Use at least 8 characters",
        "password rules name the missing part",
    );
    const parsed = signUpSchema.safeParse({ fullName: "Ankit", email: "  Ankit@Invuric.COM ", password: "abcdefg1" });
    assert(parsed.success && parsed.data.email === "ankit@invuric.com", "email trimmed and stored in lowercase");

    /* ---------------- M01.08 defaults from the country ---------------- */
    const india = workspaceDefaultsFor("IN");
    assert(
        india.workingDays.join() === "mon,tue,wed,thu,fri" &&
            india.workingHours.start === "09:00" &&
            india.workingHours.end === "18:00" &&
            india.checkInTime === "10:00" &&
            india.reportDay === "fri",
        "M01.08 test 1: India gets Monday to Friday, 09:00 to 18:00, check in 10:00, report Friday",
    );
    const uae = workspaceDefaultsFor("AE");
    assert(uae.workingDays.join() === "mon,tue,wed,thu,fri" && uae.reportDay === "fri", "M01.08 test 2: UAE gets its own week (Monday to Friday since 2022)");
    const saudi = workspaceDefaultsFor("SA");
    assert(saudi.workingDays.join() === "mon,tue,wed,thu,sun" && saudi.reportDay === "thu", "Sunday to Thursday country: those days, report Thursday");
    assert(workspaceDefaultsFor("IR").reportDay === "wed", "Saturday to Wednesday country: report on its last working day");
    assert(countryFromTimezone("Asia/Kolkata") === "IN" && countryFromTimezone("Asia/Calcutta") === "IN", "country guessed from the browser time zone");

    const settings = WorkspaceSettings.parse({ workingDays: ["mon"], checkInTime: "10:00", reportDay: "mon" });
    assert(settings.ok && settings.value.toJSON().workingHours.start === "09:00", "older settings without hours get 09:00 to 18:00");
    const badHours = WorkspaceSettings.parse({ workingDays: ["mon"], workingHours: { start: "18:00", end: "09:00" }, checkInTime: "10:00", reportDay: "mon" });
    assert(!badHours.ok, "a day that ends before it starts is refused");

    const details = (over: Record<string, string>) =>
        companyDetailsSchema.safeParse({ name: "Acme", website: "", country: "IN", timezone: "Asia/Kolkata", ...over });
    const empty = details({ name: "" });
    assert(!empty.success && empty.error.issues[0].message === "Enter your company name.", "M01.08 test 4: empty company name has a message");
    assert(!details({ name: "x".repeat(81) }).success && details({ name: "Ab" }).success, "company name is 2 to 80 characters");
    assert(!details({ country: "" }).success && !details({ country: "ZZ" }).success, "country is required and must be real");
    assert(!details({ website: "not a site" }).success && details({ website: "invuric.com" }).success, "website, if given, must be valid");
    assert(details({}).success && details({ industry: "", sizeBand: "" }).success, "industry and size are optional");
    assert(websiteDomainOf("https://www.Invuric.com/about") === "invuric.com", "website domain kept for duplicate checks");

    /* ---------------- M01.01 to M01.04 auth service ---------------- */
    const limiter = new MemoryLimiter();
    let existingVerified = false;
    let passwordOk = false;
    let signedOutOthers = 0;
    const gateway: AuthGateway = {
        currentUser: async () => null,
        signUp: async () => ok({ needsVerification: true, existingVerified }),
        signIn: async () => (passwordOk ? ok(null) : fail("invalid_credentials", "Incorrect email or password.")),
        resendVerification: async () => ok(null),
        requestPasswordReset: async () => ok(null),
        updatePassword: async () => ok(null),
        exchangeEmailLinkCode: async () => ok(null),
        signOut: async () => undefined,
        signOutOthers: async () => void signedOutOthers++,
        startOAuth: async () => ok({ url: "https://login.microsoftonline.com/x" }),
    };
    const outbox: { to: string; subject: string; html: string }[] = [];
    const sender: EmailSender = { kind: "log", send: async (e) => (outbox.push({ to: e.to, subject: e.subject, html: e.html }), ok({ providerId: null })) };
    const immediate: EmailQueue = {
        durable: false,
        queue: async (_c, e) => ok({ ...e, id: "e1", sendAfter: new Date(0).toISOString(), status: "pending" }),
        mark: async () => undefined,
        due: async () => [],
    };
    const notifications = new NotificationService(
        { create: async () => [], recipientEmails: async () => [], inbox: async () => [], unreadCount: async () => 0, markRead: async () => undefined },
        immediate,
        sender,
        "https://app.hourswise.test",
    );
    const auth = new AuthService(gateway, limiter, notifications, "https://app.hourswise.test", { microsoft: false, google: false });
    const person = { fullName: "Ankit", email: "ankit@invuric.com", password: "abcdefg1" };

    const fresh = await auth.signUp(person, "device-a");
    assert(fresh.ok && fresh.data.needsVerification && outbox.length === 0, "M01.01: new email creates an unverified account and shows Check your email");
    existingVerified = true;
    const again = await auth.signUp(person, "device-a");
    assert(again.ok && again.data.needsVerification, "M01.01 test 4: existing verified email shows the same Check your email screen");
    assert(
        outbox.length === 1 && outbox[0].to === "ankit@invuric.com" && outbox[0].html.includes("Sign in") && outbox[0].html.includes("Reset password"),
        "M01.01 test 4: the email received offers Sign in and Reset password",
    );
    existingVerified = false;
    for (let i = 0; i < 3; i++) await auth.signUp(person, "device-a");
    const sixth = await auth.signUp(person, "device-a");
    assert(
        !sixth.ok && sixth.error.message === "Too many attempts. Try again in a few minutes.",
        "M01.01: more than 5 sign ups from one device in an hour are paused",
    );
    assert((await auth.signUp(person, "device-b")).ok, "another device is not affected");

    for (let i = 1; i <= 4; i++) {
        const r = await auth.signIn({ email: "Priya@flick.io", password: "wrong" });
        assert(!r.ok && r.error.code === "invalid_credentials", `wrong password ${i}: the same "couldn't sign you in" message`);
    }
    const fifth = await auth.signIn({ email: "priya@flick.io", password: "wrong" });
    assert(
        !fifth.ok && fifth.error.code === "paused" && (fifth.retryAfter ?? 0) > 0,
        "M01.03 test 3: after 5 wrong passwords sign in pauses and says how long",
    );
    passwordOk = true;
    const blocked = await auth.signIn({ email: "priya@flick.io", password: "right1234" });
    assert(!blocked.ok && blocked.error.code === "paused", "even the right password waits out the pause");
    limiter.counts.clear();
    assert((await auth.signIn({ email: "priya@flick.io", password: "right1234" })).ok, "after the pause, the right password works");

    await auth.updatePassword("newpass123");
    assert(signedOutOthers === 1, "M01.04: saving a new password signs out every other device");
    for (let i = 0; i < LIMITS.resetEmailsPerHour + 2; i++)
        assert((await auth.requestPasswordReset("x@y.z")).ok, `reset request ${i + 1} always gets the same answer`);
    const oauth = await auth.startOAuth("microsoft", "/home", "/log-in");
    assert(!oauth.ok && oauth.error.message.includes("Microsoft sign in isn't available yet"), "M01.05: Microsoft stays off until its registration exists");

    /* ---------------- M01.03.S3 current workspace ---------------- */
    const m = (id: string, kind: "internal" | "client"): Membership => ({
        companyId: id,
        companyName: id,
        logoUrl: null,
        kind,
        role: kind === "client" ? "executive" : "member",
        clientOrgName: null,
        welcomed: true,
        unread: 0,
        deletedAt: null,
    });
    let memberships: Membership[] = [m("a", "internal"), m("b", "internal"), m("v", "client")];
    let last: string | null = "b";
    const remembered: string[] = [];
    let draft: Awaited<ReturnType<CompanyRepository["loadSetupDraft"]>> = null;
    const companies: CompanyRepository = {
        listForCurrentUser: async () =>
            memberships
                .filter((x) => x.kind === "internal")
                .map((x) => ({
                    id: x.companyId,
                    name: x.companyName,
                    logoUrl: null,
                    country: "IN",
                    website: null,
                    industry: null,
                    sizeBand: null,
                    timezone: "Asia/Kolkata",
                    settings: {},
                    aiEnabled: true,
                    role: "member" as const,
                })),
        memberships: async () => memberships,
        lastWorkspaceId: async () => last,
        rememberWorkspace: async (id) => void remembered.push(id),
        markWelcomed: async () => undefined,
        findPossibleDuplicates: async (name) =>
            ok(name.toLowerCase().startsWith("invuric") ? [{ companyId: "a", name: "Invuric Technologies Pvt Ltd", reason: "same_name" as const }] : []),
        create: async () => ok({ id: "new" }),
        countMembers: async () => 1,
        loadSetupDraft: async () => draft,
        saveSetupDraft: async (d) => void (draft = d),
        updateCompany: async () => ok(null),
        holidays: async () => [],
        addHolidays: async () => ok(0),
        updateHoliday: async () => ok(null),
        deleteHoliday: async () => ok(null),
        members: async () => [],
        aiFeatures: async () => [],
        activeProjectPms: async () => [],
        deleteWorkspace: async () => ok(null),
        restoreWorkspace: async () => ok({ already: false }),
    };
    let page: Awaited<ReturnType<WebsiteReader["read"]>> = ok({
        url: "https://invuric.com",
        title: "Invuric",
        text: "Invuric Technologies builds software in Pune, India.",
        logoUrl: "https://invuric.com/logo.png",
    });
    const reader: WebsiteReader = { read: async () => page };
    let aiAnswer: AIResult<unknown> = {
        ok: true,
        model: "m",
        usage: { inputTokens: 1000, outputTokens: 100 },
        data: {
            isCompanySite: true,
            name: { value: "Invuric Technologies", confidence: "high" },
            industry: { value: "Software and IT services", confidence: "high" },
            country: { value: "IN", confidence: "high" },
            sizeBand: { value: "11 to 50", confidence: "low" },
        },
    };
    const runs: { complimentary: boolean; credits: number }[] = [];
    const provider: AIProvider = {
        isConfigured: true,
        askText: async () => ({ ok: false, reason: "error", message: "" }),
        askJSON: async <T>() => aiAnswer as AIResult<T>,
    };
    const limits = new LimitsService({ planFor: async () => null, usage: async () => ({}) });
    const ai = new AIService(provider, { record: async (r) => void runs.push({ complimentary: r.complimentary, credits: r.credits }) }, limits);
    const joinRequests = { request: async () => ok({ id: "r1", already: false }), cancel: async () => true, mine: async () => [] };
    const workspaces = new WorkspaceService(companies, joinRequests, ai, reader, new MemoryLimiter());
    const user = { id: "u1", email: "ankit@invuric.com", fullName: "Ankit", emailVerified: true };

    const chosen = await workspaces.current("a");
    assert(chosen.kind === "internal" && chosen.company.id === "a", "the workspace asked for opens");
    const lastUsed = await workspaces.current(null);
    assert(lastUsed.kind === "internal" && lastUsed.company.id === "b", "M01.03: otherwise the last used workspace opens");
    const stale = await workspaces.current("gone");
    assert(stale.kind === "internal" && stale.company.id === "b", "a workspace the person left is ignored");
    assert((await workspaces.current("v")).kind === "client", "choosing a client portal opens the portal");
    memberships = [m("v", "client")];
    last = null;
    assert((await workspaces.current(null)).kind === "client", "M01.06.S2: a person who is only a client user lands in their portal");
    memberships = [];
    assert((await workspaces.current(null)).kind === "none", "no workspace yet: Welcome");
    memberships = [m("a", "internal"), m("b", "internal")];
    const switched = await workspaces.switchTo("b");
    assert(switched.ok && remembered.at(-1) === "b", "M01.03.S3: switching remembers the choice for next sign in");
    assert(!(await workspaces.switchTo("x")).ok, "cannot switch into a workspace the person isn't in");

    /* ---------------- M01.08 and M01.09 setup ---------------- */
    const detailsInput: CompanyDetails = {
        name: "invuric technologies pvt ltd",
        website: "",
        country: "IN",
        timezone: "Asia/Kolkata",
        industry: "",
        sizeBand: "",
        logoUrl: "",
    };
    const dup = await workspaces.submitDetails(user, detailsInput, false);
    assert(dup.ok && dup.data.duplicates[0]?.name === "Invuric Technologies Pvt Ltd", "M01.09 test 1: a matching company is offered as a possible duplicate");
    const saved = draft as SetupDraft | null;
    assert(
        saved?.step === 2 && saved.details.name === "invuric technologies pvt ltd",
        "M01.08 test 3: step 1 is saved, so leaving and coming back resumes at step 2",
    );
    const different = await workspaces.submitDetails(user, detailsInput, true);
    assert(different.ok && different.data.duplicates.length === 0, "This is a different company: setup carries on");
    const created = await workspaces.create(user, detailsInput, workspaceDefaultsFor("IN"));
    assert(created.ok, "M01.08: workspace created from both steps");
    const unverified = await workspaces.create({ ...user, emailVerified: false }, detailsInput, workspaceDefaultsFor("IN"));
    assert(!unverified.ok, "an unverified account cannot create a workspace");

    /* ---------------- M01.08.S2 fill from website ---------------- */
    const filled = await workspaces.fillFromWebsite(user, "invuric.com");
    assert(
        filled.ok && filled.data.name === "Invuric Technologies" && filled.data.country === "IN" && filled.data.industry === "Software and IT services",
        "M01.08.S2 test 1: name, industry and country found",
    );
    assert(filled.ok && filled.data.sizeBand === undefined, "low confidence: the field is left empty rather than guessed");
    assert(runs.at(-1)?.complimentary === true, "Fill from website is complimentary: AI credits do not change");
    const linkedin = await workspaces.fillFromWebsite(user, "linkedin.com/company/invuric");
    assert(
        !linkedin.ok && linkedin.error.message === "This doesn't look like a company website.",
        "M01.08.S2 test 4: a LinkedIn page is not a company website",
    );
    aiAnswer = {
        ok: true,
        model: "m",
        data: {
            isCompanySite: false,
            name: { value: null, confidence: "low" },
            industry: { value: null, confidence: "low" },
            country: { value: null, confidence: "low" },
            sizeBand: { value: null, confidence: "low" },
        },
    };
    const parked = await workspaces.fillFromWebsite(user, "parked-domain.com");
    assert(!parked.ok && parked.error.code === "not_company", "a parked domain is not a company website: nothing filled");
    page = fail("unreachable", "We couldn't read that website. You can fill the details in below.");
    const unreachable = await workspaces.fillFromWebsite(user, "made-up-domain-xyz.com");
    assert(
        !unreachable.ok && unreachable.error.message.startsWith("We couldn't read that website"),
        "M01.08.S2 test 3: an unreachable site shows a plain message",
    );
    // Four uses so far (LinkedIn is refused before it counts); the fifth works, the sixth is refused.
    await workspaces.fillFromWebsite(user, "another.com");
    await workspaces.fillFromWebsite(user, "another.com");
    const sixthFill = await workspaces.fillFromWebsite(user, "another.com");
    assert(!sixthFill.ok && sixthFill.error.code === "limit", "Fill from website is limited to 5 uses per setup");

    /* ---------------- M01.06 invitations ---------------- */
    const token = "A".repeat(43);
    let invite: Invitation = {
        status: "sent",
        kind: "internal",
        email: "priya@flick.io",
        role: "member",
        clientRole: null,
        workspaceId: "a",
        workspaceName: "Acme",
        workspaceLogo: null,
        clientOrgName: null,
        inviterName: "Ankit",
        projects: [],
        hasAccount: false,
    };
    let confirmed = 0;
    let accepted = 0;
    const invitations: InvitationRepository = {
        preview: async () => invite,
        confirmInvitedEmail: async () => (confirmed++, true),
        accept: async () => (accepted++, { ok: true, kind: "internal", companyId: "a", already: false }),
        respond: async () => ({ ok: true }),
    };
    passwordOk = true;
    const service = new InvitationService(invitations, gateway);
    assert((await service.preview("short")) === null, "a malformed invite link is refused before any lookup");
    const joined = await service.signUpAndAccept(token, { fullName: "Priya", password: "abcdefg1" });
    assert(joined.ok && joined.data.ok && confirmed === 1 && accepted === 1, "M01.06 test 1: sign up from an invite needs no verification and joins at once");
    invite = { ...invite, hasAccount: true };
    const hasAccount = await service.signUpAndAccept(token, { fullName: "Priya", password: "abcdefg1" });
    assert(!hasAccount.ok && hasAccount.error.code === "has_account", "an invited email with an account is sent to sign in instead");
    invite = { ...invite, hasAccount: false, status: "expired" };
    assert(!(await service.signUpAndAccept(token, { fullName: "Priya", password: "abcdefg1" })).ok, "an expired invite cannot be used to sign up");

    /* ---------------- Website reader safety ---------------- */
    assert(
        ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.16.0.5", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "::ffff:10.0.0.1", "0.0.0.0"].every(
            isPrivateAddress,
        ),
        "private, local and internal addresses are refused",
    );
    assert(!["8.8.8.8", "104.18.1.1", "2606:4700::1"].some(isPrivateAddress), "public addresses are allowed");
    const extracted = extractPage(
        `<html><head><title>Invuric &amp; Co</title><meta name="description" content="We build software"><link rel="apple-touch-icon" href="/icon.png"></head><body><script>evil()</script><a href="/about-us">About</a><p>Hello   world</p></body></html>`,
        new URL("https://invuric.com"),
    );
    assert(
        extracted.title === "Invuric & Co" && extracted.logoUrl === "https://invuric.com/icon.png" && extracted.aboutHref === "/about-us",
        "title, logo and About page found",
    );
    assert(
        !extracted.text.includes("evil") && extracted.text.includes("Description: We build software") && extracted.text.includes("Hello world"),
        "scripts dropped; text kept as data",
    );
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
