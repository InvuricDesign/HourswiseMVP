// Spec C Part 3 screens in the design gallery: workload, forecast, suggestions, reassignment, variance.
// Run with the dev server on port 3100: node scripts/e2e/m08c-screens.mjs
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

// M12.03 Workload.
await go("team-workload");
check(await page.getByRole("link", { name: "Workload" }).isVisible(), "the project's Team has a Workload tab");
check((await page.locator("tbody tr").count()) === 4 && (await page.locator("thead th").count()) === 5, "rows are people, columns are 4 weeks");
check(await seen(page.getByRole("button", { name: /Priya Nair, Week of .*: Busy/ })), "an overloaded week shows Busy");
await page
    .getByRole("button", { name: /Priya Nair, Week of .*: Busy/ })
    .first()
    .click();
check(
    await seen(page.getByRole("region", { name: /Priya Nair, Week of/ }).getByText("Checkout page design")),
    "clicking a cell lists the tasks behind it, by project",
);
await page
    .getByRole("region", { name: /Priya Nair, Week of/ })
    .getByRole("button", { name: "Reassign" })
    .first()
    .click();
check(await seen(page.getByRole("radio", { name: /Ananya Iyer/ })), "Reassign lists project members with their load this week");
await page.getByRole("radio", { name: /Ananya Iyer/ }).click();
await page.getByRole("button", { name: "Reassign", exact: true }).last().click();
check(await seen(page.getByText("This is a preview. Nothing is saved.")), "Reassign is one click");
await page.keyboard.press("Escape");
await go("people-workload");
await page
    .getByRole("button", { name: /Priya Nair, Week of/ })
    .nth(1)
    .click();
check(await seen(page.getByText(/on other projects\./)), "work on projects you can't see shows as hours only");

// M12.04 Forecast and M12.05 suggestions.
await go("team-forecast");
check((await page.locator("table").first().locator("thead th").count()) === 9, "the forecast looks 8 weeks ahead");
check(await seen(page.getByRole("region", { name: "Hours by role" }).getByText(/Short/)), "a role short of hours shows how short");
check(await seen(page.getByText(/has no owner and starts/)), "tasks starting soon with no owner are flagged");
await page.getByRole("button", { name: "Suggest fixes" }).click();
check(await seen(page.getByText(/both Designers/)), "suggestions are concrete and stay within the role");
await page.getByRole("button", { name: "Dismiss" }).first().click();
check((await page.getByRole("button", { name: "Dismiss" }).count()) === 1, "Dismiss removes a suggestion");
await page.getByRole("button", { name: "Apply" }).click();
check(await seen(page.getByText("This is a preview. Nothing is saved.")), "Apply runs it");

await go("people-workload-empty");
check(await seen(page.getByText("No one to show yet")), "an empty workload explains itself");

// M09.03 bulk reassign from the list.
await go("plan-list");
const boxes = page.getByRole("checkbox", { name: /^Select / });
await boxes.nth(0).check();
await boxes.nth(1).check();
check(await seen(page.getByText("2 selected")), "several tasks can be selected in the list");
await page.getByRole("button", { name: "Reassign" }).first().click();
check(
    (await seen(page.getByRole("heading", { name: "Reassign 2 items" }))) && (await seen(page.getByText("Some leave this week"))),
    "and reassigned together, with load and leave shown",
);

// M08.07 Variance.
await go("variance");
check(await page.getByRole("link", { name: "Variance" }).isVisible(), "Progress has a Variance tab");
check(await seen(page.getByRole("img", { name: /Planned \d+%, actual \d+% complete today/ })), "a chart of planned and actual complete");
check(
    (await seen(page.getByText("Design sign off"))) && (await seen(page.getByText("5 working days", { exact: true }))),
    "slips list the item and how late it is",
);
check(await seen(page.getByText("5 working days late")), "the forecast end is compared with the baseline end");
await go("variance-empty");
check(await seen(page.getByText("No baseline to compare with yet")), "without a baseline, variance explains itself");

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
