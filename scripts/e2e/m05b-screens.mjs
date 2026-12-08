// Spec B part 4 screens in the design gallery: overview with health, settings, archived and deleted.
// Run with the dev server on port 3100: node scripts/e2e/m05b-screens.mjs
import { chromium } from "playwright";

const base = "http://localhost:3100/dev/shell?section=";
const out = process.env.SHOTS ?? "/tmp/m05b";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let failed = 0;
const check = (ok, msg) => {
    console.log(ok ? "ok" : "FAIL", msg);
    if (!ok) failed++;
};
const go = async (s) => {
    await page.goto(base + s, { waitUntil: "networkidle" });
    await page.screenshot({ path: `${out}-${s}.png`, fullPage: true });
};

await go("project-running");
check(await page.getByRole("region", { name: "Health" }).getByText("At risk").first().isVisible(), "overview shows health At risk");
check(await page.getByText("Design sign off milestone is 2 working days late").isVisible(), "health lists its reasons");
check(await page.getByText("PM note:").isVisible(), "the PM's note shows beside health");
check(await page.getByRole("region", { name: "Progress" }).getByText("46%").isVisible(), "progress planned against done");
check((await page.getByRole("region", { name: "Next milestones" }).getByRole("link").count()) === 3, "next 3 milestones, each linked");
check(await page.getByText("Out of date").first().isVisible(), "an outdated AI summary says so");
check(await page.getByRole("button", { name: "Dismiss Resolve the gaps that block the start" }).isVisible(), "next steps can be dismissed");
await page.getByRole("button", { name: "Dismiss Resolve the gaps that block the start" }).click();
check(!(await page.getByText("Resolve the gaps that block the start").isVisible()), "a dismissed step disappears");

await go("project");
check(await page.getByText("Not enough data").first().isVisible(), "no baseline: Not enough data");
check(await page.getByRole("button", { name: "Summarise" }).isVisible(), "the summary waits for Summarise");

await go("project-archived");
check(await page.getByText("This project is read only.").isVisible(), "archived overview says read only");
check(!(await page.getByRole("button", { name: "Add a note on health" }).isVisible()), "archived: no health note editing");

await go("project-settings");
check(await page.getByRole("heading", { name: "Health rules" }).isVisible(), "settings has health rules");
check(await page.getByRole("heading", { name: "Who sees the budget" }).isVisible(), "budget holders choose who sees the budget on this project");
await page.getByRole("button", { name: "Delete" }).click();
const del = page.getByRole("button", { name: "Delete project" });
check(await del.isDisabled(), "delete stays off until the name is typed");
await page.getByLabel("Type the project name to confirm").fill("Lew website");
check(await del.isEnabled(), "typing the name enables delete");
await page.screenshot({ path: `${out}-delete-dialog.png` });

await page.goto(base + "settings&tab=governance", { waitUntil: "networkidle" });
check(await page.getByLabel("Who sees project budgets").isVisible(), "the workspace default for budget visibility is in Settings, Governance");

await go("projects-archived");
check(await page.getByRole("heading", { name: "Recently deleted" }).isVisible(), "Admins see recently deleted with Restore");

await go("project-unavailable");
check(await page.getByText("This project is no longer available.").isVisible(), "a deleted project's link explains itself");

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
