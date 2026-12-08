// Spec C Part 5 screens in the design gallery: Change Log, change requests, send, Apply now, broadcast, risk scan.
// Run with the dev server on port 3100: node scripts/e2e/m11-screens.mjs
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
const PREVIEW = "This is a preview. Nothing is saved.";

// M11.07 Change Log.
await go("changes");
check(await page.getByRole("link", { name: "Changes" }).first().isVisible(), "projects have a Changes section");
check((await page.locator("[data-change-row]").count()) === 4, "the Change Log lists every request");
check(
    await seen(page.locator("[data-change-row=CR-03]").getByText("Agreed outside Hourswise: call, 3 Dec, with Paul Grant")),
    "each applied change shows how it was agreed",
);
check(await seen(page.locator("[data-change-row=CR-03]").getByText("+5 working days")), "and its effect on the end date");
check(await seen(page.getByRole("columnheader", { name: "Cost change" })), "budget holders see the cost column");
check((await seen(page.getByRole("link", { name: "Export CSV" }))) && (await seen(page.getByRole("link", { name: "PDF" }))), "the log exports to CSV and PDF");
check(await seen(page.getByText("1 of 2 done")), "an applied change shows how its new work is going");
await go("changes-empty");
check(await seen(page.getByText("No change requests yet")), "an empty log explains itself");

// M11.01 Capture.
await go("change-new");
await page.getByRole("button", { name: "Capture request" }).click();
check(await seen(page.getByText(PREVIEW)), "a new request can be captured with who asked and when");

// M11.02 Impact and preview.
await go("change");
check(await seen(page.getByText("This may duplicate CR-03")), "M11.01: a likely duplicate is flagged");
check((await page.locator('[data-stat="End date"]').innerText()) === "+3 working days", "the preview works out the effect on the end date");
await page.getByRole("textbox", { name: "End" }).fill("2027-01-15");
check(
    await seen(page.locator('[data-stat="End date"]', { hasText: "+5 working days" })),
    "M11.02 AC: 5 working days of work on the critical path reads +5 working days",
);
check(await seen(page.getByText("Go live to 25 Jan")), "the moved milestone is named with its new date");
check(
    (await seen(page.getByText("New items are dashed"))) && (await page.locator("[data-baseline-bar]").count()) > 0,
    "the plan changes show on a Gantt preview",
);
const ops = await page.locator("[data-op]").count();
await page.locator("[data-ai-draft]").getByRole("button", { name: "Add" }).first().click();
check((await page.locator("[data-op]").count()) === ops + 1, "a task AI suggests is added to the plan changes in one click");
await page.getByRole("button", { name: "Move an item", exact: true }).click();
check(await seen(page.locator("[data-op=move]")), "the PM moves an existing item");
await page.getByRole("button", { name: "Save impact" }).click();
check(await seen(page.getByText(PREVIEW)), "the impact is saved on request");

// M11.03 Decide.
await page.getByRole("button", { name: "Reject" }).click();
check(await seen(page.getByText("Why it is rejected")), "Reject asks why");
await page.getByRole("button", { name: "Defer" }).click();
check(await seen(page.getByText("Look at it again on")), "Defer asks for a date");

// M11.04 Send to client.
await go("change-proceeding");
await page.getByRole("button", { name: "Send to client" }).click();
check(await seen(page.getByRole("dialog").getByText("They see only this summary")), "Send to client opens with the client facing summary");
check(
    (await seen(page.getByRole("radio", { name: /Approve/ }))) && (await seen(page.getByRole("radio", { name: /Acknowledge/ }))),
    "Approve and Acknowledge are offered where the PM decides",
);
check((await page.getByRole("textbox", { name: "What the client sees" }).inputValue()).includes("New dates"), "the summary is drafted with the new dates");
await page.getByRole("dialog").getByRole("button", { name: "Send", exact: true }).click();
check(await seen(page.getByRole("dialog").getByText(PREVIEW)), "Send records the version sent");
await page.keyboard.press("Escape");

await go("change-sent");
check(await seen(page.getByText("The client answers in their portal once it is ready")), "a sent request says where the answer comes from");
await page.getByRole("button", { name: "Apply now" }).click();
check(
    (await seen(page.getByRole("dialog").getByText("Who agreed"))) && (await seen(page.getByRole("dialog").getByText("Attachment (optional)"))),
    "Apply now asks who agreed, how, when, with an optional attachment",
);
await page.keyboard.press("Escape");

await go("change-approved");
check(
    await seen(page.getByText(/Approved by Paul Grant, 8 Dec \(version 1\)/)),
    "M11.04 AC: the request shows Approved by Paul with the date and the version he saw",
);
check(await seen(page.getByRole("button", { name: "Apply to the plan" })), "an approved change can be applied");

// M11.05 and M11.06 Applied and broadcast.
await go("change-applied");
check(
    (await seen(page.getByRole("link", { name: "baseline v4" }))) && (await seen(page.getByText("earlier baselines are kept"))),
    "M11.05: the applied change links to its new baseline",
);
await page.getByRole("button", { name: "Tell everyone affected" }).click();
check(
    await seen(page.locator("[data-recipient='Priya Nair']").getByText("Build: 11 Jan to 15 Jan is now 18 Jan to 22 Jan")),
    "M11.06: each person's copy lists their own work with old and new dates",
);
await page
    .getByRole("dialog")
    .getByRole("button", { name: /Send to 2 people/ })
    .click();
check(await seen(page.getByRole("dialog").getByText(PREVIEW)), "the PM sends the broadcast, or skips it");
await page.keyboard.press("Escape");

// Raise a change request from a plan edit.
await go("plan-apply-now");
check(
    (await seen(page.getByRole("button", { name: /Raise a change request/ }))) && !(await page.getByText("Coming soon").count()),
    "the plan prompt raises a change request",
);

// M10.05 Risk scan.
await go("risks-scan");
await page.getByRole("button", { name: "Scan for risks" }).click();
check((await page.locator("[data-suggestion]").count()) === 2, "Scan for risks lists suggestions");
check(await seen(page.getByText("Client action for Paul Grant: Send brand assets")), "each suggestion shows the facts it rests on");
await page.locator("[data-suggestion]").first().getByRole("button", { name: "Keep" }).click();
check(await seen(page.getByRole("dialog").getByText(PREVIEW)), "Keep adds it to the register");
await page.locator("[data-suggestion]").nth(1).getByRole("button", { name: "Dismiss" }).click();
check(await seen(page.getByRole("textbox", { name: "Why dismiss" })), "Dismiss takes an optional reason");

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
