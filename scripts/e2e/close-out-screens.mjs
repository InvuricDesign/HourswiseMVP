// Close out gaps (8 Dec 2026): Home cards, start box blockers, Leadership and Team Member Home, removing a person.
// Run with the dev server on port 3100: node scripts/e2e/close-out-screens.mjs
import { chromium } from "playwright";

const shell = "http://localhost:3100/dev/shell?section=";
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

// C3: project cards.
await go(shell + "home-admin");
check(await seen(page.getByText("42% done, 50% planned")), "C3: a card shows progress against the baseline");
// C4: start box.
await page.getByRole("textbox").first().fill("What's blocked on Flick Connect?");
await page.keyboard.press("Enter");
check(await seen(page.getByText("1 open blocker on Flick Connect")), "C4: the start box lists open blockers");
check(await seen(page.getByRole("link", { name: "Waiting for brand assets from Flick" })), "C4: each blocker links to the register");

// C5: Leadership.
await go(shell + "home-leadership");
check(await seen(page.getByText("Flick Connect is at risk")), "C5: Leadership sees projects at risk");
check(await seen(page.getByText("Milestone missed: Content freeze")), "C5: Leadership sees missed milestones");
const esc = page.getByRole("region", { name: "Recent escalations" });
check(await seen(esc.getByText(/brand assets are 4 working days overdue/)), "C5: Recent escalations lists this week's escalations");

// C6: Team Member.
await go(shell + "home-member");
check(await seen(page.getByText("Your check-in for today is waiting").first()), "C6: a Team Member sees today's check-in");
check(await seen(page.getByRole("link", { name: "Answer check-in" }).first()), "C6: with a way to answer it");

// C7: removing a person.
await go(shell + "people");
await page.getByRole("button", { name: "Actions for Priya Shah" }).click();
const remove = page.getByRole("menuitem", { name: "Remove from workspace" });
if (await seen(remove)) {
    await remove.click();
    check(await seen(page.getByText(/4 open tasks, 1 action on/)), "C7: the Remove dialog lists open tasks and actions");
    check(await seen(page.getByRole("dialog").getByText(/Unassigned work shows/)), "C7: they can be left unassigned or handed over");
} else check(false, "C7: the Remove option opens");

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
