// Browser checks and screenshots for Spec A M04 (Home) from the design gallery.
// Run with the dev server on port 3100: node scripts/e2e/m04-screens.mjs (needs playwright installed).
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = "http://localhost:3100";
mkdirSync("test-results/m04-screens", { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 960 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const shot = async (name) => {
    await p.waitForTimeout(500);
    await p.screenshot({ path: `test-results/m04-screens/${name}.png`, fullPage: true });
};
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} ${msg}`);
const open = async (section) => {
    await p.goto(`${base}/dev/shell?section=${section}`);
    await p.waitForLoadState("networkidle");
};
const ask = async (text) => {
    await p.getByLabel(/Drop your SOW or PRD/).fill(text);
    await p.keyboard.press("Enter");
    await p.waitForTimeout(400);
};

// PM
await open("home");
await shot("01-home-pm");
check(await p.getByText("2 things need you today across 2 projects.").isVisible(), "greeting counts what needs you (M04.01)");
check((await p.getByRole("region", { name: "Getting started" }).isVisible()) && (await p.getByText("2 of 5 done").isVisible()), "PM sees five checklist items");
check(await p.getByRole("button", { name: "Draft a plan for Flick Connect" }).isVisible(), "chips from the person's state");
const sections = await p.locator("section[aria-label]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
check(
    sections.indexOf("Getting started") < sections.indexOf("Needs your attention") &&
        sections.indexOf("Needs your attention") < sections.indexOf("My projects"),
    "PM order: getting started, needs your attention, my projects",
);
check(
    await p.locator("section[aria-label='My projects'] li", { hasText: "Not enough data" }).first().isVisible(),
    "projects without a baseline show Not enough data",
);
check((await p.locator("section[aria-label='My projects'] li").count()) === 2, "PM sees their own projects by default");
await p.getByRole("region", { name: "My projects" }).getByRole("combobox").first().selectOption("all");
check((await p.locator("section[aria-label='My projects'] li").count()) === 3, "switch to all projects they can see");

// Start box answers
await ask("what's blocked on Zeta Rollout");
check(await p.getByText("I can't see a project called that.").isVisible(), "unknown project: nothing revealed");
await ask("summarise flick connect");
check(await p.getByText("Next milestone: Design sign off, 15 Jan").isVisible(), "a summary card from what Hourswise knows");
await shot("02-start-answer");
await ask("book me a flight to Goa");
check(await p.getByText("I can help with your projects in Hourswise.").isVisible(), "a request beyond Hourswise is redirected");
await ask("create a project for Flick Anticimex website redesign");
await p.waitForLoadState("networkidle");
check(p.url().includes("section=projects") || p.url().includes("/projects/new"), "create opens project creation (gallery keeps links inside it)");

// Snooze
await open("home");
await p.getByRole("button", { name: "More for 3 setup items left" }).click();
check((await p.getByRole("menuitem", { name: "Dismiss" }).count()) === 0, "setup items can be snoozed, not dismissed");
await p.getByRole("menuitem", { name: "Snooze until tomorrow" }).click();
check(!(await p.getByText("3 setup items left").isVisible()), "snoozed item is gone today");

// Admin
await open("home-admin");
await shot("03-home-admin");
check(
    (await p.getByText("Kiran Desai asked to join").isVisible()) && (await p.getByText("Close to your Free plan's projects limit").isVisible()),
    "Admin sees join requests and the plan limit",
);
check(await p.getByText("Review workspace settings").isVisible(), "Admin's sixth checklist item");

// Team Member
await open("home-member");
await shot("04-home-member");
check((await p.getByRole("region", { name: "Getting started" }).count()) === 0, "Team Members never see the checklist");
check(
    (await p.getByText("Today's check-in").isVisible()) && (await p.getByText("My work", { exact: true }).last().isVisible()),
    "Team Member: today's check-in and my work",
);
check((await p.getByRole("button", { name: /^Create a project/ }).count()) === 0, "no create chips for a Team Member who can't create");

// Leadership
await open("home-leadership");
await shot("05-home-leadership");
check(
    (await p.getByRole("region", { name: "Portfolio health" }).isVisible()) && (await p.getByText("Recent escalations").isVisible()),
    "Leadership: portfolio health and recent escalations",
);
await ask("create a project for Flick");
check(
    !p.url().includes("projects") && (await p.getByText("You can't create projects in this workspace.").isVisible()),
    "Internal Leadership has no create actions; the box says so",
);

// Empty workspace
await open("home-empty");
await shot("06-home-empty");
check(await p.getByText("Nothing needs you right now. All projects are on track.").isVisible(), "calm empty state");
check(await p.getByRole("link", { name: "Create project" }).isVisible(), "Create your first project is the first, most prominent action (M01.10)");

await p.setViewportSize({ width: 390, height: 844 });
await open("home");
await shot("07-mobile-home");

check(errors.length === 0, "no page errors: " + errors.join(" / "));
console.log(results.join("\n"));
await b.close();
