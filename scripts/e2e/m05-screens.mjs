// Browser checks and screenshots for Spec B M05.00 to M05.04 (Projects list, New project steps, Setup card)
// from the design gallery. Run with the dev server on port 3100: node scripts/e2e/m05-screens.mjs
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = "http://localhost:3100";
mkdirSync("test-results/m05-screens", { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 960 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const shot = async (name) => {
    await p.waitForTimeout(500);
    await p.screenshot({ path: `test-results/m05-screens/${name}.png`, fullPage: true });
};
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} ${msg}`);
const open = async (section) => {
    await p.goto(`${base}/dev/shell?section=${section}`);
    await p.waitForLoadState("networkidle");
};
const rows = () => p.locator("tbody tr");

// M05.00 Projects list
await open("projects");
await shot("01-projects");
check((await rows().count()) === 3, "the list shows every project this person can see");
check(await p.getByText("2 of 2 active projects on the Free plan").isVisible(), "usage line for PMs and Admins");
check(await p.getByRole("main").getByRole("link", { name: "New project" }).isVisible(), "New project shown to people who can create");
for (const h of ["Project", "PM", "Health", "Progress", "Next milestone", "Status", "Updated"])
    check(await p.locator("thead").getByText(h, { exact: true }).isVisible(), `column: ${h}`);
check((await rows().first().innerText()).includes("Not enough data"), "health is Not enough data without a baseline or health rules yet");
await p.getByLabel("Search projects").fill("lew");
check((await rows().count()) === 1 && (await rows().first().innerText()).includes("Lew website"), "search by name or client");
await p.getByLabel("Search projects").fill("");
await p.locator("select").filter({ hasText: "Any client" }).selectOption("internal");
check((await rows().count()) === 1 && (await rows().first().innerText()).includes("Ops handbook"), "filter by client (Internal)");
await p.locator("select").filter({ hasText: "Internal" }).first().selectOption("all");
await p.locator("select").filter({ hasText: "Any PM" }).selectOption({ label: "Priya Shah" });
check((await rows().count()) === 1, "filter by PM");
await p.locator("select").filter({ hasText: "Priya Shah" }).first().selectOption("all");
await p.getByRole("button", { name: "Project" }).click();
check((await rows().first().innerText()).includes("Flick Connect"), "sort by any column (name)");

await open("projects-member");
check(
    (await rows().count()) === 1 && !(await p.getByRole("main").getByRole("link", { name: "New project" }).isVisible()),
    "someone who can't create: their projects only, no New project",
);

await open("projects-drafts");
await shot("02-drafts");
check((await p.getByText("Lew mobile app").isVisible()) && (await p.getByText("Untitled project").isVisible()), "Drafts tab lists my drafts");
check(await p.getByText("Last step: Details").isVisible(), "each draft says which step it was on");
check(
    (await p.getByRole("link", { name: "Continue" }).first().getAttribute("href"))?.includes("section="),
    "Continue opens the draft (gallery keeps links inside)",
);
await open("projects-archived");
check(await p.getByText("No archived projects").isVisible(), "Archived tab with an empty state");

// M05.01 Start and limit
await open("new-project");
await shot("03-new-project");
check((await p.getByText("Start from documents").isVisible()) && (await p.getByText("Set up manually").isVisible()), "two ways to start");
check(await p.getByText("Continue your draft: Lew mobile app").isVisible(), "an unfinished draft is offered first");
await open("new-project-limit");
await shot("04-limit");
check(await p.getByText("You're using 2 of 2 active projects on the Free plan.").isVisible(), "at the limit: the message shows before any form");
check(!(await p.locator("input").count()), "no form at the limit");

// Steps
await open("setup-client");
await shot("05-step-client");
check((await p.getByRole("navigation", { name: "Project setup steps" }).getByRole("button").count()) === 5, "five steps in the step bar");
check((await p.getByRole("radio", { name: /Flick Anticimex/ }).getAttribute("aria-checked")) === "true", "client chosen from organisations");
await p.getByRole("button", { name: "Add a new client" }).click();
await p.getByLabel(/Client name/).fill("Flik Anticimex");
check(await p.getByText("Did you mean Flick Anticimex?").isVisible(), "a near duplicate inline client asks Did you mean (M03.03)");
await p.getByRole("radio", { name: /Internal project/ }).click();
check(!(await p.getByText("Client name").isVisible()), "internal projects skip the client");

await open("setup-details");
await shot("06-step-details");
check(
    await p
        .getByText(/Suggested from Flick SOW.pdf, page 5/)
        .first()
        .isVisible(),
    "filled fields show Suggested and their source",
);
check(await p.getByText(/Your documents give 2 different budgets/).isVisible(), "two budgets: both shown to choose");
check(
    (await p.getByText(/Working hours overlap/).isVisible()) || (await p.getByText(/Suggested from Flick SOW.pdf, page 1/).isVisible()),
    "client time zone shows the overlap or its source",
);
const area = p.getByRole("textbox", { name: "Scope summary" });
check((await area.getAttribute("rows")) === "12", "scope area shows at least 12 lines");
await p.getByLabel("End date").fill("2020-01-01");
check(await p.getByText("The end date is before the start date.").isVisible(), "end before start: message under End date");
await p.getByRole("button", { name: "EUR 48,000" }).click();
check((await p.getByLabel("Amount").inputValue()) === "48000", "choosing a budget fills it");
await p.getByLabel("Project name").fill("Flick Connect");
check(await p.getByText("Another project is called Flick Connect. That's allowed.").isVisible(), "same name as another project: allowed, with a note");

await open("setup-documents");
await shot("07-step-documents");
check(await p.getByText("Fill details from these documents").isVisible(), "Fill details is offered, not automatic");
check(await p.getByText(/2 gaps found/).isVisible(), "gaps found while reading are noted");

await open("setup-people");
await shot("08-step-people");
check((await p.getByText("(you)").isVisible()) && (await p.locator("text=PM").first().isVisible()), "the creator is the PM");
check(await p.getByText("Named in your documents").isVisible(), "client people named in documents are suggested");
check((await p.getByRole("radio", { name: "Later" }).count()) === 2, "each part has Add now or Later");

await open("setup-review");
await shot("09-step-review");
for (const s of ["Client", "Details", "Documents", "People"]) check(await p.getByRole("button", { name: `Edit ${s}` }).isVisible(), `Review: ${s} with Edit`);
check(await p.getByText("Will be added to setup items").isVisible(), "Review lists what becomes setup items");
check(await p.getByText("Found in your documents").isVisible(), "contradictions from the documents shown on Review");
await p.getByRole("button", { name: "Edit Details" }).click();
check(await p.getByRole("button", { name: "Back to review" }).isVisible(), "Edit from Review returns to Review");
await p.getByRole("button", { name: "Back to review" }).click();
check(
    (await p.getByText("Will be added to setup items").isVisible()) &&
        (await p
            .getByText(/Charito/)
            .first()
            .isVisible()),
    "other steps unchanged after the round trip",
);

// M05.03 Setup card on the overview
await open("project");
await shot("10-setup-card");
check(await p.getByText("0 of 6 complete").isVisible(), "a project with only a name: all six setup items Pending");
for (const b of ["Set dates", "Upload documents", "Add team", "Invite client people", "Open the plan", "Not using check-ins"])
    check(await p.getByText(b, { exact: false }).first().isVisible(), `setup item button: ${b}`);

await p.setViewportSize({ width: 390, height: 844 });
await open("setup-details");
await shot("11-mobile-details");

check(errors.length === 0, "no page errors: " + errors.join(" / "));
console.log(results.join("\n"));
await b.close();
