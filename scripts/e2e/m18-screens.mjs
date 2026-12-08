// Spec E placeholders (M18.01): Settings, Integrations lists every tool as Coming soon, in build order. Nothing connects.
// Run with the dev server on port 3100: node scripts/e2e/m18-screens.mjs
import { chromium } from "playwright";

const shell = "http://localhost:3100/dev/shell?section=";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let failed = 0;
const check = (ok, msg) => {
    console.log(ok ? "ok" : "FAIL", msg);
    if (!ok) failed++;
};
const seen = (l) =>
    l
        .first()
        .waitFor({ timeout: 4000 })
        .then(
            () => true,
            () => false,
        );

await page.goto(shell + "settings&tab=integrations", { waitUntil: "networkidle" });
check(await seen(page.getByRole("tab", { name: "Integrations" })), "Settings has an Integrations tab");
const tools = ["Jira", "Slack", "Microsoft Teams", "Google Workspace", "Microsoft 365", "Asana", "Monday"];
for (const t of tools) check(await seen(page.getByRole("listitem", { name: t, exact: true }).getByText("Coming soon")), `${t} is listed as Coming soon`);
const order = await page.locator("section[aria-label] h3").allInnerTexts();
check(order[0]?.startsWith("1.") && order[0].includes("Task tracking") && order.length === 4, "tools are listed in the build order");
check((await page.getByRole("button", { name: /Connect/ }).count()) === 0, "nothing can be connected yet");
check(await seen(page.getByText(/works without them/)), "the page says everything works without integrations");

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
