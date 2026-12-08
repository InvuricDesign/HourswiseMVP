// Browser checks and screenshots for Spec B M06 (Documents and Requirements) from the design gallery.
// Run with the dev server on port 3100: node scripts/e2e/m06-screens.mjs
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = "http://localhost:3100";
mkdirSync("test-results/m06-screens", { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 960 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const shot = async (name) => {
    await p.waitForTimeout(500);
    await p.screenshot({ path: `test-results/m06-screens/${name}.png`, fullPage: true });
};
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} ${msg}`);
const open = async (section) => {
    await p.goto(`${base}/dev/shell?section=${section}`);
    await p.waitForLoadState("networkidle");
};

// Files (M06.01 to M06.03)
await open("documents");
await shot("01-files");
check(await p.getByRole("link", { name: "Documents", exact: true }).first().isVisible(), "Documents tab in the project header");
for (const t of ["Files", "Summary", "Requirements", "Gaps"]) check(await p.getByRole("tab", { name: new RegExp(`^${t}`) }).isVisible(), `section: ${t}`);
const rows = p.locator("tbody tr");
check((await rows.count()) === 3, "documents listed with type, version, visibility and AI status");
check(
    (await rows.first().innerText()).includes("v2 (current)") && (await rows.first().innerText()).includes("Outdated"),
    "a new version shows as current and the reading as Outdated",
);
check((await p.getByText("Client visible").first().isVisible()) && (await p.getByText("Internal only").first().isVisible()), "visibility shown per document");
check(await p.getByText(/Spreadsheets can't be read by AI yet/).isVisible(), "a file AI can't read says why");
check(
    (await p.getByText("Deleted in the last 30 days").isVisible()) && (await p.getByRole("button", { name: "Restore" }).isVisible()),
    "PMs can restore deleted documents within 30 days",
);
check(await p.getByText("Who can upload on this project").isVisible(), "the per project upload setting is shown to PMs");

// Upload: a duplicate name asks, a bad file is rejected, the rest upload
await p.getByLabel("Choose files to upload").setInputFiles([
    { name: "Flick SOW.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") },
    { name: "Kickoff meeting notes.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from("x") },
    { name: "virus.exe", mimeType: "application/octet-stream", buffer: Buffer.from("x") },
]);
await p.waitForTimeout(400);
const uploads = p.getByRole("list", { name: "Uploads" });
check((await uploads.locator("li").count()) === 3, "three files dropped together are each listed");
check(await uploads.getByText(/isn't a supported type/).isVisible(), "an unsupported file is rejected with the reason; the others continue");
check((await uploads.locator("li").filter({ hasText: "Kickoff" }).innerText()).includes("Uploaded"), "the others upload");
check(
    await uploads.getByText("Flick SOW.pdf already exists. Upload as a new version, or keep both?").isVisible(),
    "a duplicate name offers new version or keep both",
);
await uploads.getByRole("button", { name: "New version" }).click();
check(await uploads.getByText(/Added as version 3/).isVisible(), "uploaded as a new version");
await shot("02-upload-queue");

// Read with AI dialog
await p.getByRole("button", { name: "Read with AI" }).click();
check(await p.getByRole("dialog").getByText("Read with AI").isVisible(), "Read with AI asks which documents to read");
check(await p.getByRole("checkbox", { name: /Flick SOW/ }).isChecked(), "the SOW is preselected");
check(await p.getByRole("checkbox", { name: /Budget/ }).isDisabled(), "a file that can't be read can't be chosen");
await shot("03-read-dialog");
await p.getByRole("button", { name: "Cancel" }).click();

// Summary (M06.04)
await open("documents-summary");
await shot("04-summary");
check((await p.getByText("Outdated.").isVisible()) && (await p.getByRole("button", { name: "Read again" }).isVisible()), "Outdated with Read again");
check(await p.getByText("Flick SOW.pdf, page 2").isVisible(), "each part shows its source (document and page)");
check((await p.getByText("Checked by PM").count()) >= 1, "corrected parts are marked Checked by PM");
check(await p.getByText("The new document says something different. Choose one.").isVisible(), "a contradicted correction shows both");
check(
    (await p.getByRole("button", { name: "Keep mine" }).isVisible()) && (await p.getByRole("button", { name: "Use the new reading" }).isVisible()),
    "Keep mine or Use the new reading",
);
await p.getByRole("button", { name: "Correct Scope" }).click();
check(await p.getByRole("textbox", { name: "Correct Scope" }).isVisible(), "the PM can correct any part");

// Gaps (M06.05, M06.06)
await open("documents-gaps");
await shot("05-gaps");
check(await p.getByText("1 blocks the start").isVisible(), "gaps that block start are counted");
await p.getByRole("button", { name: /^Suggested/ }).click();
check(
    (await p.getByText("Nobody is named to host the app.").isVisible()) && (await p.getByRole("button", { name: "Keep" }).isVisible()),
    "AI gaps are Suggested until kept",
);
await p.getByRole("button", { name: /^Open/ }).click();
check(await p.getByText("Flick SOW.pdf, page 7  ·  Flick SOW.pdf, page 9").isVisible(), "a conflicting gap shows both sources");
await p.getByRole("button", { name: "Dismiss", exact: true }).first().click();
check(await p.getByLabel("Why dismiss").isVisible(), "Dismiss asks for a reason");
await p.getByRole("button", { name: "Cancel" }).click();
await p.getByRole("button", { name: "Resolve", exact: true }).first().click();
await p.locator("select").filter({ hasText: "Nothing else" }).selectOption("end_date");
check(await p.getByLabel("Date").isVisible(), "Resolve can settle the project end date");
await p.getByRole("button", { name: "Cancel" }).click();
await p.getByRole("checkbox", { name: /Select: The SOW gives two fees/ }).check();
await p.getByRole("button", { name: "Draft questions" }).click();
await p.waitForTimeout(400);
check(await p.getByRole("dialog").getByText("Questions for the client").isVisible(), "Draft questions opens the questions to edit");
check(
    (await p.getByRole("button", { name: "Send to client" }).isDisabled()) &&
        (await p.getByText("Send to the client arrives with the client portal.").isVisible()),
    "Send to client is shown, marked as coming",
);
check(await p.getByRole("button", { name: "Copy questions" }).isEnabled(), "Copy works now");
await shot("06-questions");
await p.getByRole("button", { name: "Copy questions" }).click();
check(await p.getByText(/The gaps are marked Asked/).isVisible(), "copied questions mark the gaps Asked");
await p.keyboard.press("Escape");
await open("documents-gaps");
await p.getByRole("button", { name: /^Resolved/ }).click();
check(await p.getByText(/Project end date updated/).isVisible(), "a resolved gap shows what it updated");

// Requirements (M06.07)
await open("documents-requirements");
await shot("07-requirements");
check(await p.getByText("1 of 2 requirements have tasks. 1 has none.").isVisible(), "coverage line");
await p.getByText("1 of 2 requirements have tasks. 1 has none.").click();
check((await p.locator("tbody tr").count()) === 1, "clicking the coverage line shows the ones without tasks");
await p.getByText(/Showing the 1 without tasks/).click();
check((await p.getByText("R01").isVisible()) && (await p.getByText("R03").isVisible()), "IDs R01, R02, R03");
check(await p.getByRole("button", { name: "Keep all 1 suggested" }).isVisible(), "suggested requirements can be kept together");
check(await p.locator("select").filter({ hasText: "Must" }).first().isVisible(), "priority Must, Should, Could");
check(await p.locator("span", { hasText: "Offline sync" }).first().isVisible(), "linked tasks shown");

// Document page (M06.02, M06.03)
await open("document");
await shot("08-document");
check((await p.getByText("Version 2").first().isVisible()) && (await p.getByText("Superseded").isVisible()), "versions: Current and Superseded");
check(await p.getByText('"Client feedback round 2"').isVisible(), "a version keeps its note");
check(await p.getByRole("button", { name: "Restore" }).isVisible(), "an older version can be restored as a new version");
await p.getByRole("button", { name: "Make client visible" }).click();
await p.waitForTimeout(300);
check(await p.getByText(/Charito Lind, Jonas Berg/).isVisible(), "making a document client visible names who will see it");
await p.getByRole("button", { name: "Cancel" }).click();
await p.getByRole("button", { name: "Compare" }).click();
await p.waitForTimeout(300);
check(await p.getByText("The end date moved from 30 April to 14 May 2027.").isVisible(), "What changed lists the difference");
check(
    (await p.getByRole("button", { name: "Raise a change request" }).isDisabled()) && (await p.getByText("Arrives with change control.").isVisible()),
    "Raise a change request shown, marked as coming",
);
await shot("09-what-changed");

// Empty
await open("documents-empty");
await shot("10-empty");
check(await p.getByText("No documents yet").isVisible(), "empty state with the action that fills it");

await p.setViewportSize({ width: 390, height: 844 });
await open("documents");
await shot("11-mobile");

check(errors.length === 0, "no page errors: " + errors.join(" / "));
console.log(results.join("\n"));
await b.close();
