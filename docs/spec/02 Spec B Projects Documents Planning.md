# Hourswise Functional Spec B: Projects, Documents, Planning

Dec 7, 2026 · @Ankit Dev Dumra

## About this spec

This spec defines how modules M05 Projects, M06 Documents and Requirements and M07 Planning and Baseline work, story by story. It follows the same template, IDs and conventions as Functional Spec A, and builds on the Hourswise Product Definition and Spec A (both signed off 7 December 2026).

**Built today vs this spec.** These three modules are partly built: project creation with AI extraction, a document list, manual and AI planning on a Gantt, and baseline approval. This spec closes the gaps found in the SOW audit of 4 December 2026. Each story marks **Change from build** where behaviour changes.

**Biggest changes from what is built**

| Area | Today | This spec |
| --- | --- | --- |
| Client | Free text client name | Linked to a client organisation (Spec A, M03.03) |
| Creation | One long form, created straight from it | Short steps with a Review step before Create |
| AI extraction | Runs automatically after upload | Offered after upload: "Fill details from these documents" |
| Plan limit | Not enforced | Checked before the PM starts, not only at Create |
| Owners | Free text names | Project members only |
| Health | Not defined | Calculated with visible reasons (M05.05) |
| Approval | Blocked until every item has dates | Approve with outstanding planning items listed (M07) |

**Decisions needed from Ankit in this spec** are marked **Decision** and repeated at the end of each module.

**Status.** Signed off by Ankit on 7 December 2026.

**Build answers (9 December 2026, Ankit).** Buttons that lead into Spec C or D are shown disabled, marked with when they arrive. The real AI checks on the mock SOWs run on Ankit's Mac after M06 and after M07. Existing projects were converted automatically: free text clients linked to organisations, plain budgets split into amount and currency, and free text owners matched to members in M07 (otherwise Unassigned).

## Journeys in this spec

**J5. Project from documents to approved baseline**

1. PM starts a project from Home or Projects; Hourswise confirms there is room under the plan limit (M05.01).
2. Uploads the SOW and PRD and chooses Fill details from these documents (M05.01, M06.04).
3. Reviews the suggested details, completes what is missing, links the client organisation, adds team and client people now or later.
4. Reviews and creates. Anything skipped becomes an outstanding setup item (M05.03).
5. Reviews requirement gaps and sends client questions (M06.05, M06.06).
6. Drafts the plan with AI, reviews it item by item, adjusts it on the Gantt (M07.05, M07.03).
7. Approves the plan as baseline v1; open planning items are listed (M07.07).
8. Returns to the project overview, which now shows health (M05.05).

**J6. Manual project**

Same as J5 without documents or AI: details typed in, plan built by hand. Every step must feel as smooth as the AI path.

**J7. Client sees the plan**

1. PM invites the client users during or after creation (Spec A, M03.04).
2. After baseline approval, the PM sends the plan to the client Approver for acknowledgement or approval (M07.07).
3. The client sees the Gantt overview of phases, milestones and deliverables in the portal (Spec D, M14).

## M05 Projects

A project is the unit everything else hangs on. This module covers finding projects, creating one in under 5 minutes (manual) or 2 minutes (from documents), the overview that tells everyone how it is going, and editing, archiving or deleting it.

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Projects list | Find and filter projects; Drafts and Archived tabs | M05.00.S1 |
| New project: Start | From documents, or Set up manually | M05.01.S1 |
| New project: steps 1 to 4 | Client, Details, Documents, People | M05.01.S1, S2 |
| New project: Review | Check everything, then Create | M05.01.S1 |
| Project overview | Health, progress, attention, setup items, AI summary | M05.03 to M05.08 |
| Project assistant (side panel) | Ask questions about the project | M05.07.S1 |
| Project settings | Edit details, archive, delete | M05.09, M05.10 |

### M05.00 Projects list

**M05.00.S1 Find my projects**

**Story.** As any internal user, I want to see and filter the projects I can access, so that I get to the right one fast.

**How it works**

- Each row: name, client, PM, health, progress against baseline, next milestone, status, last updated.
- Search by name or client; filters: status, client, PM, health; sort by any column (default: health worst first).
- Tabs: Active, Drafts (my unfinished project drafts), Archived.
- New project button (hidden for people not allowed to create projects, Spec A M02.06).
- A usage line for the PM and Admin: "2 of 2 active projects on the Free plan".

**Acceptance criteria**

- Given a Team Member, when they open Projects, then only projects they belong to are listed.
- Given Internal Leadership, when they open Projects, then all projects are listed and New project is hidden.

### M05.01 Create a project

**M05.01.S1 Create a project step by step**

**Story.** As a PM, I want to set up a project in a few short steps, skipping what I don't know yet, so that the project exists today and I fill gaps later.

**How it works**

1. **Limit check first.** New project checks the plan limit before anything is typed. At the limit: "You're using 2 of 2 active projects on the Free plan." Options: archive or close a project, or upgrade (M19). The PM never fills a form only to be blocked at the end.
2. **Start.** Two cards: Start from documents (upload a SOW, PRD or proposal; Hourswise fills the details) or Set up manually.
3. **Step 1, Client.** Client project or Internal project. For a client project: choose a client organisation, or create one inline (name, website).
4. **Step 2, Details.**

| Field | Required | Notes |
| --- | --- | --- |
| Project name | Yes | 2 to 160 characters |
| Scope summary | No | Large, expandable text area (at least 12 lines visible), rich text: headings, bullets |
| Start date | No | Missing becomes a setup item |
| End date | No | Must be on or after start |
| Project time zone | Yes | Defaults to the workspace time zone |
| Client time zone | No | Client projects only; shows the working hours overlap |
| Budget | No | Amount and currency; always internal only |

5. **Step 3, Documents.** Upload files (optional). If any are uploaded, the button Fill details from these documents appears (M05.01.S2).
6. **Step 4, People.** Add internal team members with a project role (or invite new ones), and client users (or invite them). Each part has Add now or Later.
7. **Review.** Every step summarised in one page, with Edit beside each section. Items left empty are listed as "Will be added to setup items". Create project.
8. On Create: the project is Active, the PM is its PM, invites are sent, and the PM lands on the project overview.

**Rules**

- Only the name, type, and client (for client projects) are required. Everything else can be skipped.
- **Change from build:** steps replace the single long form; a Review step comes before Create; the client is an organisation, not free text; the scope area is much larger.
- Steps can be visited in any order through the step bar; Back never loses data.
- The whole flow autosaves as a draft (M05.04).
- Budget, internal notes and documents default to internal only (Product Definition, section 3).

**Edge cases**

| Case | What happens |
| --- | --- |
| Limit reached while the PM is mid way (another PM created a project) | Create shows the limit message; the draft is kept. |
| End date before start date | Message under End date; Review lists it as a problem; Create is disabled until fixed. |
| Client organisation created inline with a near duplicate name | "Did you mean Flick?" (Spec A, M03.03). |
| Create fails | "We couldn't create the project. Nothing was lost." Try again. |
| Project name already used by another active project | Allowed, with a note: "Another project is called Flick Connect." |

**Acceptance criteria**

- Given a workspace at its active project limit, when a PM clicks New project, then the limit message shows before any form.
- Given only a name and type, when the PM creates the project, then it is Active, and dates, plan, team, documents and client contacts appear as setup items.
- Given a filled form, when the PM opens Review and edits step 2, then they return to Review with all other steps unchanged.

**Tests**

1. Create an internal project with only a name: created; setup items listed.
2. Create a client project and a new client inline: the client appears under Clients.
3. With 2 active projects on Free, click New project: limit message, no form.
4. Enter an end date before the start date: blocked with a clear message.

**M05.01.S2 Fill details from documents**

**Story.** As a PM with a SOW in hand, I want Hourswise to read it and fill the project details for me to check, so that I don't retype what is already written.

**How it works**

1. After upload (Start from documents, or step 3), Fill details from these documents is offered. **Change from build:** it is no longer automatic.
2. Hourswise reads the documents once into the project summary (M06.04) and fills: client (matched to an existing organisation, or suggested as new), project name, scope summary, start and end dates, budget, time zones, deliverables (kept for planning), client people named in the documents (as suggested client contacts).
3. Each filled field shows Suggested and its source ("SOW, page 3"). Fields the PM typed are never overwritten.
4. Gaps and contradictions found while reading appear on Review and later in the Requirement Gap Checker (M06.05).

**AI**

| Item | Rule |
| --- | --- |
| Input | The uploaded documents (read once; see M06.04) |
| Output | Field values, each with source and confidence; a list of gaps and contradictions |
| Time limit | Progress shown at once; most documents done within 30 seconds |
| Fallback | Manual entry; uploaded files are kept |

**Edge cases** follow the AI rulebook (Product Definition 8.1). Specific to this story:

| Case | What happens |
| --- | --- |
| Not a project document (meeting minutes) | "This doesn't look like a project document." Nothing is filled. The PM continues manually. |
| End date before start date in the document | Both left empty and flagged "The SOW gives an end date before the start date." |
| Two different budgets | Budget left empty; both values shown with their sources for the PM to choose. |
| Client in the document matches no organisation | Suggests creating it; never creates it on its own. |

**Acceptance criteria**

- Given a clean SOW, when filled, then name, client, dates and scope are suggested with sources, and nothing is saved until Create.
- Given the contradictory test SOW, when filled, then no impossible date is filled in and each contradiction is listed.
- Given meeting minutes, when filled, then nothing is filled and the not a project document message shows.

**Tests:** run all 10 mock SOWs (test-fixtures/mock-sows) and compare with their expected behaviour files.

### M05.02 Client and internal projects

**M05.02.S1 Change a project between client and internal**

**Story.** As a PM, I want to fix the project type or client later, so that a mistake at creation doesn't mean starting over.

**Rules**

- Internal to client: the PM picks a client organisation; nothing becomes client visible until the PM shares it.
- Client to internal, or a change of client: the PM is warned that the old client's users lose access, and sees who they are. Pending client actions and requests to them are cancelled and listed.

**Acceptance criteria**

- Given a client project with client users, when changed to another client, then the old client's users lose access at once and the PM saw them listed before confirming.

### M05.03 Outstanding setup items

**M05.03.S1 See and finish what my project still needs**

**Story.** As a PM, I want a short list of what my project is still missing, so that I can create it now and complete it later.

**How it works**

- The overview shows a Setup card with items, each Pending or Complete, and one button each:

| Item | Complete when |
| --- | --- |
| Project dates | Start date set |
| Documents | At least one document uploaded, or marked "No documents for this project" |
| Team | At least one Team Member besides the PM |
| Client people | At least one client user invited (client projects only) |
| Plan | Baseline v1 approved |
| Check-ins | Check-ins turned on, or marked "Not using check-ins" |

- Items tick themselves when done anywhere. The card hides when all are complete.

**Acceptance criteria**

- Given a project created with only a name, when the overview opens, then all six items are Pending, each with its button.

### M05.04 Project drafts

**M05.04.S1 Never lose a half finished project**

**Story.** As a PM interrupted mid setup, I want my progress saved, so that I can finish when I have the missing details.

**Rules**

- Project creation saves a draft as the PM types (built today).
- Leaving with a draft shows: "Your project is saved as a draft. Continue later from Projects, Drafts."
- Drafts are private to their author, kept 30 days, and don't count toward the active project limit.
- Uploaded files in a draft are kept with it.

**Acceptance criteria**

- Given a draft, when the PM signs in the next day, then Projects, Drafts shows it and Continue opens the same step.

## M06 Documents and Requirements

This module is the project's single, versioned home for documents, and the place where Hourswise turns them into a stored understanding of the project: requirements, gaps and questions for the client. Documents are read by AI once; everything later reuses that reading.

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Documents (project section), Files tab | All documents with type, version, visibility, AI read status | M06.01 to M06.03 |
| Document page | Preview, versions, visibility, Read with AI | M06.02, M06.04 |
| Project summary | What Hourswise understood from the documents | M06.04.S1 |
| Requirements tab | Requirements with status and linked tasks | M06.07.S1 |
| Gaps tab | Missing, unclear and conflicting points; client questions | M06.05.S1, M06.06.S1 |

### M06.01 Upload documents

**M06.01.S1 Add documents to the project**

**Story.** As a PM or Team Member, I want to add project documents with a clear type, so that everyone finds the right, current file in one place.

**How it works**

1. Upload by dragging files onto Documents, or with Upload. Several files at once.
2. Each file gets a type: SOW, PRD, Proposal, Contract, Design, Meeting notes, Other. Hourswise suggests the type from the file name; the uploader can change it.
3. Each file is saved with uploader, date, size, version 1, and visibility Internal only (or the workspace default, Spec A M02.06).

**Rules**

- File types and the 50 MB limit follow the Product Definition, section 8.5.
- Who can upload is a setting: PMs and Team Members (default), or PMs only. The Admin sets the workspace default (Spec A, M02.06); a PM can change it per project in Project settings. Team Members never delete others' documents. **Change from build:** uploads today are PM only and have no type.
- Client users upload through client actions in the portal (Spec D, M14); their files are client visible by default and marked "From client".

**Edge cases**

| Case | What happens |
| --- | --- |
| A file with the same name already exists | "SOW.pdf already exists. Upload as a new version, or keep both?" |
| File too large or unsupported | That file is rejected with the reason; the others upload. |
| Upload interrupted | The file shows Failed with Retry; nothing half uploaded is listed as done. |
| Password protected PDF | Uploaded and stored; Read with AI is unavailable, with the reason. |

**Acceptance criteria**

- Given three files dropped together, when upload finishes, then all three are listed with suggested types and Internal only visibility.
- Given a duplicate name, when uploaded, then the new version option is offered.

### M06.02 Versions

**M06.02.S1 Replace a document and keep its history**

**Story.** As a PM, I want to upload a new version of the SOW without losing the old one, so that the team always works from the latest and I can see what changed.

**How it works**

1. On a document: Upload new version. The new file becomes Current; the previous one becomes Superseded.
2. Versions lists every version with uploader, date and an optional note ("Client feedback round 2").
3. Restore makes an older file current again, as a new version (history is never rewritten).
4. **What changed** (on request, AI): a short list of the differences between two versions that matter to the project: scope, dates, budget, deliverables, requirements. Each difference offers Raise a change request (M11, Spec C).

**Rules**

- A new version of a document that was read by AI marks the project summary Outdated (M06.04.S1).
- Deleting a document removes it from lists; Admins and the PM can restore it for 30 days.

**AI (What changed)**

| Item | Rule |
| --- | --- |
| Input | The two versions' text |
| Output | Differences grouped by scope, dates, budget, deliverables, requirements, each with where it is in both versions |
| Fallback | Both versions side by side for the PM to compare |

**Acceptance criteria**

- Given a new SOW version, when uploaded, then the old one is Superseded, the project summary shows Outdated, and Read again is offered.
- Given What changed on two versions where only the end date moved, when run, then the date change is listed and nothing else.

### M06.03 Client visibility

**M06.03.S1 Choose which documents the client can see**

**Story.** As a PM, I want to share specific documents with the client portal, so that the client sees what they need and nothing internal.

**Rules**

- Each document has a visibility switch: Internal only, or Client visible. Making one client visible asks for confirmation and names who will see it.
- Visibility applies to the whole document and all its versions.
- Files uploaded by the client are client visible and can't be made internal only, so a client never loses a file they gave.

**Acceptance criteria**

- Given an internal document, when a client user opens Documents in the portal, then it is not listed and its link returns no file.

### M06.04 AI reading and the project summary

**M06.04.S1 Have Hourswise understand our documents once**

**Story.** As a PM, I want Hourswise to read the key documents once and keep what it learned, so that planning, gap checks, change analysis and answers all reuse it without paying again.

**How it works**

1. Reading starts from Fill details from these documents (M05.01.S2) or Read with AI on a document page. The PM chooses which documents to read (SOW, PRD and proposal are preselected).
2. Hourswise reads them into the **project summary**: scope, deliverables, milestones and dates, budget and payment terms, people and roles named, requirements, assumptions, exclusions, and gaps.
3. The Project summary page shows each part with its source (document and page). The PM can correct any part; corrected parts are marked as checked by the PM.
4. When a read document gets a new version, the summary shows Outdated with Read again. Reading again reads only the changed documents and keeps the PM's corrections unless the new text contradicts them, in which case both are shown for the PM to choose.

**AI**

| Item | Rule |
| --- | --- |
| Input | The chosen documents' text; images and scans read where possible |
| Output | The structured summary, each item with source and confidence |
| Cost | One read per document version; later features reuse the summary (Product Definition, 8.1 rule 4) |
| Time limit | Progress shown per document; most finish within 30 seconds each |
| Fallback | Planning, gaps and questions all work manually without a summary |

**Rules**

- **Change from build:** today, project creation and planning each read the full documents separately. From now on, only this story reads documents; everything else uses the summary.
- Very long documents are read in parts within the step budget; no page is silently skipped. Pages that could not be read are listed.

**Acceptance criteria**

- Given a read SOW, when the PM drafts a plan, then no new document read happens and the plan's sources point to the summary's document references.
- Given a 32 page SOW, when read, then all pages are covered or the unread pages are listed.
- Given a PM correction to the budget, when the SOW is read again with no budget change, then the correction stays.

**Tests:** run the 10 mock SOWs; confirm one AI run per document and that a later plan draft makes no document read.

### M06.05 Requirement Gap Checker

**M06.05.S1 See what is missing, unclear or conflicting**

**Story.** As a PM, I want the gaps in our documents found and listed before work starts, so that I clarify them with the client early instead of discovering them mid project.

**How it works**

1. The Gaps tab lists every gap from the project summary, and any the team adds by hand.
2. Each gap has: type (Missing, Unclear, Conflicting, Assumption to confirm), what it is, source (document and page, or both sources for a conflict), importance (Blocks start, Important, Minor), status.
3. Actions on each gap: Ask the client (M06.06), Resolve (type the answer; it updates the requirement if relevant), Dismiss (with a reason).
4. The overview's Needs attention shows the count of gaps that block start.

**Rules**

- Gaps found by AI are Suggested until the PM keeps or dismisses them.
- Dismissed gaps stay visible in a Dismissed filter with their reason.

**Acceptance criteria**

- Given the contradictory mock SOW, when read, then every contradiction appears as a Conflicting gap with both sources.
- Given a resolved gap about the launch date, when resolved with a date, then the related requirement or project field shows the new value with "Resolved from gap".

### M06.06 Client questions

**M06.06.S1 Ask the client about gaps**

**Story.** As a PM, I want clear questions drafted from the gaps and sent to the client in one go, so that I get answers fast and they are recorded.

**How it works**

1. Select gaps, then Draft questions. AI writes one clear, polite question per gap, grouped by topic.
2. The PM edits, then either sends them as a client action (an information request to a chosen client user, with a due date) or copies them for an email or meeting.
3. In the portal, the client answers each question in a text box, or marks it Answered elsewhere.
4. Answers land on each gap; the PM reviews and resolves.

**Rules**

- Questions are never sent without the PM pressing Send.
- The client action follows due date, reminder and escalation rules (Product Definition, section 3).

**Acceptance criteria**

- Given 4 selected gaps, when drafted and sent, then the client user sees 4 questions in the portal and the PM sees the request as pending.
- Given a client answer, when submitted, then it appears on the gap and the PM is notified.

### M06.07 Requirements

**M06.07.S1 Keep a list of requirements linked to the work**

**Story.** As a PM, I want every agreed requirement listed and linked to the tasks that deliver it, so that nothing promised is forgotten and closure can check it.

**How it works**

1. The Requirements tab lists requirements from the project summary and any added by hand. Each has an ID (R01, R02), statement, source, priority (Must, Should, Could), status (Open, Delivered, Verified) and linked tasks.
2. When a plan is drafted (M07.05), each task links to the requirements it delivers.
3. A coverage line: "34 of 38 requirements have tasks. 4 have none." Clicking shows the 4.

**Rules**

- Priority uses Must, Should, Could. **Proposed.**
- Delivered is set when all linked tasks are Done; Verified is set by the PM (or at closure, M17).
- Requirement changes after baseline go through change control (M11).

**Acceptance criteria**

- Given a requirement with no linked task, when the plan is approved, then it is listed as an open planning item.

### M06 decisions needed

All confirmed by Ankit on 7 December 2026:

1. Team Members can upload documents (not delete others'), controlled by a setting: workspace default, overridable per project.
2. What changed between versions, on request, with Raise a change request on each difference.
3. Requirement priority as Must, Should, Could.

## M07 Planning and Baseline

Planning turns scope into a schedule people can follow, and the baseline freezes the agreed version so progress and changes are measured against it. Manual planning is a complete path; AI drafting sits on top. Approval never requires every detail to be final.

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Plan, Gantt view | Build and adjust the schedule visually | M07.01 to M07.03 |
| Plan, List view | The same plan as an editable table | M07.04.S1 |
| Plan item panel | All fields of one item | M07.01.S1, M07.06.S1 |
| Draft a plan (dialog) | Choose sources and level of detail for AI | M07.05.S1 |
| Review draft | Keep, edit or remove suggested items | M07.05.S2 |
| Approve plan | Checks, outstanding items, approve | M07.07.S1 |
| Baselines | Versions and comparison | M07.08.S1 |

### M07.01 Manual plan

**M07.01.S1 Build the plan by hand**

**Story.** As a PM, I want to build phases, milestones, deliverables and tasks quickly by hand, so that I have a real plan even with no documents or AI.

**How it works**

1. Structure: **Phases** contain **milestones**, **deliverables** and **tasks**. A milestone is a single date; deliverables and tasks have a start and end.
2. Add items inline: type a title and press Enter for the next; Tab indents an item under the one above.
3. Each item's panel holds:

| Field | Applies to | Notes |
| --- | --- | --- |
| Title | All | Required |
| Phase | All but phases | Required |
| Start, end | Phases, deliverables, tasks | End on or after start; working days shown |
| Date | Milestones | Single date |
| Owner | Deliverables, tasks, milestones | Project members only (M07.06) |
| Effort | Tasks | Hours, optional; used by Resources (M12) |
| Status | Deliverables, tasks, milestones | Not started, In progress, Done, Blocked, Cancelled |
| Priority | Tasks | High, Normal, Low |
| Requirements | Deliverables, tasks | Links to M06.07 |
| Client visible | All | Phases, milestones, deliverables on by default; tasks off |
| Description | All | Rich text |

4. Items can be reordered by dragging, and moved to another phase. **Change from build:** reordering and moving between phases are missing today.

**Rules**

- No subtasks in the MVP; a task can hold a simple checklist instead. **Proposed.**
- Phase dates stretch to fit their items automatically, and are shown as derived.
- Durations count working days, skipping weekends and holidays (Spec A, M02.02).
- Plans autosave; there is no Save button.

**Edge cases**

| Case | What happens |
| --- | --- |
| End before start | Field message; the item keeps its previous dates until fixed. |
| Item placed outside the project dates | Allowed, with a warning on the item and on Approve. |
| Deleting a phase with items | Asks to move the items to another phase or delete them with it. |

**Acceptance criteria**

- Given an empty plan, when the PM types 10 tasks pressing Enter after each, then 10 tasks exist in the current phase without touching the mouse.
- Given a task dragged to another phase, when dropped, then it belongs to the new phase and keeps its dates.

### M07.02 Dependencies and critical path

**M07.02.S1 Link work that must happen in order**

**Story.** As a PM, I want to link items that depend on each other and see the critical path, so that I know which delays will move the end date.

**How it works**

1. Draw a link on the Gantt from one bar's end to another's start, or pick predecessors in the item panel.
2. The critical path (the chain that sets the end date) is highlighted when switched on.
3. If a predecessor moves later so that a dependent item now starts too early, the dependent is flagged, and Shift dependents moves all affected items in one click.

**Rules**

- Only finish to start links, with an optional lag in working days. **Proposed.**
- Dependents are never moved automatically; the PM chooses Shift dependents. **Proposed.**
- A link that would create a loop is refused: "This would make Design wait for itself."

**Acceptance criteria**

- Given A before B, when A's end moves past B's start, then B is flagged and Shift dependents moves B and its own dependents by the same working days.

### M07.03 Gantt view

**M07.03.S1 See and adjust the schedule visually**

**Story.** As a PM, I want a clear, fast Gantt chart, so that I can shape the schedule by dragging and see it as my client will.

**How it works**

- Built today and kept: drag to move, drag edges to resize, keyboard moves, dependencies, critical path.
- Added: zoom by day, week or month; a Today line; weekends and holidays shaded; milestones as diamonds; phases collapse and expand; after approval, the baseline shown as a thin bar under each item so slips are visible.
- **Client view** switch: shows exactly what client users see (only client visible items).

**Rules**

- Every Gantt action works by keyboard (Product Definition, section 10).
- Performance: 300 items scroll and drag without visible lag.

**Acceptance criteria**

- Given an approved baseline and a task moved 3 days later, when viewed, then the baseline bar shows the original dates under the moved bar.
- Given Client view, when switched on, then internal tasks are hidden.

### M07.04 List view

**M07.04.S1 Work on the plan as a table**

**Story.** As a PM or Team Member who prefers lists, I want the plan as a table, so that I can scan and edit it quickly without a chart.

**How it works**

- Rows grouped by phase; columns: title, type, owner, start, end, status, priority, effort.
- Inline editing of every column; sort and filter by owner, status and dates.
- Changes appear on the Gantt at once, and the reverse.

**Acceptance criteria**

- Given a filter on one owner, when applied, then only that owner's items show, still grouped by phase.

### M05.05 Project overview and health

**M05.05.S1 Know where my project stands in one glance**

**Story.** As a PM, I want the overview to tell me how the project is doing and why, so that I know in a minute whether to act and where.

**How it works**

The overview, top to bottom:

1. **Header:** name, client, PM, dates, baseline version, status.
2. **Health** with its reasons (rules below), and when it was last calculated.
3. **Progress:** planned complete versus actual complete, as of today, against the baseline; days ahead or behind on the end date.
4. **Next milestones:** the next 3, each with date, owner and on time, at risk or late.
5. **Needs attention:** the same item types as Home (Spec A, M04.03), for this project only.
6. **Setup** (until complete, M05.03).
7. **AI summary** (M05.06), and **Next steps** (M05.08).

Every block links to the section that resolves it.

**Health rules** (**Decision**; proposed starting rules, all thresholds are project settings)

| Health | When |
| --- | --- |
| Not enough data | No approved baseline yet |
| Off track | A milestone is past its baseline date and not done; or the forecast end date is more than 10 working days past the baseline end; or a red blocker sits on the critical path |
| At risk | Planned complete is more than 10 points ahead of actual complete; or any red blocker; or a client action is overdue past the escalation threshold; or more than 25% of in progress tasks are stale |
| On track | None of the above |

- Health always shows its reasons as a list ("Design review milestone is 3 days late"), each linked to the item.
- Stale data lowers confidence: if more than half of in progress tasks are stale, health shows "Based on outdated updates".
- The PM can add a health note (for example, "Client agreed new date verbally"), shown beside the health. The PM cannot overwrite the calculated health. **Decision.**
- Health is recalculated whenever a task, blocker, client action or baseline changes, and at least hourly.

**Edge cases**

| Case | What happens |
| --- | --- |
| No tasks yet, only phases | Progress uses phases and milestones; health is Not enough data until baseline approval. |
| Project not started (start date in future) | Health On track unless setup items are overdue; shows "Starts in 6 days". |
| AI unavailable | Overview fully works; the AI summary card says it is unavailable. |

**Acceptance criteria**

- Given a milestone 1 day past its baseline date and not done, when health recalculates, then it is Off track with that milestone named as the reason.
- Given no approved baseline, when the overview opens, then health is Not enough data, never On track.
- Given a healthy project, when the overview opens, then it shows On track and no item is flagged.

**Tests**

1. Approve a baseline, move today past a milestone date without completing it: Off track with the reason.
2. Add a red blocker on a non critical task: At risk.
3. Mark 6 of 10 in progress tasks stale: "Based on outdated updates" appears.

### M05.06 AI project summary

**M05.06.S1 Get a short written summary of the project**

**Story.** As a PM or leader, I want a short summary of where the project is, so that I can brief someone or myself in seconds.

**How it works**

1. The AI summary card shows the last summary with its date, or a Summarise button.
2. The summary is 5 to 8 lines: status in one line, what moved since the last summary, risks and blockers, what's next, what needs the PM.
3. Copy, and Regenerate. When project data has changed since, the card says "Out of date".

**Rules**

- Built from Hourswise's stored data only (plan, progress, register, client actions, project summary), never by re reading documents.
- Only data the viewer can see goes in.
- Generated on request, not automatically. **Proposed**, to protect AI credits.

**Acceptance criteria**

- Given a Team Member who can't see budget, when they generate a summary, then budget never appears in it.

### M05.07 Project assistant

**M05.07.S1 Ask questions about my project**

**Story.** As a PM or Team Member, I want to ask questions in plain words ("what did the client agree about payment milestones?"), so that I find answers without digging through documents and tools.

**How it works**

1. Ask opens a side panel on any project page (or from the Home start box).
2. The person types a question. The answer is short and lists its sources (document and page, decision log entry, task), each clickable.
3. Follow up questions keep the context of the panel. History is kept per person per project for 30 days.

**AI**

| Item | Rule |
| --- | --- |
| Input | The question, the project summary, and the records the person may see |
| Output | An answer with sources, or "I couldn't find that in this project" |
| Time limit | First words within 3 seconds |
| Fallback | Search results for the question's key words |

**Rules**

- Never answers beyond the project's data; general knowledge questions are declined politely.
- Never reveals internal only data to a person who can't see it.
- Read only: it never changes anything. It can offer a link to the screen that does.

**Acceptance criteria**

- Given a question answered in the SOW, when asked, then the answer cites the SOW page.
- Given a question with no answer in the project, when asked, then it says so instead of guessing.

### M05.08 AI next steps

**M05.08.S1 Suggest what I should do next**

**Story.** As a PM, I want up to 3 suggested next actions with reasons, so that I don't miss what matters most.

**How it works**

1. Next steps (on request) returns up to 3 suggestions, each with a reason and source ("Chase Charito's brand assets: blocking Design for 4 days").
2. Each has Do it (opens the right screen, prefilled), Add as action item, or Dismiss.

**Rules**

- Suggestions never act on their own. Dismissed suggestions are not repeated unless the situation changes.

### M05.09 Edit project details

**M05.09.S1 Edit details after creation**

**Story.** As a PM, I want to change project details as things evolve, so that the record stays true.

**Rules**

- Everything set at creation can be edited in Project settings.
- Changing project dates after a baseline exists does not move the baseline; Hourswise offers Apply now or Raise a change request, as in M07.07.S2. **Decision** linked to M07.07.S2.
- Every change goes to change history.

### M05.10 Archive, restore and delete

**M05.10.S1 Archive or delete a project**

**Story.** As a PM or Admin, I want to archive a finished or paused project, or delete one made by mistake, so that the list stays focused.

**How it works**

- **Archive:** the project becomes read only and moves to the Archived tab. Client users keep read access to it in the portal. **Restore** returns it to Active.
- **Delete:** type the project name to confirm. The project disappears for everyone, including client users. Admins can restore it for 30 days, then it is removed.

**Rules**

- Archived projects count toward the active project limit (decided 7 December 2026); restoring is blocked when the limit is reached.
- A project that is properly finished goes through Closure (M17, Spec D) rather than Archive.
- Only the PM and Admins can archive or delete.

**Acceptance criteria**

- Given an archived project, when a Team Member opens it, then nothing can be edited.
- Given a deleted project, when a client user opens a link to it, then they see "This project is no longer available."

### M05 decisions needed

All confirmed by Ankit on 7 December 2026:

1. Health rules as written in M05.05; the PM can add a note but cannot override health.
2. AI summary on request only, not automatic.
3. Changing dates after baseline offers Apply now or a change request (detailed in M07.07.S2).

### M07.05 AI plan draft

**M07.05.S1 Ask Hourswise to draft the plan**

**Story.** As a PM, I want a first draft of the plan from what Hourswise already understands about the project, so that I start from 80% instead of a blank chart.

**How it works**

1. Draft a plan opens a dialog:
   - **Sources:** the project summary's documents, each with a tick (the PM can leave some out). **Change from build:** today all documents are used.
   - **Start date:** the project start date, shown for confirmation. AI plans from exactly this date.
   - **Level of detail:** Phases and milestones only, or Down to tasks.
   - **If a plan exists:** Add what's missing, or Replace the current plan.
2. Draft. Progress is shown; the current plan is untouched while drafting.
3. The draft opens in Review (M07.05.S2).

**AI**

| Item | Rule |
| --- | --- |
| Input | The project summary (never the raw documents again), project dates, working days and holidays, team roles |
| Output | Phases, milestones, deliverables, tasks with durations, dependencies, suggested owner role ("Designer"), requirement links, and a list of assumptions |
| Sources | Each item cites the requirement or document section it comes from, or is marked Suggested |
| Time limit | Progress shown; most plans within 90 seconds |
| Fallback | Manual planning; nothing typed is lost |

**Edge cases**

| Case | What happens |
| --- | --- |
| Documents are not a project document (summary says so) | No plan is drafted. "These documents don't describe a project. Start from a typical plan, or plan manually?" (fixes the audit problem with the meeting minutes) |
| No documents at all | Offers a typical plan for the project type (for example, website build), with every item Suggested, and says so. |
| Assumptions contradict the chart | Not possible by design: AI is given the start date and every date is checked against it before Review. |
| AI returns part of a plan | The usable part goes to Review marked Partial, with what is missing listed. |
| Plan far longer than project dates | Shown in Review with "This draft ends 2 months after the project end date." |

**Acceptance criteria**

- Given a read SOW, when a plan is drafted, then no document is read again and every item has a source or Suggested.
- Given the meeting minutes mock, when drafting is tried, then no plan is drafted and both alternatives are offered.
- Given a start date of 5 January, when drafted, then no item starts before 5 January and the assumptions use that date.

**M07.05.S2 Review the draft item by item**

**Story.** As a PM, I want to accept, edit or remove each suggested item, so that only what I agree with becomes my plan.

**How it works**

1. Review shows the draft on the Gantt with suggested items dashed, beside any existing items.
2. Each item and each phase has Keep, Edit and Remove. Keep all in phase, and Keep all, speed this up. **Change from build:** today only the whole draft can be kept or discarded.
3. Assumptions are listed above the chart; each can be accepted or noted as wrong (which flags the items that depend on it).
4. Finish review: kept items join the plan; removed and unreviewed items are discarded, after a confirmation that says how many.

**Acceptance criteria**

- Given a 28 item draft, when the PM keeps one phase and removes another, then only the kept phase's items are in the plan.

### M07.06 Task owners

**M07.06.S1 Assign real people to work**

**Story.** As a PM, I want owners picked from my project team, so that people see their work, get check-ins and can be held to it.

**Rules**

- Owners are project members only. **Change from build:** owners are free text today.
- Typing a name that isn't a member offers Invite to project (Spec A, M03.06).
- AI drafts suggest an owner role ("Developer"); the PM picks the person. Items with a role but no person show as Unassigned.
- Changing an owner notifies the new owner (Product Definition, section 8.2) and keeps assignment history.

**Acceptance criteria**

- Given a task assigned to Priya, when saved, then Priya sees it in My work and gets a notification.

### M07.07 Approval and baseline

**M07.07.S1 Approve the plan as the baseline**

**Story.** As a PM, I want to approve the plan when the structure is agreed, even if some details are still open, so that execution starts and progress is measured against it.

**How it works**

1. Approve plan shows two lists:
   - **Must fix** (blocks approval): an item ending before it starts, a dependency loop, a phase with no items.
   - **Outstanding planning items** (don't block): tasks without dates or owners, requirements without tasks, items outside project dates, unreviewed AI suggestions.
2. Approve saves **baseline v1**: a frozen copy of every item, date and dependency, with approver and time.
3. The PM lands on the project overview. Outstanding planning items appear there as a checklist. **Change from build:** today approval is blocked until every item has dates, and does not return to the overview.
4. Optional, after approval: Send to client, as an Acknowledge or Approve request to chosen client users (Spec A, M03.05). Their response is stored on the baseline.

**Rules**

- Only PMs approve. The internal approval is what creates the baseline; a client response is recorded alongside it, never required for it.
- After approval, the plan stays editable for day to day work (M07.07.S2).

**Acceptance criteria**

- Given 5 tasks without owners, when the PM approves, then baseline v1 is saved and the 5 appear as outstanding planning items on the overview.
- Given a dependency loop, when Approve is pressed, then it is blocked with the loop named.
- Given Send to client with Approve, when the client approves in the portal, then the baseline shows "Approved by Paul, 9 Dec 2026".

**M07.07.S2 Change the plan after approval**

**Story.** As a PM, I want small day to day plan edits to stay quick, and real changes to the agreed plan to go through change control, so that the baseline stays meaningful and the client is never surprised.

**Rules** (confirmed with M05 decision 3)

| Change after approval | What happens |
| --- | --- |
| Status, progress, owner, effort, description | Edit freely |
| Add or move tasks without moving any milestone, deliverable end or the project end | Edit freely; shown as variance against the baseline |
| Move a milestone or a deliverable's end date, or the project end date | Hourswise asks how to handle it: **Apply now**, **Raise a change request**, or Undo |
| Add or remove a phase, milestone or deliverable | Same three choices |
| Apply now | Saves baseline v2 at once, with the record below, and informs the client |
| Change request approved (M11, Spec C) | The plan updates and baseline v2 is saved with a link to the change request |

**Apply now (already agreed with the client)**

For changes already agreed by email, call or in a meeting, the PM applies them without waiting for an approval in Hourswise. Projects must never stall on a formality.

1. The PM chooses Apply now and fills a short record: what changed (filled in automatically), why, who agreed (a client user, or a name typed in), how (email, call, meeting, other), when, and an optional attachment (for example the email as PDF).
2. Hourswise applies the change, saves baseline v2, and logs it in the Change Log (M11) as "Applied by PM, agreed outside Hourswise".
3. The client is informed: client users on the project get a notification and see the change in the portal timeline. The PM can optionally attach an Acknowledge request.

**Setting: client approval for plan changes** (workspace default, PM can override per project)

| Option | Effect |
| --- | --- |
| PM decides per change (default) | Apply now and Raise a change request are both offered |
| Always through a change request | Apply now is hidden; every baseline change needs a change request |
| Inform only | Apply now is the default; change requests are still available |

Rules:

- Every baseline change, however applied, leaves a record of what, why, who agreed and when. That record is what protects the PM if the client later disputes a date.
- Internal projects follow the same choices; "the client" is the internal stakeholder.
- The client is never asked to approve something the PM marked as already agreed, unless the PM adds an Acknowledge request.

**Acceptance criteria**

- Given an approved plan, when the PM drags a milestone 5 days later, then Apply now, Raise a change request and Undo are offered, and nothing is saved until the PM chooses. Given Apply now with who agreed and how, when confirmed, then baseline v2 is saved, the Change Log shows the record, and client users are notified.
- Given an approved change request, when applied, then baseline v2 exists and v1 is kept.

### M07.08 Baseline versions

**M07.08.S1 See how the plan has changed over time**

**Story.** As a PM or leader, I want to see every baseline version and compare them, so that I can explain to the client how and why the plan moved.

**How it works**

1. Baselines lists each version: number, date, approved by, client response, linked change request.
2. Compare any two versions: items added, removed and moved, with how many working days each moved, and the effect on the end date.
3. The Gantt can show any chosen version's bars underneath the current plan.

**Acceptance criteria**

- Given v1 and v2 where one milestone moved 5 days, when compared, then exactly that milestone shows with +5 working days and the end date effect.

### M07 build notes (8 December 2026)

- Who edits the plan: the project's PMs and Admins. Team Members view it by default and can edit it only when given permission (Ankit, 8 Dec 2026), granted per person with "Can edit the plan" on the project's Team page. A Team Member with permission edits freely but can't approve the plan or change the baseline. Leadership views it.
- Shift dependents moves each flagged item, and everything that waits on it, later by the same number of working days, so a chain keeps its shape and its gaps.
- An AI draft reads the project summary of the ticked documents, never the files. Budget and people parts are left out of what AI sees. A requirement code (R03) in an item's source links it to that requirement.
- Draft items sit beside the plan, dashed, until Finish review. Keep or Remove is remembered per item; a phase decision covers its items; keeping an item keeps its phase.
- Apply now's attachment arrives with change control (M11); the record asks the PM to say in Why where the email is.
- My work lists the plan items a person owns, across projects, until Spec C adds check-ins, actions and approvals.

### M05.05 to M05.10 build notes (8 December 2026)

- Health is worked out every time it is shown (overview, Projects list, Home), from the plan and its approved baseline, so it is never out of date. Thresholds are project settings in Project settings, Health rules. Progress weighs tasks by working days: done counts fully, in progress counts half.
- The PM or an Admin adds a health note; it shows beside health and never changes it.
- Who sees the budget is a setting (Ankit, 8 Dec 2026): a workspace default in Settings, Governance ("Admins and Leadership only" by default, or also the project's PMs, or the whole project team), which a project can override in Project settings. Admins and Internal Leadership always see it; client users never do. Only someone who already sees the budget can change who sees it.
- Everywhere the budget could show, it is held back from everyone else, by the database: the budget field, what AI read about money in a document (fees and money gaps), money differences between versions, the budget part of the summary, and anything AI writes for them. A PM who can't see budgets never sees one while setting up a project; a single budget found in the SOW is still kept for the people who do.
- A document can be "Budget holders only" (restricted): only the people who see the budget can open it (the file and its versions). Its substance still reaches everyone on the project (Ankit, 8 Dec 2026): the scope, requirements and dates Hourswise read from it feed the summary, plan draft and assistant, credited by name but not linked; the fee and money gaps never do. Only budget holders restrict a document or lift the restriction.
- AI summary, assistant and next steps all answer from one brief of what Hourswise stores (details, health, plan, readings with their pages, open gaps, setup), never from the files again. Each person's summary, steps and conversation are private to them.
- The assistant only shows an answer that cites a project source; anything else becomes "I couldn't find that in this project". With AI off it shows the project records that match the question's words.
- Next steps are found by rules (gaps that block the start, late milestones, unowned tasks, unapproved plan, setup); AI only picks and words up to 3 of them. With AI off the rule list shows. Dismiss hides a step until its situation changes.
- Changing project dates after a baseline opens the same decision as the plan (Apply now or a change request); Apply now saves a new baseline version with the record and tells client users.
- Archive makes a project read only everywhere (enforced by the database) and moves it to the Archived tab; Restore returns it. Delete needs the project name typed; Admins restore it from Recently deleted on the Archived tab for 30 days; then it and its files are removed by the nightly job.

### M07 decisions needed

All confirmed by Ankit on 7 December 2026:

1. No subtasks in the MVP; tasks can hold a checklist.
2. Finish to start dependencies only, with optional lag; dependents shift only when the PM clicks Shift dependents.
3. After approval: free edits as in the M07.07.S2 table; baseline changes offer Apply now (agreed outside Hourswise, recorded, client informed) or a change request, controlled by a workspace setting that PMs can override per project.
4. The client's acknowledgement or approval is recorded on the baseline but never required to create it.
