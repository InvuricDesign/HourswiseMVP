// Spec D M19 screens in the design gallery: Plan and usage, limit messages with Request an upgrade, the Hourswise admin.
// Run with the dev server on port 3100: node scripts/e2e/m19-screens.mjs
import { chromium } from "playwright";

const shell = "http://localhost:3100/dev/shell?section=";
const onboarding = "http://localhost:3100/dev/onboarding?screen=";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let failed = 0;
const check = (ok, msg) => {
    console.log(ok ? "ok" : "FAIL", msg);
    if (!ok) failed++;
};
const go = (url) => page.goto(url, { waitUntil: "networkidle" });
const seen = (l) =>
    l
        .first()
        .waitFor({ timeout: 4000 })
        .then(
            () => true,
            () => false,
        );
const dialog = () => page.getByRole("dialog");

// M19.02 Plan and usage.
await go(shell + "settings&tab=plan");
const limits = page.getByRole("list", { name: "Limits" });
check(await seen(page.getByRole("heading", { name: "Free plan" })), "M19.02: the plan name");
check((await limits.getByRole("listitem").count()) === 6, "M19.02: every limit is listed");
check(await seen(limits.getByText("1 of 2 used, 1 left")), "M19.02: each limit with used and remaining");
check(await seen(limits.getByText("6 used, no limit")), "unlimited limits show what is used");
check(await seen(page.getByText(/AI credits reset on/)), "M19.02: the next reset date");
check(await seen(page.getByRole("list", { name: "Credits by feature" }).getByText("Reading documents")), "M19.02: AI credits by feature");
check(await seen(page.getByRole("list", { name: "Credits by project" }).getByText("Flick Connect")), "M19.02: AI credits by project");
check((await page.getByRole("list", { name: "Earlier periods" }).getByRole("listitem").count()) === 3, "M19.02: the last 3 periods for comparison");
check(await seen(page.getByRole("list", { name: "Plan history" }).getByText(/Early tester/)), "M19.01.S2: plan changes show with the reason");
await page.getByRole("button", { name: "Request an upgrade" }).click();
check(await seen(dialog().getByText(/current usage/)), "M19.03: Request an upgrade sends the workspace's usage");
await page.keyboard.press("Escape");

// M19.03 near and at a limit.
await go(shell + "settings-near");
check(await seen(page.getByRole("status").getByText(/Active projects: limit reached/)), "M19.03: Plan and usage flags a reached limit");
check(await seen(page.getByRole("status").getByText(/AI credits this period: over 80% used/)), "M19.03: and a limit over 80%");
check(await seen(page.getByText(/Nothing you already have is locked/)), "M19.03: nothing already created is locked");

await go(shell + "new-project-limit");
check(await seen(page.getByText(/2 of 2 active projects/)), "M19.03: the limit message says what the limit is and what is used");
check(await seen(page.getByText(/Archive or close a project to make room/)), "M19.03: for projects, archive or close");
await page.getByRole("button", { name: "Request an upgrade" }).click();
await dialog().getByRole("button", { name: "Send request" }).click();
check(await seen(dialog().getByText("Preview only: nothing is sent.")), "M19.03: the request can be sent from the limit screen");
await page.keyboard.press("Escape");

// Help menu.
await go(shell + "home");
await page.getByRole("button", { name: "Help" }).click();
await page.getByRole("menuitem", { name: "Request an upgrade" }).click();
check(await seen(dialog().getByRole("heading", { name: "Request an upgrade" })), "M19.03: Request an upgrade from the Help menu opens in the app");
await page.keyboard.press("Escape");

// M19.01.S2 Hourswise admin.
await go(onboarding + "hourswise-admin");
check(await seen(page.getByRole("heading", { name: "Workspace plans" })), "M19.01.S2: the Hourswise admin screen");
check(
    await seen(page.getByRole("list", { name: "Usage of Invuric Technologies" }).getByText("4 of 5")),
    "M19.01.S2: each workspace's usage against its limits",
);
const editor = page.getByRole("group", { name: "Change plan" }).or(page.locator('[aria-label="Change plan"]'));
check(await seen(editor.getByRole("combobox", { name: "AI credits per period setting" })), "M19.01.S2: overrides per limit");
await editor.getByRole("button", { name: "Save and log" }).click();
check(await seen(editor.getByText("Say why you are changing the plan.")), "M19.01.S2: a change needs a reason");
await editor.getByPlaceholder(/early tester/i).fill("Pilot");
await editor.getByRole("button", { name: "Save and log" }).click();
check(await seen(editor.getByText("Preview only: nothing is saved.")), "M19.01.S2: saved with a reason");

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
