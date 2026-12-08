// Spec D Part 5 screens in the design gallery: closure checklist, exceptions, summary, acceptance, handover, close, the client's side.
// Run with the dev server on port 3100: node scripts/e2e/m17-screens.mjs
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

// Not started.
await go(shell + "closure-empty");
check(await seen(page.getByRole("link", { name: "Closure" })), "projects have a Closure section");
check(await seen(page.getByText("Ready to wrap up?")), "before closure starts, the page says what it is for");
check(await seen(page.getByRole("button", { name: "Start closure" })), "the PM starts closure");

// M17.01 checklist and M17.02 exceptions.
await go(shell + "closure");
const list = page.getByRole("region", { name: "Closure checklist" });
check(await seen(list.getByRole("heading", { name: "Open defects" })), "M17.01: the checklist is grouped");
const defects = list.getByRole("list", { name: "Open defects" }).getByRole("listitem");
check((await defects.count()) === 2, "M17.01 AC: two open High defects are listed");
check(
    (await seen(defects.nth(0).getByText("Incomplete"))) && (await seen(defects.nth(0).getByText(/Owner Arjun Mehta/))),
    "M17.01 AC: each is Incomplete with its owner",
);
check((await defects.nth(0).getByRole("link").getAttribute("href")) !== null, "M17.01 AC: each links to the defect");
check(await seen(list.getByText("Unverified").first()), "M17.01: delivered but unverified items show Unverified");
check(await seen(list.getByRole("button", { name: "Verify requirements" })), "M17.01: Verify requirements with AI");
await list.getByRole("button", { name: "Accept as exception" }).first().click();
check(
    (await seen(dialog().getByText("Why it won't be finished"))) && (await seen(dialog().getByText("The impact"))),
    "M17.02: an exception needs a reason and the impact",
);
check(await seen(dialog().getByText(/Client facing/)), "M17.02: an exception can be client facing");
await page.keyboard.press("Escape");

// M17.03 summary, M17.06 close blocked.
check(await seen(page.getByText("Draft to review")), "M17.03: an AI draft is marked for review");
check(await seen(page.getByRole("button", { name: "Draft summary" })), "M17.03: Draft summary with AI");
check(await seen(page.getByText(/checklist items are not complete/)), "M17.06: Close says what is blocking it");
check(await page.getByRole("button", { name: "Close the project" }).isDisabled(), "M17.06: Close is not available while items are open");

// Ready: acceptance, handover and close.
await go(shell + "closure-ready");
check(await seen(page.getByText("Accepted").first()), "M17.04: the client's acceptance shows");
check(await seen(page.getByRole("link", { name: "Download the pack" })), "M17.05: the handover pack downloads");
check(await seen(page.getByRole("combobox", { name: "Receiving owner" })), "M17.05: the PM picks who takes over");
await page.getByRole("button", { name: "Close the project" }).click();
check(await seen(page.getByText("Close Flick Connect now?")), "M17.06: closing asks to confirm");

// Closed.
await go(shell + "closure-closed");
check(await seen(page.getByText(/closed and read only/)), "M17.06: a closed project is read only");
check(await seen(page.getByRole("button", { name: "Reopen the project" })), "M17.06: an Admin can reopen with a reason");

// The client's side.
await go(onboarding + "portal-project");
const card = page.getByRole("region", { name: "Project closure" });
check(await seen(card.getByText(/Closed/)), "M17.06: the portal shows the project closed");
check(await seen(card.getByText("Agreed exceptions")), "M17.04: client facing exceptions show in the portal");
check(await seen(card.getByRole("button", { name: "Accept the handover" })), "M17.05: a client receiver accepts the handover");
check(await seen(card.getByRole("link", { name: "Download the handover pack" })), "M17.05: and downloads the pack");

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
