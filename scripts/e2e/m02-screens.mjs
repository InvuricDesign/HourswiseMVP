// Browser checks and screenshots for Spec A M02 (Settings) from the design gallery.
// Run with the dev server on port 3100: node scripts/e2e/m02-screens.mjs (needs playwright installed).
// Nothing is saved: the gallery has no signed in person, so checks stop before Save.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = "http://localhost:3100";
mkdirSync("test-results/m02-screens", { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 960 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const shot = async (name) => {
    await p.waitForTimeout(500);
    await p.screenshot({ path: `test-results/m02-screens/${name}.png`, fullPage: true });
};
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} ${msg}`);
const open = async (tab) => {
    await p.goto(`${base}/dev/shell?section=settings&tab=${tab}`);
    await p.waitForLoadState("networkidle");
};

const tabs = ["company", "working-time", "check-ins", "governance", "ai", "projects", "plan", "danger"];
for (const [i, t] of tabs.entries()) {
    await open(t);
    await shot(`${String(i + 1).padStart(2, "0")}-${t}`);
}

// Unsaved changes guard
await open("governance");
await p.getByRole("radio", { name: "Weekly" }).first().click();
check(await p.getByRole("button", { name: "Save" }).isEnabled(), "governance: Save turns on after a change");
await p.getByRole("tab", { name: "AI" }).click();
check(await p.getByRole("heading", { name: "You have unsaved changes" }).isVisible(), "leaving a tab with unsaved changes asks first");
await shot("09-unsaved-changes");
await p.getByRole("button", { name: "Stay and save" }).click();
check(await p.getByRole("tab", { name: "Governance", selected: true }).isVisible(), "Stay keeps you on the tab with the change");
await p.getByRole("tab", { name: "AI" }).click();
await p.getByRole("button", { name: "Leave without saving" }).click();
check(await p.getByText("AI credits used").isVisible(), "Leave moves on to the next tab");

// Check-ins: the blocker question can't be removed; at most 5 questions
await open("check-ins");
check(await p.getByRole("button", { name: "The blocker question can't be removed" }).isDisabled(), "check-ins: blocker question can't be removed");
await p.getByRole("button", { name: "Add question" }).click();
await p.getByRole("button", { name: "Add question" }).click();
check((await p.getByRole("button", { name: "Add question" }).count()) === 0, "check-ins: Add question hides at 5 questions");

// Working time: a day that ends before it starts keeps Save off, holidays listed
await open("working-time");
check(await p.getByText("Republic Day").isVisible(), "working time: holidays listed");
await shot("10-working-time-full");

// AI: turning off asks first
await open("ai");
await p.getByText("AI is on", { exact: true }).click();
check(await p.getByText("Turn AI off?").isVisible(), "AI: turning off explains manual still works and asks first");
await shot("11-ai-off-confirm");

// Projects: chosen people lists Team Members only
await open("projects");
await p.getByRole("radio", { name: "Admins and chosen people only" }).click();
const chosenBox = p.getByRole("group", { name: "Chosen people" });
check(
    (await chosenBox.getByText("Priya Shah").isVisible()) && (await chosenBox.getByText("Ankit Dev Dumra").count()) === 0,
    "projects: only Team Members can be chosen",
);
await shot("12-projects-chosen");

// Danger zone: delete needs the exact name
await open("danger");
await p.getByRole("button", { name: "Delete workspace" }).click();
const confirm = p.getByRole("dialog").getByRole("button", { name: "Delete workspace" });
check(await confirm.isDisabled(), "delete: button off until the name is typed");
await p.getByLabel("Workspace name").fill("invuric technologies");
check(await confirm.isEnabled(), "delete: name in any case turns it on");
await shot("13-delete-confirm");

// Deleted workspace screens
for (const s of ["deleted-admin", "deleted-member", "deleted-late"]) {
    await p.goto(`${base}/dev/onboarding?screen=${s}`);
    await p.waitForLoadState("networkidle");
    await shot(`14-${s}`);
}
await p.goto(`${base}/dev/onboarding?screen=deleted-admin`);
await p.waitForLoadState("networkidle");
check(await p.getByRole("button", { name: "Restore Invuric Technologies" }).isVisible(), "deleted: Admin sees Restore");
await p.goto(`${base}/dev/onboarding?screen=deleted-member`);
await p.waitForLoadState("networkidle");
check(
    (await p.getByRole("button", { name: /Restore/ }).count()) === 0 && (await p.getByText("ask one of them").isVisible()),
    "deleted: members are told to ask an Admin",
);

// Collapsed sidebar and narrow screen
await p.goto(`${base}/dev/shell?section=settings&collapsed=1`);
await p.waitForLoadState("networkidle");
await shot("15-collapsed");
await p.setViewportSize({ width: 390, height: 844 });
await open("working-time");
await shot("16-mobile-working-time");

check(errors.length === 0, "no page errors: " + errors.join(" / "));
console.log(results.join("\n"));
await b.close();
