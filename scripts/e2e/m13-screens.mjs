// Spec D Part 2 screens in the design gallery: governance, stakeholders, messages, meetings, escalation, time zones.
// Run with the dev server on port 3100: node scripts/e2e/m13-screens.mjs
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

// M13.01 Governance.
await go(shell + "comm-governance");
check(
    (await page.getByRole("link", { name: "Governance" }).count()) > 0 && (await seen(page.getByRole("link", { name: "Stakeholders" }))),
    "Communication has Log, Messages, Stakeholders and Governance",
);
check((await page.locator("[data-digest-row]").count()) === 4, "M13.01: a digest setting per audience");
check(
    await seen(page.locator("[data-digest-row=clientExecutives]").getByText("Workspace default: Off")),
    "an override shows the workspace default and Use default",
);
await page.getByRole("combobox", { name: "Team Members digest" }).selectOption("weekly");
check(await seen(page.getByRole("combobox", { name: "Team Members day" })), "weekly digests pick a day");
check(await seen(page.getByText("Prompt me when a client action is overdue by")), "the escalation threshold is set per project");
check(await seen(page.getByText("Client Executives of the organisation")), "escalate to Client Executives or chosen client users");
check(await seen(page.getByRole("combobox", { name: "Client approval for plan changes" })), "client approval for plan changes is a governance setting");
check(await seen(page.getByText("Pause digests")), "digests can be paused");
await page.getByRole("button", { name: "Preview" }).click();
check(await seen(dialog().getByText("Digest preview")), "M13.01 rule: Preview digest as any recipient");
await page.keyboard.press("Escape");
await page.getByRole("button", { name: "Save governance" }).click();
check(await seen(page.getByText("This is a preview. Nothing is saved.")), "the gallery saves nothing");
await go(shell + "comm-governance-member");
check(
    (await seen(page.getByText("Only the project's PM changes these"))) && !(await page.getByRole("button", { name: "Save governance" }).count()),
    "others see the rules read only",
);

// M13.04 and M13.07 Stakeholders and time zones.
await go(shell + "comm-stakeholders");
check(
    (await page.locator("[data-window-day]").count()) === 5 && (await page.locator("[data-overlap]").count()) === 5,
    "M13.07: a strip per working day with the overlap highlighted",
);
check(await seen(page.getByText("Both working: 14:30 to 18:00 your time.")), "the overlap in the viewer's time zone");
check(
    (await page.locator("[data-stakeholder]").count()) === 4 && (await page.locator("[data-contact]").count()) === 1,
    "M13.04: team, client users and contacts without a login",
);
check(await seen(page.getByText("Signs off scope and budget")), "each person can carry a note on their part in decisions");
await page.getByRole("button", { name: "Add contact" }).click();
check(await seen(dialog().getByText("Their part in decisions")), "add a contact with name, email, organisation, role and note");
await page.keyboard.press("Escape");
await go(shell + "comm-stakeholders-empty");
check(await seen(page.getByText("People who should hear about the project but don't use Hourswise")), "no contacts yet explains itself");

// M13.05 Messages.
await go(shell + "comm-messages");
check((await page.locator("[data-message]").count()) === 3, "M13.05: the communication log lists sent, logged and meeting messages");
check(
    (await seen(page.getByText("Sent elsewhere, logged"))) && (await seen(page.getByText("AI draft"))),
    "each shows how it went out and whether AI drafted it",
);
await page.getByRole("button", { name: "New message" }).click();
await dialog().getByLabel("Paul Grant").check();
await dialog().getByRole("button", { name: "Draft from project data" }).click();
await page
    .waitForFunction(() => (document.querySelector('[role=dialog] textarea[aria-label="Message"]')?.value ?? "").includes("Flick Connect"), null, {
        timeout: 5000,
    })
    .catch(() => null);
check((await dialog().getByLabel("Message").inputValue()).includes("Flick Connect"), "M13.05: a draft from project data");
check(
    await seen(dialog().getByText("Going to the client: the draft uses only what clients can see.")),
    "a message to the client uses client visible facts only",
);
check(await seen(dialog().getByRole("button", { name: "Draft with AI" })), "AI draft is offered when AI is on");
check(await seen(dialog().getByRole("button", { name: "Copy" })), "or copy it to send elsewhere");
await go(shell + "comm-messages");
await page.getByRole("button", { name: "Log a message sent elsewhere" }).click();
check(await seen(dialog().getByText("Summary")), "M13.05: log a message sent outside Hourswise with a date");
await page.keyboard.press("Escape");
await go(shell + "comm-messages-empty");
check(
    (await seen(page.getByText("No messages yet"))) && !(await page.getByRole("button", { name: "Draft with AI" }).count()),
    "an empty log explains itself; without AI only the rule draft is offered",
);

// M13.06 Schedule a meeting.
await go(shell + "comm-messages");
await page.getByRole("button", { name: "Schedule a meeting" }).click();
await dialog().getByLabel("Paul Grant").check();
await dialog().getByRole("button", { name: "Find times" }).click();
await seen(dialog().locator("[data-slot]"));
check((await dialog().locator("[data-slot]").count()) === 3, "M13.06: suggested times, best fit first");
await dialog().locator("[data-slot]").first().getByRole("radio").check();
check(await seen(dialog().getByText("Everyone gets a calendar invite by email")), "pick one and send a calendar invite; the meeting is logged");

// M13.03 Escalation.
await go(shell + "team-actions-escalate");
check(await seen(dialog().getByText(/Escalate: Upload the brand assets/)), "M13.03: Escalate opens from the prompt");
check(await dialog().getByLabel("Paul Grant").isChecked(), "recipients are preselected per governance");
check((await dialog().getByLabel("Message").inputValue()).includes("4 working days overdue"), "the message names the item, owner, days and blocked work");
check(await seen(dialog().getByText("Written from a template, not by AI.")), "the message is a template, editable");
await dialog().getByRole("button", { name: "Send escalation" }).click();
check(await seen(dialog().getByText("This is a preview. Nothing is sent.")), "the gallery sends nothing");
await go(shell + "risks-item-team");
await page.getByRole("button", { name: "Escalate to leadership" }).click();
check(await seen(dialog().getByText("Internal Leadership get an email")), "M13.03 decision: blockers inside the team escalate to Internal Leadership");

// The client's side of an escalation.
await go(onboarding + "portal-home");
check(await seen(page.locator("[data-escalated]").getByText("Escalated to you")), "M13.03 AC: Paul sees the escalated item in the portal");
const escalated = page.locator("[data-portal-action]").filter({ hasText: "Signed data processing agreement" });
check(
    (await seen(escalated.getByRole("button", { name: "Add a note" }))) && (await seen(escalated.getByRole("button", { name: "Reassign" }))),
    "with Reassign and Add a note",
);
await escalated.getByRole("button", { name: "Add a note" }).click();
check(await seen(dialog().getByText("Add a note for the team")), "Add a note tells the PM");
await page.keyboard.press("Escape");

// M13.02 unsubscribe.
await go(onboarding + "digest-unsubscribe");
check(await seen(page.getByRole("button", { name: "Unsubscribe from digests" })), "M13.02: every digest has an unsubscribe link for digests only");

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
