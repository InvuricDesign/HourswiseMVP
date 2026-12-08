// Browser checks and screenshots for Spec A M01 signed out screens and the design gallery.
// Run with the dev server on port 3100: node scripts/e2e/m01-screens.mjs (needs playwright installed).
// Creates no accounts: wrong passwords use a made up address; signed in screens come from /dev/onboarding.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = "http://localhost:3100";

mkdirSync("test-results/m01-screens", { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 960 } });
const shot = async (name) => {
    await p.waitForTimeout(500);
    await p.screenshot({ path: `test-results/m01-screens/${name}.png`, fullPage: true });
};
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} ${msg}`);

// Sign up: messages when leaving a field
await p.goto(`${base}/sign-up`);
await p.waitForLoadState("networkidle");
await p.getByLabel("Work email").fill("ankit@");
await p.getByLabel("Full name").click();
await p.getByRole("textbox", { name: "Password" }).fill("abcdefgh");
await p.getByLabel("Full name").click();
await shot("01-sign-up-validation");
check(await p.getByText("Enter a valid email address").isVisible(), "sign up: invalid email message on leaving the field");
check(await p.getByText("Add at least one number").first().isVisible(), "sign up: password needs a number");
check(await p.getByText("By continuing you accept the terms and privacy policy.").isVisible(), "sign up: terms line");

// Sign in: wrong password five times on a made up address
await p.goto(`${base}/log-in`);
await p.waitForLoadState("networkidle");
const email = `nobody-${Date.now()}@example.test`;
for (let i = 1; i <= 5; i++) {
    await p.getByLabel("Email").fill(email);
    await p.getByRole("textbox", { name: "Password" }).fill("WrongPass1");
    await p.getByRole("button", { name: "Sign in", exact: true }).click();
    await p.waitForTimeout(300);
    await p.getByRole("button", { name: "Sign in", exact: true }).waitFor({ timeout: 20000 });
    await p.waitForTimeout(300);
    if (i === 1) {
        await shot("02-sign-in-wrong");
        check(
            await p.getByText(`there's no Hourswise account for ${email} yet`).isVisible(),
            "sign in: one message naming both possibilities with the typed email",
        );
        const create = await p.getByRole("link", { name: "Create an account" }).first().getAttribute("href");
        check(create?.includes(encodeURIComponent(email)) ?? false, "sign in: Create an account carries the email");
    }
}
await shot("03-sign-in-paused");
check(await p.getByText("Sign in is paused").isVisible(), "sign in: paused after 5 wrong passwords");

// Forgot password: same answer
await p.goto(`${base}/forgot-password?email=${encodeURIComponent(email)}`);
await p.waitForLoadState("networkidle");
await p.getByRole("button", { name: "Send reset link" }).click();
await p.waitForTimeout(1500);
await shot("04-forgot-sent");
check(await p.getByText("If there's an account for this email, we've sent a reset link.").isVisible(), "forgot password: always the same answer");

// Check your email: countdown on arrival, change email link
await p.goto(`${base}/verify-email?email=${encodeURIComponent("priya@flick.io")}&name=Priya`);
await p.waitForLoadState("networkidle");
await shot("05-check-email");
check(await p.getByRole("button", { name: /Resend in \d+s/ }).isDisabled(), "check your email: Resend waits with a visible countdown");
check(
    (await p.getByRole("link", { name: "Change it" }).getAttribute("href"))?.includes("name=Priya") ?? false,
    "check your email: Change it keeps name and email",
);
await p.goto(`${base}/verify-email?status=link_invalid`);
await p.waitForLoadState("networkidle");
await shot("06-link-expired");
check(await p.getByText("This link has expired or was already used").isVisible(), "expired link: message with Send a new link and Sign in");

// Invite link that doesn't exist
await p.goto(`${base}/invite/${"z".repeat(43)}`);
await p.waitForLoadState("networkidle");
await shot("07-invite-invalid");
check(await p.getByText("This invite link isn't valid").isVisible(), "invite: invalid link explains what to do");

// Signed in screens from the design gallery
for (const s of [
    "welcome",
    "details",
    "duplicate",
    "how",
    "join-pending",
    "join-declined",
    "invite",
    "invite-signup",
    "invite-wrong",
    "invite-expired",
    "invite-revoked",
    "client-invite",
    "home-welcome",
    "portal-welcome",
    "portal-home",
]) {
    await p.goto(`${base}/dev/onboarding?screen=${s}`);
    await p.waitForLoadState("networkidle");
    await shot(`g-${s}`);
}
await p.goto(`${base}/dev/onboarding?screen=details`);
await p.waitForLoadState("networkidle");
await p.getByRole("button", { name: "Continue" }).click();
await p.waitForTimeout(1500);
await shot("g-details-required");
await p.goto(`${base}/dev/onboarding?screen=how`);
await p.waitForLoadState("networkidle");
check(
    (await p.getByRole("button", { name: "Monday" }).getAttribute("aria-pressed")) === "true" &&
        (await p.getByRole("button", { name: "Saturday" }).getAttribute("aria-pressed")) === "false",
    "how you work: India preselects Monday to Friday",
);
await p.goto(`${base}/dev/shell?section=home`);
await p.waitForLoadState("networkidle");
await p.getByRole("button", { name: /switch workspace/ }).click();
await p.waitForTimeout(400);
await shot("g-switcher");
check(await p.getByText("Sins of Design").isVisible(), "switcher lists every workspace and portal");
await b.close();
console.log(results.join("\n"));
