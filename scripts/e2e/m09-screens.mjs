// Spec C Part 4 screens in the design gallery: log, meeting notes, actions, priority board, gaps, My work order.
// Run with the dev server on port 3100: node scripts/e2e/m09-screens.mjs
import { chromium } from "playwright";

const base = "http://localhost:3100/dev/shell?section=";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let failed = 0;
const check = (ok, msg) => {
    console.log(ok ? "ok" : "FAIL", msg);
    if (!ok) failed++;
};
const go = (s) => page.goto(base + s, { waitUntil: "networkidle" });
const seen = (l) =>
    l
        .first()
        .waitFor({ timeout: 4000 })
        .then(
            () => true,
            () => false,
        );

// M09.01 Decision and Meeting Log.
await go("communication");
check(await page.getByRole("link", { name: "Communication" }).isVisible(), "projects have a Communication section");
check(
    (await seen(page.getByText("Use Stripe for payments"))) && (await seen(page.getByRole("link", { name: /Flick SOW v2\.pdf/ }))),
    "a decision shows its source document link",
);
check(await seen(page.locator("[data-log-entry=meeting]").getByText("Launch checkout on 15 January")), "decisions from a meeting sit under it");
check(await seen(page.getByText(/Applied plan change/)), "an Apply now change is logged as a decision");
await page.getByRole("button", { name: "Show notes" }).click();
check(await seen(page.getByText("Priya to send revised wireframes by Friday.")), "meeting notes open in place");
await page.getByRole("button", { name: "Log a decision" }).first().click();
await page.getByRole("button", { name: "Save decision" }).click();
check(await seen(page.getByText("Say what was decided.")), "a decision needs what was decided");
await page.keyboard.press("Escape");
await go("communication-empty");
check(await seen(page.getByText("No meetings or decisions yet")), "an empty log explains itself");

// M09.02 Actions and meeting notes.
await go("team-actions");
check((await page.locator("[data-action-row]").count()) === 4, "the Actions tab lists open actions, and those waiting for confirmation");
check((await seen(page.getByText(/Overdue,/))) && (await seen(page.getByText("Not on the project"))), "overdue actions and unknown owners are marked");
await page.getByRole("button", { name: "Add meeting notes" }).click();
await page.getByPlaceholder("For example: Weekly sync with Flick").fill("Weekly sync");
await page.getByPlaceholder("Paste the meeting notes here").fill("Priya to send revised wireframes by Friday. We agreed to launch checkout on 15 Jan.");
await page.getByRole("button", { name: "Extract actions" }).click();
check(
    await seen(page.getByText('From the notes: "Priya to send revised wireframes by Friday"')),
    "M09.02 AC: an action for Priya is suggested with the line quoted",
);
check((await page.getByRole("combobox", { name: /Owner of Send revised wireframes/ }).inputValue()) === "u3", "her name is matched to her on the project");
await page.getByRole("button", { name: "Save meeting" }).click();
check(await seen(page.getByText("This is a preview. Nothing is saved.")), "the meeting saves with the kept items");
await page.keyboard.press("Escape");
await go("team-actions");
await page.getByRole("button", { name: "Add to plan" }).first().click();
check(await seen(page.getByRole("button", { name: "Build" })), "Add to plan asks which phase");
await go("team-actions-empty");
check(await seen(page.getByText("No action items yet")), "no actions explains how they arrive");

// M09.04 Priority Board.
await go("team-priorities");
for (const col of ["Now", "Next", "Later"]) check(await page.getByRole("region", { name: col }).isVisible(), `the board has ${col}`);
const now = page.getByRole("region", { name: "Now" });
check((await now.locator("[data-board-card]").first().getAttribute("aria-label")) === "Launch checklist", "a card the PM placed stays first");
check((await seen(now.getByText("Critical path"))) && (await seen(now.getByText(/Overdue, was due/))), "Now holds overdue and critical path work, marked");
await now.getByRole("button", { name: "Move Checkout page design up" }).click();
check((await now.locator("[data-board-card]").nth(0).getAttribute("aria-label"))?.startsWith("Checkout page design"), "the PM reorders without dragging too");

// My work follows the board.
await go("my-work");
check(
    (await page.getByRole("heading", { name: /^Today/ }).isVisible()) &&
        (await page.getByRole("heading", { name: /^Upcoming/ }).isVisible()) &&
        (await page.getByRole("heading", { name: /^Waiting on others/ }).isVisible()),
    "My work has Today, Upcoming and Waiting on others",
);
const firstToday = page
    .locator("section", { has: page.getByRole("heading", { name: /^Today/ }) })
    .locator("[data-my-work-item]")
    .first();
check((await firstToday.innerText()).includes("Wireframes"), "Today follows the PM's order");
check(
    (await seen(page.getByText("Send Charito the revised sitemap"))) &&
        (await seen(page.getByRole("button", { name: /Mark Send Charito the revised sitemap done/ }))),
    "action items sit in My work and are marked done in place",
);

// M09.05 Gaps.
await go("team-gaps");
check((await page.locator("[data-gap]").count()) === 5, "gaps are listed by rule");
check(await seen(page.getByText("Build checkout hasn't started, though Checkout page design is done")), "a stalled handoff names both tasks");
await page.getByRole("button", { name: "Reply" }).click();
await page.getByRole("textbox", { name: "Reply" }).fill("Yes, skip them");
await page.getByRole("button", { name: "Send reply" }).click();
check(await seen(page.getByText("This is a preview. Nothing is saved.")), "each gap has one fix");
await page.locator("[data-gap=overloaded_owner]").getByRole("button", { name: "Reassign" }).click();
check(await seen(page.getByRole("radio", { name: /Ananya Iyer/ })), "an overloaded owner's work can be reassigned from the gap");
await page.keyboard.press("Escape");
await go("team-gaps-empty");
check(await seen(page.getByText("No coordination gaps")), "no gaps explains what would show");

// Check-in questions get a reply.
await go("progress-check-ins");
await page.getByRole("button", { name: /Priya Nair/ }).click();
check(await seen(page.getByRole("textbox", { name: "Reply to Priya Nair" })), "the PM replies to a check-in question");

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
