// Spec C Part 1 screens in the design gallery: task progress, the register, availability and leave.
// Run with the dev server on port 3100: node scripts/e2e/m08a-screens.mjs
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

await go("my-work");
const row = page.locator("[data-my-work-item]").first();
check(await row.getByRole("button", { name: "Done" }).isVisible(), "My work: each task has quick progress buttons");
await row.getByRole("button", { name: "Blocked" }).click();
check(await page.getByRole("heading", { name: "What is blocking it?" }).isVisible(), "Blocked asks what is blocking it");
await page.getByRole("button", { name: "Mark blocked" }).click();
check(await page.getByText("Say what is blocking it.").isVisible(), "a reason is required");
await page.getByRole("button", { name: "Cancel" }).click();

await go("risks");
check(await page.getByRole("link", { name: "Risks" }).isVisible(), "projects have a Risks tab");
check((await page.locator("tbody tr").count()) === 4, "the register opens on open items");
await page.getByRole("button", { name: /Red blockers/ }).click();
check((await page.locator("tbody tr").count()) === 1, "filtered to red blockers, only those show");
await page.getByRole("button", { name: /Red blockers/ }).click();
await page.getByRole("button", { name: "Risk grid" }).click();
await page.getByRole("button", { name: /High likelihood, High impact: 1 risks/ }).click();
check((await page.locator("tbody tr").count()) === 1, "clicking a grid cell lists its risks");

await go("risks-item");
check(await page.getByText(/working days? of delay so far/).isVisible(), "a blocker shows its delay");
check(await page.getByText("Build checkout (waits on it)").isVisible(), "and the work that waits on it");
await page.getByRole("button", { name: "Create client action" }).click();
check(await seen(page.getByRole("button", { name: "Send to the client" })), "M10.01: Create client action gives the blocker to a client user");
await page.getByRole("button", { name: "Cancel" }).first().click();
await page.getByRole("button", { name: "Resolve" }).click();
check(await page.getByText("How was it resolved?").isVisible(), "Resolve asks for the outcome first");

await go("risks-empty");
check(await page.getByText("Nothing threatening delivery yet").isVisible(), "an empty register explains itself");
await page.getByRole("button", { name: "Raise the first item" }).click();
await page.getByRole("button", { name: "Save" }).click();
check(
    await page
        .getByText(/This is a preview\. Nothing is saved\.|Give it a short title\./)
        .first()
        .waitFor({ timeout: 4000 })
        .then(
            () => true,
            () => false,
        ),
    "New item validates before saving",
);

await go("availability");
check(
    (await page.getByRole("heading", { name: "Working pattern" }).isVisible()) && (await page.getByText("Family wedding").isVisible()),
    "availability shows the working pattern and leave",
);

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
