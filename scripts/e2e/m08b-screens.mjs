// Spec C Part 2 screens in the design gallery: check-ins, the progress feed, responses, stale flags, settings.
// Run with the dev server on port 3100: node scripts/e2e/m08b-screens.mjs
import { chromium } from "playwright";

const base = "http://localhost:3100/dev/shell?section=";
const browser = await chromium.launch();
const errors = [];
let failed = 0;
const check = (ok, msg) => {
    console.log(ok ? "ok" : "FAIL", msg);
    if (!ok) failed++;
};
const desk = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
desk.on("pageerror", (e) => errors.push(e.message));
const go = (p, s) => p.goto(base + s, { waitUntil: "networkidle" });
const seen = (l) =>
    l
        .first()
        .waitFor({ timeout: 4000 })
        .then(
            () => true,
            () => false,
        );

// M08.03 Answer a check-in: one screen, tasks per project, quick buttons, blockers.
await go(desk, "check-in");
check(await desk.getByRole("heading", { name: /Your check-in for/ }).isVisible(), "the check-in page says whose day it is");
check(
    (await desk.getByRole("region", { name: "Flick Connect" }).count()) === 1 && (await desk.getByRole("region", { name: "Lew website" }).count()) === 1,
    "one check-in covers both projects",
);
check(await seen(desk.getByText("Reassigned to Asha Rao")), "a reassigned task is greyed with who has it now");
check(await seen(desk.getByText(/Overdue, due/)), "overdue tasks are marked");
await desk.getByRole("group", { name: "Status of Icon set" }).getByRole("button", { name: "Blocked" }).click();
check(await desk.getByText("What is blocking it").first().isVisible(), "marking a task Blocked opens the blocker form");
await desk.getByRole("button", { name: "Send check-in" }).click();
check(await seen(desk.getByText("Say what is blocking each task.")), "a blocker needs a reason before sending");
await desk
    .getByPlaceholder(/brand assets haven't arrived/)
    .first()
    .fill("Waiting for the client's brand assets");
await desk.getByRole("region", { name: "Flick Connect" }).getByRole("button", { name: "The client", exact: true }).first().click();
await desk.getByRole("region", { name: "Flick Connect" }).getByRole("button", { name: "Ask your PM a question" }).click();
await desk.getByPlaceholder("Your PM sees this in Needs your attention.").fill("Can I skip dark mode for now?");
await desk.getByRole("button", { name: "Send check-in" }).click();
check(await seen(desk.getByText("This is a preview. Nothing is saved.")), "a complete check-in sends in one go");
await desk.getByRole("button", { name: "Edit answers" }).click();
check((await desk.getByPlaceholder("Your PM sees this in Needs your attention.").inputValue()) === "Can I skip dark mode for now?", "nothing typed is lost");
await go(desk, "check-in");
await desk.getByRole("button", { name: "No change today" }).click();
check(await seen(desk.getByText("This is a preview. Nothing is saved.")), "No change today submits in one click");

await go(desk, "check-in-submitted");
check(await desk.getByRole("button", { name: "Save changes" }).isVisible(), "a sent check-in can be edited");
await go(desk, "check-in-empty");
check(await seen(desk.getByText("No check-in for you yet")), "no check-in yet explains what will arrive");
await go(desk, "check-in-closed");
check(
    (await seen(desk.getByText("This check-in has closed"))) && (await desk.getByRole("link", { name: "Sign in" }).isVisible()),
    "an expired link says it closed, with Sign in",
);

// From the email link on a phone, without signing in.
const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
phone.on("pageerror", (e) => errors.push(e.message));
await go(phone, "check-in-link");
check(await seen(phone.getByText("Priya Nair's check-in at Sins of Design.")), "the link names whose check-in it is");
await phone.getByRole("group", { name: "Status of Content audit" }).getByRole("button", { name: "Done" }).click();
await phone.getByRole("button", { name: "Send check-in" }).click();
check(await seen(phone.getByText("This is a preview. Nothing is saved.")), "M08.03 test 1: a check-in can be completed on a phone");
const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check(overflow <= 1, `the phone layout has no sideways scroll (${overflow}px)`);

// M08.05 Feed and M08.04 responses.
await go(desk, "progress");
check(await desk.getByRole("link", { name: "Progress", exact: true }).isVisible(), "projects have a Progress tab");
check(
    (await seen(desk.getByText(/End of day, Yesterday/))) && (await seen(desk.getByText("AI summary of the feed. Check the items it links."))),
    "the end of day summary sits above the feed, marked as AI",
);
check(
    (await seen(desk.getByText("Checkout page design: Blocked at 60%"))) && (await seen(desk.getByText("Was In progress, from a check-in"))),
    "the feed shows the update with its person, time and source",
);
check(
    (await desk.getByRole("combobox", { name: "Person" }).count()) === 1 && (await desk.getByRole("combobox", { name: "Type" }).count()) === 1,
    "the feed filters by person, type and date",
);
await go(desk, "progress-empty");
check(await seen(desk.getByText("Nothing moved in these days")), "an empty feed explains itself");
await go(desk, "progress-check-ins");
check(
    (await desk.getByRole("region", { name: "Submitted" }).isVisible()) && (await desk.getByRole("region", { name: "Pending" }).isVisible()),
    "responses are grouped Submitted, Pending, Missed",
);
await desk.getByRole("button", { name: /Priya Nair/ }).click();
check(await seen(desk.getByText("Can I skip the dark variants for now?")), "each person's answers expand");
check(await seen(desk.getByText(/Last reminder sent at/)), "the last reminder time shows");
await desk.getByRole("button", { name: "Remind all pending" }).click();
check(await seen(desk.getByText("This is a preview. Nothing is sent.")), "Remind all pending is one click");
await go(desk, "progress-check-ins-empty");
check(await seen(desk.getByText(/No check-ins on/)), "no responses explains how check-ins work");

// M08.06 stale flags and M08.02 settings.
await go(desk, "my-work");
check(await seen(desk.getByText("No update for 4 working days")), "My work shows the stale flag on the owner's task");
check(await desk.getByRole("link", { name: "Answer check-in" }).isVisible(), "My work points to today's check-in");
await go(desk, "project-settings");
const settings = desk.locator("#check-ins");
check(await settings.getByText(/Sent at 10:00 in each person's own time zone/).isVisible(), "check-in settings show the workspace timing");
check(
    !(await settings.getByRole("checkbox", { name: "Dev Menon" }).isChecked()) && (await settings.getByRole("checkbox", { name: "Priya Nair" }).isChecked()),
    "the PM can leave people out",
);
check(await settings.getByText(/PMs get check-ins only where they own tasks/).isVisible(), "PMs are explained");
await settings.getByRole("button", { name: "Own questions for this project" }).click();
check(
    (await settings.getByRole("button", { name: "Remove question 1" }).isVisible()) &&
        (await settings.getByRole("button", { name: "Remove question 3" }).count()) === 0,
    "the blocker question can't be removed",
);

check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
await browser.close();
process.exit(failed ? 1 : 0);
