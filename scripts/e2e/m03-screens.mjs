// Browser checks and screenshots for Spec A M03 (People, Clients, project Team) from the design gallery.
// Run with the dev server on port 3100: node scripts/e2e/m03-screens.mjs (needs playwright installed).
// The gallery has no signed in person, so checks stop before anything is sent; the rules themselves are
// covered by npm test and supabase/checks/20261208150000_people_and_access.sql.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = "http://localhost:3100";
mkdirSync("test-results/m03-screens", { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 960 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const shot = async (name) => {
    await p.waitForTimeout(500);
    await p.screenshot({ path: `test-results/m03-screens/${name}.png`, fullPage: true });
};
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} ${msg}`);
const closeDialog = async () => {
    const c = p.getByRole("dialog").getByRole("button", { name: /^(Cancel|Change email)$/ });
    if (await c.count()) await c.first().click();
    else await p.keyboard.press("Escape");
    await p.waitForTimeout(300);
};
const open = async (section) => {
    await p.goto(`${base}/dev/shell?section=${section}`);
    await p.waitForLoadState("networkidle");
};

// People directory
await open("people");
await shot("01-people");
check(await p.getByText("1 person wants to join").isVisible(), "people: join request at the top");
check(
    (await p.locator("tbody span", { hasText: /^Invite expired$/ }).isVisible()) &&
        (await p
            .locator("tbody span", { hasText: /^Invited$/ })
            .first()
            .isVisible()),
    "people: invites show Invited and expired",
);
check(await p.getByText("Deactivated", { exact: true }).last().isVisible(), "people: deactivated status");
await p.getByPlaceholder("Search by name or email").fill("pri");
check((await p.locator("tbody tr").count()) === 1 && (await p.getByText("Priya Shah").isVisible()), "people: search matches as you type (M03.08)");
await p.getByPlaceholder("Search by name or email").fill("");
await p.getByRole("combobox").nth(1).selectOption("deactivated");
check((await p.locator("tbody tr").count()) === 1 && (await p.getByText("Sam Roy").isVisible()), "people: filter by status");
await p.getByRole("combobox").nth(1).selectOption("all");
await p.getByRole("button", { name: "2 projects" }).first().click();
check(await p.getByRole("link", { name: "Ops refresh" }).isVisible(), "people: projects expand");
await p.getByRole("button", { name: "Approve" }).click();
check(await p.getByRole("heading", { name: "Approve Kiran Desai" }).isVisible(), "join request: approve asks for role and projects");
await shot("02-approve-request");
await closeDialog();

// Invite dialog: live checks
await p.getByRole("button", { name: "Invite people" }).click();
await p.getByLabel("Emails").fill("neha@invuric.com, oops, new@flick.io");
await p.waitForTimeout(900);
check(await p.getByRole("button", { name: "Send 2 invites" }).isVisible(), "invite: invalid email doesn't count; valid ones can still be sent");
await shot("03-invite-dialog");
await closeDialog();

// Remove: new PM required for projects led alone
await p.getByRole("button", { name: "Actions for Priya Shah" }).click();
await p.getByRole("menuitem", { name: "Remove from workspace" }).click();
check(await p.getByLabel("New PM for Lew website").isVisible(), "remove: asks for a new PM for the project they lead");
check(await p.getByRole("dialog").getByRole("button", { name: "Remove" }).isDisabled(), "remove: blocked until a new PM is picked");
await p.getByLabel("New PM for Lew website").selectOption({ label: "Rahul Mehta" });
check(await p.getByRole("dialog").getByRole("button", { name: "Remove" }).isEnabled(), "remove: allowed once a new PM is picked");
await shot("04-remove");
await closeDialog();

// Clients
await open("clients");
await shot("05-clients");
check(!(await p.getByText("Old Partner").isVisible()), "clients: archived hidden by default");
await p.getByText("Show 1 archived").click();
check(await p.getByText("Old Partner").isVisible(), "clients: archived shown on request");
await p.getByRole("button", { name: "Add client" }).first().click();
check(
    (await p.getByRole("heading", { name: "Add client" }).isVisible()) && (await p.getByText("Never shown to the client.").isVisible()),
    "add client: internal notes say they're never shown",
);
await shot("06-add-client");
await closeDialog();

// Client page
await open("client");
await shot("07-client");
check(await p.getByText("Client Executive, every Flick Anticimex project").isVisible(), "client: executive sees every project");
await p.getByRole("button", { name: "Invite client user" }).click();
await p.getByLabel("Name").fill("Charito Reyes");
await p.getByRole("textbox", { name: "Email" }).fill("charito@gmail.com");
await p.getByRole("checkbox", { name: "Flick Connect" }).check();
check(
    await p.getByText("Charito will see Flick Connect: status, timeline, their actions, shared documents and reports.").isVisible(),
    "client invite: plain summary before sending (M03.04)",
);
await shot("08-client-invite");
await closeDialog();
await p.getByRole("button", { name: "More client actions" }).click();
await p.getByRole("menuitem", { name: "Archive client" }).click();
check(await p.getByText("still has active projects: Flick Connect").isVisible(), "archive: blocked and active projects listed");
await shot("09-archive-blocked");
await closeDialog();

// Team
await open("team");
await shot("10-team");
check(await p.getByLabel("Project role for Ankit Dev Dumra").isDisabled(), "team: the only PM can't be demoted");
check(await p.getByText("No one at Flick Anticimex can approve yet").isVisible(), "team: prompt when no Approver (M03.05)");
check(await p.getByText("Found in your documents").isVisible(), "team: contacts from documents can be invited");
await p.getByRole("button", { name: "Add people" }).click();
await p.getByLabel("Person").selectOption({ label: "Meera Iyer (Internal Leadership)" });
check(
    await p
        .getByRole("dialog")
        .getByLabel(/^Project role/)
        .isDisabled(),
    "team: Internal Leadership can't be made PM",
);
await shot("11-add-people");
await closeDialog();

// Leave
await open("leave");
check(await p.getByRole("button", { name: "Leave Invuric Technologies" }).isDisabled(), "leave: blocked until a new PM is picked");
await p.getByLabel("New PM for Lew website").selectOption({ label: "Rahul Mehta" });
check(await p.getByRole("button", { name: "Leave Invuric Technologies" }).isEnabled(), "leave: allowed once a new PM is picked");
await shot("12-leave");

// Phone
await p.setViewportSize({ width: 390, height: 844 });
await open("people");
await shot("13-mobile-people");
await open("client");
await shot("14-mobile-client");

check(errors.length === 0, "no page errors: " + errors.join(" / "));
console.log(results.join("\n"));
await b.close();
