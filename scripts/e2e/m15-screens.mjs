// Spec D Part 4 screens in the design gallery: reports, the editor with Verify and Share, templates, the portal.
// Run with the dev server on port 3100: node scripts/e2e/m15-screens.mjs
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

// M15.01 the project's reports.
await go(shell + "project-reports");
check(await seen(page.getByRole("link", { name: "Reports" })), "projects have a Reports section");
check((await page.getByRole("list", { name: "Reports" }).getByRole("listitem").count()) === 3, "drafts and shared reports are listed");
check(await seen(page.getByText("Shared, not verified")), "an internal report shared unverified is labelled so");
await page.getByRole("button", { name: "New report" }).click();
check(
    (await seen(dialog().getByText("Weekly client status"))) &&
        (await seen(dialog().getByText("Weekly internal status"))) &&
        (await seen(dialog().getByText("Monthly steering"))) &&
        (await seen(dialog().getByText("Milestone report"))),
    "M15.01: the four MVP templates",
);
check((await dialog().locator('input[type="date"]').count()) === 2, "a period with a default");
await dialog().getByRole("button", { name: "Save a copy of this template for this project" }).click();
check(await seen(dialog().getByText("Name of the copy")), "M15.02: a PM saves a copy of a template for the project");
await page.keyboard.press("Escape");
await go(shell + "project-reports-empty");
check(await seen(page.getByText("No reports yet")), "an empty state explains reports");

// M15.01 to M15.03 the editor.
await go(shell + "report");
check(await seen(page.getByRole("button", { name: "Draft narrative" })), "M15.01: Draft narrative with AI");
check(await seen(page.getByText("AI drafted").first()), "AI paragraphs are marked AI drafted");
check(await seen(page.getByRole("button", { name: "Keep as it is" }).first()), "the PM keeps or edits AI text");
check(await seen(page.getByText(/as of/i).first()), "every section shows its as of time");
check(await seen(page.getByRole("img", { name: /Planned by today/ })), "progress against plan has a chart");
check(!(await page.getByText("App store review may take longer").count()), "M15.01 AC: internal risks are absent from a client report");
check(!(await page.getByText("Set up the payment sandbox").count()), "task level detail is absent from a client report");
const verify = page.getByRole("region", { name: "Verify" });
check(await seen(verify.getByText("no recent update")), "M15.03: Verify lists stale data");
check(await seen(verify.getByText("missed")), "missed check-ins in the period");
check(await seen(verify.getByText("AI drafted. Keep it or edit it.")), "AI text not yet reviewed");
check(await seen(verify.getByText("changed since the report was generated")), "items changed since generated, with Refresh");
check(await seen(verify.getByRole("button", { name: "Refresh" })), "Refresh is offered");
check(await page.getByRole("button", { name: "Share" }).isDisabled(), "M15.03 AC: Share is blocked until AI text is reviewed");
check(await seen(verify.getByText("Review the AI drafted text first")), "it says why");

// M15.04 shared.
await go(shell + "report-shared");
check(await seen(page.getByText("It is frozen: make a new version")), "M15.04: a shared report is frozen");
check(await seen(page.getByRole("button", { name: "Make a new version" })), "later edits make a new version");
check(await seen(page.getByRole("link", { name: "PDF" })), "the report downloads as a PDF");

// M15.02 workspace.
await go(shell + "reports");
check(await seen(page.getByRole("list", { name: "Reports across projects" })), "workspace Reports lists reports across projects");
await go(shell + "reports-templates");
check((await page.getByRole("region", { name: /status|steering|Milestone/ }).count()) === 4, "M15.02: Admins edit the workspace templates");
check(await seen(page.getByRole("checkbox", { name: "Show Status" })), "sections on or off");
check(await seen(page.getByRole("button", { name: "Move down" })), "and their order");
check((await seen(page.getByText("Intro text"))) && (await seen(page.getByText("Show the workspace logo"))), "intro text and logo");
await go(shell + "reports-empty");
check(await seen(page.getByText("No reports yet")), "workspace Reports has an empty state");

// M15.05 insights.
await go(shell + "project-insights");
check(
    (await page.getByRole("region", { name: "Recurring delays" }).count()) === 1 &&
        (await page.getByRole("region", { name: "Estimate accuracy" }).count()) === 1 &&
        (await page.getByRole("region", { name: "Scope growth" }).count()) === 1 &&
        (await page.getByRole("region", { name: "Client responsiveness" }).count()) === 1 &&
        (await page.getByRole("region", { name: "Update health" }).count()) === 1,
    "M15.05: the five insights",
);
const delays = page.getByRole("region", { name: "Recurring delays" });
check(await seen(delays.getByText(/Design: 6 of 10 finished late/)), "M15.05 AC: Recurring delays names Design");
await delays.getByRole("button", { name: /Show the data/ }).click();
check(
    (await delays
        .getByRole("list", { name: /Data behind/ })
        .getByRole("link")
        .count()) === 6,
    "with the tasks behind it, each linked",
);
check(await seen(delays.getByRole("button", { name: "Add to report" })), "Add to report puts an insight into a chosen report");
check(await seen(page.getByText("No insight is about an individual person")), "no insights about individual people");
await go(shell + "project-insights-early");
check(await seen(page.getByText("Not enough history yet")), "M15.05 AC: a young project shows the not enough history message");
check(await seen(page.getByText("2 weeks since the baseline")), "and says what is missing");
await go(shell + "reports-insights");
check(await seen(page.getByRole("region", { name: "Flick Connect" }).getByText("worth a look")), "Leadership sees insights across all projects");
check(await seen(page.getByText("Not enough history yet: Orbit rebrand")), "projects without enough history are named");

// The client's side.
await go(onboarding + "portal-project&tab=reports");
check(await seen(page.getByRole("region", { name: "Reports" }).getByText("Weekly client status")), "M15.04 AC: Paul sees the shared report in the portal");
check(await seen(page.getByRole("region", { name: "Reports" }).getByText("Waiting for the final brand colours")), "the latest report opens to read");

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
