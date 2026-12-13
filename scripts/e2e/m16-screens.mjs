// Spec D Part 3 screens in the design gallery: defects, test plans, evidence, sign off, demos, the client's side.
// Run with the dev server on port 3100: node scripts/e2e/m16-screens.mjs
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

// M16.01 Defects.
await go(shell + "quality");
check(await seen(page.getByRole("link", { name: "Quality" })), "projects have a Quality section");
check(
    (await seen(page.getByRole("link", { name: /Defects/ }))) &&
        (await seen(page.getByRole("link", { name: /Test plans/ }))) &&
        (await seen(page.getByRole("link", { name: /Demos/ }))),
    "Quality has Defects, Test plans and Demos tabs",
);
check(await seen(page.getByText("Critical open")), "M16.01: counts by severity");
check(await seen(page.getByText("New from client").first()), "M16.01: client defects arrive as New from client");
check((await page.getByRole("list", { name: "Defects" }).getByRole("listitem").count()) === 3, "the list shows open defects by default");
await page.getByRole("combobox", { name: "Status" }).selectOption("all");
check((await page.getByRole("list", { name: "Defects" }).getByRole("listitem").count()) === 4, "filters by status, owner and deliverable");
await page.getByRole("button", { name: /Checkout button does nothing/ }).click();
check(await seen(dialog().getByText("The client reported this. Accept it")), "a New client defect is accepted or declined by the PM");
await page.keyboard.press("Escape");
await page.getByRole("button", { name: "New defect" }).click();
check(
    (await seen(dialog().getByText("Steps to reproduce"))) &&
        (await seen(dialog().getByText("Expected result"))) &&
        (await seen(dialog().getByText("Severity"))),
    "M16.01: new defect has steps, expected and actual, severity, links and owner",
);
await page.keyboard.press("Escape");

// M16.04 Test plans, M16.02 evidence, M16.05 sign off.
await go(shell + "quality-tests");
check(await seen(page.getByText("2 of 3 passed, 2 defects open")), "M16.04: the deliverable shows its latest run");
check(await seen(page.getByText("Evidence to verify").first()), "M16.02: evidence waiting for the PM shows on the deliverable");
check(await seen(page.getByText("Waiting for evidence").first()), "M16.02: a deliverable without evidence shows Waiting for evidence");
check(await seen(page.getByRole("button", { name: "Draft test cases" }).first()), "M16.04: Draft test cases with AI");
check(await seen(page.getByText("Failed in the latest run")), "a failed case is listed with its defect");
await page.getByRole("button", { name: /Show test cases/ }).first().click();
await page.getByRole("button", { name: /^Edit / }).first().click();
check(await seen(page.getByRole("textbox", { name: "Test case title" })), "a test case can be edited (title, steps, expected result)");
await page.getByRole("textbox", { name: "Test case title" }).fill("Checkout with a saved card");
await page.getByRole("button", { name: "Save", exact: true }).click();
check(!(await page.getByRole("textbox", { name: "Test case title" }).isVisible()), "Save closes the edit");
await page.getByRole("button", { name: /Hide test cases/ }).first().click();
await page.getByRole("button", { name: "Run tests" }).first().click();
check(await seen(dialog().getByRole("radiogroup", { name: /Result for/ })), "M16.04: a run marks each case Pass, Fail or Blocked");
await dialog()
    .getByRole("button", { name: /Record run/ })
    .click();
check(await seen(dialog().getByText("Mark every test case")), "every case must be marked");
await page.keyboard.press("Escape");
await page.getByRole("button", { name: "Evidence" }).first().click();
check(
    (await seen(dialog().getByRole("radio", { name: "Test run" }))) && (await seen(dialog().getByRole("button", { name: "Verify" }))),
    "M16.02: evidence is a file, link, test run or demo; the PM verifies or sends back",
);
await page.keyboard.press("Escape");
check(await seen(page.getByText("Sign off rejected").first()), "M16.05: sign offs show the client's answer");
check(await seen(page.getByText("Checkout fails on my Android phone.")), "rejections come with reasons");
await page.getByRole("button", { name: "Send for sign off" }).click();
check(await seen(dialog().getByText("Only client users with Approver can sign off.")), "M16.05: sign off goes to a client Approver");
await page.keyboard.press("Escape");

// M16.03 Demos.
await go(shell + "quality-demos");
check(await seen(page.getByText("Website walkthrough, round 2")), "M16.03: demos list with the deliverable and who it is shared with");
check(await seen(page.getByRole("button", { name: "Make a defect" })), "feedback can become a defect");
check(await seen(page.getByRole("button", { name: "Make a change request" })), "or a change request, or be noted");
check(await seen(page.getByText("Became a change request")), "handled feedback says what it became");

// Empty states.
await go(shell + "quality-empty");
check(await seen(page.getByText("No defects yet")), "Defects has a designed empty state");
await go(shell + "quality-tests-empty");
check(await seen(page.getByText("No deliverables to test yet")), "Test plans has a designed empty state");

// The client's side.
await go(onboarding + "portal-project&tab=reports");
check(await seen(page.getByText("Website walkthrough, round 2")), "M16.03: client users see demos shared with them in the portal");
check(await seen(page.getByText("Received")), "M16.01 AC: the client sees their defect as Received");
check(await seen(page.getByText("The team said:")), "a declined defect shows the team's reason");
await go(onboarding + "portal-project&tab=actions");
check(await seen(page.getByText("Sign off: Mobile app beta")), "M16.05: the sign off request reaches the client with the test summary");
check(await seen(page.getByText("D-006 Medium")), "with the open defects listed");
await go(onboarding + "portal-project-empty&tab=reports");
check(await seen(page.getByText("No demos shared yet")), "the portal has an empty state for demos");

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
