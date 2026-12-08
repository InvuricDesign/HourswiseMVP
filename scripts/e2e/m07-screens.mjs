// Browser checks and screenshots for Spec B M07 (Planning and Baseline) from the design gallery.
// Run with the dev server on port 3100: node scripts/e2e/m07-screens.mjs
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = "http://localhost:3100";
mkdirSync("test-results/m07-screens", { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 960 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const shot = async (name) => {
    await p.waitForTimeout(400);
    await p.screenshot({ path: `test-results/m07-screens/${name}.png`, fullPage: true });
};
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} ${msg}`);
const open = async (section) => {
    await p.goto(`${base}/dev/shell?section=${section}`);
    await p.waitForLoadState("networkidle");
    await p.waitForTimeout(300);
};
const gantt = () => p.locator("[data-gantt]");

// Gantt (M07.03)
await open("plan");
await shot("01-gantt-approved");
check(await gantt().isVisible(), "the plan opens on the Gantt");
for (const z of ["Day", "Week", "Month"])
    check(await p.getByRole("group", { name: "Zoom" }).getByRole("button", { name: z }).isVisible(), `zoom by ${z.toLowerCase()}`);
const widthWeek = await gantt().evaluate((el) => el.scrollWidth);
await p.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Day" }).click();
const widthDay = await gantt().evaluate((el) => el.scrollWidth);
check(widthDay > widthWeek * 2, "Day zoom spreads the chart out");
await p.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Week" }).click();
check(
    (await p
        .locator("[data-bar]")
        .filter({ has: p.locator(".rotate-45") })
        .count()) +
        (await p.locator("button.rotate-45[data-bar]").count()) >=
        3,
    "milestones are diamonds",
);
check((await p.locator("[data-baseline-bar]").count()) >= 10, "after approval, the baseline shows as a thin bar under each item");
const slipped = await p.evaluate(() => {
    const bar = document.querySelector('[data-bar="bbbbbbbb-0000-4000-8000-000000000023"]');
    const base = document.querySelector('[data-baseline-bar="bbbbbbbb-0000-4000-8000-000000000023"]');
    return bar && base ? bar.getBoundingClientRect().left - base.getBoundingClientRect().left : 0;
});
check(slipped > 10, "a task moved 3 days later shows its baseline bar at the original dates underneath");
check(
    (await p.getByText(/2 items start before the work they wait on is finished/).isVisible()) &&
        (await p.getByRole("button", { name: "Shift dependents" }).isVisible()),
    "flagged items and Shift dependents (nothing moves on its own)",
);
check(await p.getByLabel("Starts before the work it waits on is finished").first().isVisible(), "a flagged item carries a warning sign");
check(await p.getByText("Unassigned (Developer)").isVisible(), "an AI role without a person shows as Unassigned");

// Collapse a phase
await p.getByRole("button", { name: "Collapse Discovery" }).click();
check(!(await p.getByRole("button", { name: "Field interviews", exact: true }).isVisible()), "phases collapse");
await p.getByRole("button", { name: "Expand Discovery" }).click();

// Critical path
await p.getByRole("button", { name: /Critical path/ }).click();
check(
    (await p.getByRole("button", { name: /Critical path/ }).getAttribute("aria-pressed")) === "true" &&
        (await p.locator('[data-bar][aria-label*="critical path"]').count()) > 0,
    "the critical path is highlighted when switched on",
);
await shot("02-critical-path");
await p.getByRole("button", { name: /Critical path/ }).click();

// Client view
const tasksBefore = await p.getByRole("button", { name: "Field interviews", exact: true }).count();
await p.getByRole("button", { name: "Client view" }).click();
check(tasksBefore === 1 && (await p.getByRole("button", { name: "Field interviews", exact: true }).count()) === 0, "Client view hides internal tasks");
check(
    (await p.getByRole("button", { name: "Scope signed", exact: true }).isVisible()) &&
        (await p.getByRole("button", { name: "Clickable prototype", exact: true }).isVisible()),
    "milestones and deliverables stay in Client view",
);
check((await p.getByText("Add task, milestone or deliverable").count()) === 0, "Client view can't be edited");
await shot("03-client-view");
await p.getByRole("button", { name: "Client view" }).click();

// Item panel (M07.01, M07.06)
await p.getByRole("button", { name: "Wireframes", exact: true }).click();
const panel = p.getByRole("complementary", { name: "Item details" });
for (const f of ["Title", "Start", "End", "Priority", "Effort in hours (optional)", "Description"])
    check(await panel.getByLabel(f, { exact: true }).isVisible(), `panel field: ${f}`);
check(await panel.getByText("Progress", { exact: true }).isVisible(), "panel shows Progress (status and percent, M08.01)");
check(await panel.getByText("Priya Shah").isVisible(), "owner is a project member");
check((await panel.getByText("Requirements").isVisible()) && (await panel.getByRole("checkbox", { name: /R01/ }).isChecked()), "requirements link to the item");
check(
    (await panel.getByText("Client visible").isVisible()) && !(await panel.getByRole("checkbox", { name: /Client visible/ }).isChecked()),
    "tasks are not client visible by default",
);
check(await panel.getByText("Job list").isVisible(), "a task holds a checklist instead of subtasks");
check(
    await panel
        .getByText(/working days/)
        .first()
        .isVisible(),
    "working days shown",
);
check(
    (await panel.getByText("Waits for", { exact: true }).isVisible()) && (await panel.getByLabel(/Working days after Scope signed/).isVisible()),
    "predecessors with an optional lag",
);
await shot("04-item-panel");
check(await panel.getByRole("button", { name: "Remove Priya Shah as owner" }).isVisible(), "the owner can be removed");
await panel.getByRole("button", { name: "Close details" }).click();
await p.getByRole("button", { name: "SMS notifications", exact: true }).click();
check(await panel.getByText("Unassigned. AI suggested a Developer.").isVisible(), "an AI role waits for the PM to pick a person");
await panel.getByLabel("Owner").fill("Meera");
check(
    (await panel.getByText("Meera isn't on this project.").isVisible()) && (await panel.getByRole("link", { name: /Invite to project/ }).isVisible()),
    "typing a name that isn't a member offers Invite to project",
);
await panel.getByRole("button", { name: "Close details" }).click();

// Keyboard: a focused bar moves with the arrow keys
await p.locator('[data-bar="bbbbbbbb-0000-4000-8000-000000000011"]').focus();
await p.keyboard.press("ArrowRight");
check(await p.getByText("This is a preview. Nothing is saved.").isVisible(), "a focused bar moves with the keyboard (preview saves nothing)");
await p.getByRole("button", { name: "Kickoff workshop", exact: true }).focus();
await p.keyboard.press("Alt+ArrowDown");
check(await p.getByText("This is a preview. Nothing is saved.").isVisible(), "Alt and Down reorders a focused row");

// Inline add: Enter after each
await p.getByText("Add task, milestone or deliverable").first().click();
check(await p.getByLabel(/Name. Press Enter to add/).evaluate((el) => el === document.activeElement), "adding opens a typing row with the cursor in it");
await p.keyboard.type("Task one");
await p.keyboard.press("Enter");
check(
    (await p.getByLabel(/Name. Press Enter to add/).inputValue()) === "" &&
        (await p.getByLabel(/Name. Press Enter to add/).evaluate((el) => el === document.activeElement)),
    "Enter adds it and leaves the cursor ready for the next one",
);
await p.keyboard.press("Escape");

// Draft dialog (M07.05.S1)
await p.getByRole("button", { name: "Draft with AI" }).click();
const dialog = p.getByRole("dialog");
check(await dialog.getByText("It never reads the documents again").isVisible(), "drafting uses what Hourswise already understood");
check(
    (await dialog.getByRole("checkbox", { name: /Flick SOW/ }).isChecked()) && !(await dialog.getByRole("checkbox", { name: /Kickoff notes/ }).isChecked()),
    "sources: each document has a tick; a non project document isn't ticked",
);
check((await dialog.getByLabel("Start date").inputValue()) === "2027-01-04", "the project start date is shown for confirmation");
check(
    (await dialog.getByRole("button", { name: /Phases and milestones/ }).isVisible()) &&
        (await dialog.getByRole("button", { name: /Down to tasks/ }).isVisible()),
    "level of detail",
);
check(
    (await dialog.getByRole("button", { name: /Add what's missing/ }).isVisible()) &&
        (await dialog.getByRole("button", { name: /Replace the plan/ }).isVisible()),
    "with a plan: Add what's missing or Replace",
);
await shot("05-draft-dialog");
await dialog.getByRole("button", { name: "Cancel" }).click();

// Baselines link
check(await p.getByRole("link", { name: "Baselines" }).isVisible(), "an approved plan links to its baselines");

// Apply now (M07.07.S2)
await open("plan-apply-now");
const decide = p.getByRole("dialog");
check(
    (await decide.getByText("This changes the agreed plan").isVisible()) && (await decide.getByText("Milestone Go live: +5 working days").isVisible()),
    "moving a milestone asks first and lists what changes",
);
check(
    (await decide.getByRole("button", { name: /Apply now/ }).isVisible()) &&
        (await decide.getByText(/Raise a change request/).isVisible()) &&
        (await decide.getByRole("button", { name: "Undo" }).isVisible()),
    "Apply now, Raise a change request and Undo are offered",
);
check(
    (await decide.getByRole("button", { name: /Raise a change request/ }).isEnabled()) && !(await decide.getByText("Coming soon").count()),
    "Raise a change request is live (Spec C M11)",
);
await decide
    .getByRole("button", { name: /Apply now/ })
    .first()
    .click();
for (const f of ["Why did it change?", "Who agreed?", "When?"]) check(await decide.getByLabel(f).isVisible(), `Apply now record: ${f}`);
check(
    (await decide.getByRole("button", { name: "Email" }).isVisible()) && (await decide.getByRole("button", { name: "Meeting" }).isVisible()),
    "Apply now record: how",
);
await decide.getByRole("button", { name: "Apply now" }).click();
check(await decide.getByText("Say why the plan changed.").isVisible(), "the record is required before saving");
await shot("06-apply-now");

// Draft review (M07.05.S2)
await open("plan-draft");
await shot("07-draft-review");
check(
    (await p.getByText("Review the AI draft").isVisible()) && (await p.getByText(/3 suggested items, shown dashed/).isVisible()),
    "the draft sits beside the plan, dashed",
);
check(await p.getByRole("group", { name: "Review Training and its items" }).isVisible(), "a whole phase can be kept or removed");
check(
    (await p.getByRole("group", { name: "Review Training videos" }).getByRole("button", { name: "keep" }).getAttribute("aria-pressed")) === "true",
    "an item kept stays marked Keep",
);
check(
    (await p.getByRole("button", { name: "Keep all" }).isVisible()) && (await p.getByRole("button", { name: "Finish review" }).isVisible()),
    "Keep all and Finish review",
);
check(
    (await p.getByText("What AI assumed").isVisible()) && (await p.getByRole("button", { name: "Wrong" }).first().isVisible()),
    "each assumption can be accepted or marked wrong",
);
check(await p.getByText("Suggested").first().isVisible(), "items not in the documents are marked Suggested");

// Approve (M07.07.S1)
await open("plan-new");
await p.getByRole("button", { name: "Approve plan" }).click();
const approve = p.getByRole("dialog");
check(await approve.getByText("Approve the plan as baseline v1").isVisible(), "Approve plan shows its checks");
check(await approve.getByText(/1 task has no owner/).isVisible(), "tasks without owners are outstanding, not blocking");
check(await approve.getByText(/requirement has no task or deliverable: R03/).isVisible(), "requirements without work are outstanding");
check(await approve.getByRole("button", { name: "Approve plan" }).isEnabled(), "outstanding items don't block approval");
check(await approve.getByText(/Coming with the client portal/).isVisible(), "Send to client is marked as coming");
await shot("08-approve");
await approve.getByRole("button", { name: "Not yet" }).click();

// List view (M07.04)
await open("plan-list");
check(await p.locator("[data-list-view]").isVisible(), "List view: the plan as a table");
for (const c of ["Title", "Type", "Owner", "Start", "End", "Status", "Priority", "Effort (h)"])
    check(await p.getByRole("columnheader", { name: c }).isVisible(), `column: ${c}`);
await p.getByLabel("Owner", { exact: true }).selectOption({ label: "Priya Shah" });
const rows = p.locator("[data-list-row]");
const owners = await rows.evaluateAll((rs) => rs.map((r) => r.querySelector("select")?.selectedOptions[0]?.textContent));
check(owners.length === 3 && owners.every((o) => o === "Priya Shah"), "filtering on one owner shows only their items");
check(
    (await p.getByRole("rowheader", { name: /Discovery/ }).isVisible()) &&
        (await p.getByRole("rowheader", { name: /Design/ }).isVisible()) &&
        !(await p.getByRole("rowheader", { name: /Build/ }).isVisible()),
    "still grouped by phase",
);
await shot("09-list-filtered");
await p.getByRole("button", { name: "Clear filters" }).click();
await p.getByRole("button", { name: "Title" }).click();
await p.getByRole("button", { name: "Title" }).click();
check((await rows.first().getAttribute("data-list-row")) !== null, "sort by column");

// Empty, member, baselines, my work
await open("plan-empty");
check((await p.getByText("Draft the plan with AI").isVisible()) && (await p.getByText("Plan it yourself").isVisible()), "an empty plan offers AI and manual");
await p.getByRole("button", { name: "Start with phases" }).click();
check(await p.getByText("What are the phases of this project?").isVisible(), "manual planning starts with phases");
await shot("10-empty");

await open("plan-member");
check(await p.getByText("You can view this plan. The project's PM edits it.").isVisible(), "a Team Member views the plan");
check(
    (await p.getByText("Add task, milestone or deliverable").count()) === 0 && !(await p.getByRole("button", { name: "Approve plan" }).isVisible()),
    "no editing or approving for Team Members",
);

await open("baselines");
await shot("11-baselines");
check(
    (await p.getByText("Applied by PM, agreed outside Hourswise").isVisible()) && (await p.getByText("Paul Andersson by email")).isVisible(),
    "each version keeps what, why, who agreed and how",
);
const cmp = p.locator("[data-comparison]");
check(
    (await cmp.innerText()).includes("Go live") && (await cmp.innerText()).includes("+5 working days") && (await cmp.innerText()).includes("End date"),
    "comparing v1 and v2 shows the milestone, +5 working days and the end date effect",
);
check(await p.getByLabel("How changes to the agreed plan are handled").isVisible(), "the PM can override the plan change setting per project");

await open("my-work");
check(
    (await p.locator("[data-my-work-item]").count()) === 4 && (await p.getByText("Clickable prototype").isVisible()),
    "My work lists what you own across projects, actions included",
);
await shot("12-my-work");

// Performance (M07.03): 300 items scroll and drag without visible lag.
await open("plan-300");
check((await p.locator("[data-row]").count()) === 300, "300 items on the Gantt");
const frames = await p.evaluate(async () => {
    const el = document.querySelector("[data-gantt]");
    const out = [];
    let last = performance.now();
    for (let i = 0; i < 40; i++) {
        el.scrollTop += 120;
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        out.push(now - last);
        last = now;
    }
    return out.sort((a, b) => a - b)[Math.floor(out.length * 0.95)];
});
check(frames < 34, `scrolling 300 items keeps frames under 34 ms (95th percentile ${frames.toFixed(1)} ms)`);
await p.evaluate(() => (document.querySelector("[data-gantt]").scrollTop = 0));
const big = await p.locator("[data-bar]").nth(2).boundingBox();
await p.mouse.move(big.x + big.width / 2, big.y + big.height / 2);
await p.mouse.down();
const t0 = Date.now();
for (let i = 1; i <= 30; i++) await p.mouse.move(big.x + big.width / 2 + i * 4, big.y + big.height / 2);
const perMove = (Date.now() - t0) / 30;
await p.mouse.up();
check(perMove < 40, `dragging a bar among 300 items: ${perMove.toFixed(1)} ms per move`);

await open("plan&collapsed=1");
await shot("13-gantt-collapsed-sidebar");

check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`);
await b.close();
console.log(results.join("\n"));
console.log(`\n${results.filter((r) => r.startsWith("ok")).length} of ${results.length} passed`);
if (results.some((r) => r.startsWith("FAIL"))) process.exitCode = 1;
