// Spec D Part 1 screens in the design gallery: the client portal (M14) on desktop and on a phone.
// Run with the dev server on port 3100: node scripts/e2e/m14-screens.mjs
import { chromium } from "playwright";

const base = "http://localhost:3100/dev/onboarding?screen=";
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
const PREVIEW = "This is a preview. Nothing is sent.";

// M14.01 Portal home.
await go("portal-home");
check(await seen(page.getByText("Invuric Technologies").first()), "the vendor's brand leads the portal");
check(await seen(page.getByText("Powered by")), "Hourswise stays small: Powered by");
const cards = page.locator("[data-portal-action]");
check((await cards.count()) === 6, "every open request across projects is listed");
check(await seen(cards.first().getByText(/Overdue, was due/)), "M14.01 AC: overdue requests come first");
check(await seen(page.getByText("for Paul Tan")), "requests for others in my team show whose they are");
check((await page.locator("[data-portal-project]").count()) === 2, "one card per project");
check(await seen(page.locator("[data-portal-project]").first().getByText("Needs attention")), "each project shows its status in client words");
check(await seen(page.getByText("4 requests for your team")), "and how many requests wait on the team");
await go("portal-empty");
check(await seen(page.getByText("Your projects will show here")), "an empty portal explains itself");

// M14.02 Status and timeline.
await go("portal-project");
check(await seen(page.getByText("Where it stands")), "the Status tab says where the project stands");
check(await seen(page.getByText("38% done, 46% planned by now")), "progress shows planned against actual");
check(await seen(page.getByText(/Designs signed off moved from/)), "M14.02 AC: reasons are in plain, client visible words");
check(await seen(page.getByText("Status updated", { exact: false })), "the status shows its age");
check(await seen(page.getByText("Waiting on your team").first()), "client visible blockers show");
check(await seen(page.getByText("Moved")), "a moved milestone is marked");
await page.getByRole("link", { name: "Timeline" }).click();
await page.waitForLoadState("networkidle");
await seen(page.locator("[data-timeline-row]"));
check((await page.locator("[data-timeline-row]").count()) === 7, "M14.02.S2: the timeline shows phases, milestones and deliverables");

// M14.03 to M14.05 Actions.
await page.getByRole("link", { name: /Your actions/ }).click();
await page.waitForLoadState("networkidle");
const upload = page.locator("[data-portal-action]").filter({ hasText: "Brand guidelines" });
check(await seen(upload.getByText("The team is waiting on this")), "an action says what it holds up");
await upload.getByRole("button", { name: "Upload or share" }).click();
check(await seen(page.getByRole("dialog").getByText("Or a link to where it's shared")), "M14.04: upload a file or mark it shared elsewhere with a link");
await page.getByRole("dialog").getByRole("button", { name: "Send" }).click();
check(await seen(page.getByRole("dialog").getByText(PREVIEW)), "sending from the gallery saves nothing");
await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
const approve = page.locator("[data-portal-action]").filter({ hasText: "Apple Pay" });
check(await seen(approve.getByText("Version 1")), "M14.05: an approval names the exact version");
await approve.getByRole("button", { name: "Reject" }).click();
const send = page.getByRole("dialog").getByRole("button", { name: "Send" });
check(await send.isDisabled(), "M14.05: a rejection needs a reason");
await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
const info = page.locator("[data-portal-action]").filter({ hasText: "Answer 2 questions" });
await info.getByRole("button", { name: "Answer" }).click();
check(
    await seen(page.getByRole("dialog").getByText("Which payment providers must checkout support at launch?")),
    "M14.03: information requests list each question",
);
await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
check(await seen(page.getByText(/You sent this/)), "something already sent waits for the team to confirm");
check(await seen(page.getByRole("button", { name: "Reassign" })), "M14.03: a Client Executive can reassign a request");

// Documents, reports, changes.
await page.getByRole("link", { name: "Documents" }).click();
await page.waitForLoadState("networkidle");
await seen(page.locator("[data-portal-document]"));
check((await page.locator("[data-portal-document]").count()) === 2, "shared documents and the client's uploads are listed");
check(await seen(page.getByText("From your team")), "the client's own uploads are marked");
await page.getByRole("link", { name: "Reports and demos" }).click();
await page.waitForLoadState("networkidle");
check(await seen(page.getByText("No reports or demos shared yet")), "reports and demos explain what will show there");
await page.getByRole("link", { name: "Changes" }).click();
await page.waitForLoadState("networkidle");
check(await seen(page.getByText("Sent for your approval")), "M14.08: change status is in client words");
check(await seen(page.getByText("Asked by your team")), "the client's own requests are marked");
await page.getByRole("button", { name: "Request a change" }).first().click();
check(await seen(page.getByRole("dialog").getByText("How urgent is it?")), "M14.08: request a change with what, why, urgency and files");
await page.getByRole("dialog").getByLabel("What would you like to change?").fill("Dark mode");
await page.getByRole("dialog").getByRole("button", { name: "Send request" }).click();
check(await seen(page.getByRole("dialog").getByText(PREVIEW)), "the gallery sends nothing");

await go("portal-project-empty&tab=timeline");
check(await seen(page.getByText("No timeline yet")), "a project without a plan explains its timeline");

// M14.07 Preview as client.
await go("portal-preview");
check(await seen(page.getByText(/Previewing as Charito Reyes/)), "M14.07: Preview as client says whose view it is and that it is read only");

// M14.05 away and backup.
await go("portal-settings");
check(await seen(page.getByText("When you're away")), "Approvers set away dates");
check(await seen(page.getByLabel("Backup approver")), "and a backup approver");

// Phone.
await page.setViewportSize({ width: 390, height: 844 });
await go("portal-home");
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
check(!overflow, "the portal home fits a phone without sideways scrolling");
check(await seen(page.locator("[data-portal-action]").first().getByRole("button")), "actions are usable on a phone");
await go("portal-project");
check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), "a project fits a phone");

// The team's side: client actions in Team, Actions (M14.03, M14.04).
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto("http://localhost:3100/dev/shell?section=team-actions", { waitUntil: "networkidle" });
check(await seen(page.getByText("Waiting for you to confirm")), "M14.04: what the client shared waits for the PM");
await page.getByRole("button", { name: "Test accounts for the staging app", exact: true }).click();
check(await seen(page.getByRole("dialog").getByText("Link they shared")), "the PM sees the link and note before confirming");
check(await seen(page.getByRole("dialog").getByRole("button", { name: "Confirm received" })), "M14.04 AC: Confirm received");
await page.keyboard.press("Escape");
await page.getByRole("combobox", { name: "Owner" }).selectOption("client");
check((await page.locator("[data-action-row]").count()) === 2, "Client actions filter shows only client actions");

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
