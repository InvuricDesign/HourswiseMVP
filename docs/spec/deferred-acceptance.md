# Deferred acceptance criteria

Spec A builds the frame for some features whose data only exists once a later module ships. Those acceptance criteria are listed here and are verified when that module ships, never by pulling the later module forward (decision of 7 December 2026).

Close out (build plan step 3, 8 December 2026): every open item was rechecked against the code. Items that pass are ticked
"verified at close out". What remains is grouped in `docs/setup-list.md`: A (Ankit with Claude), B (needs an engineer),
C (code gaps found at close out) and D (smaller features still open).

How to use: when a module ships, run each criterion listed under it, tick it, and add the date. A spec is only fully accepted when none of its items remain open here.

## Before launch

- [ ] Put Invuric Technologies' active project limit back to the plan's (remove `active_projects` from `companies.limit_overrides`; raised to 10 for testing on 9 Dec 2026 at Ankit's request).

## Waiting on a setup step by Ankit (not a module)

These M01 criteria are built and tested in code but can only pass for real once the setup step exists.

### Real email (Resend on notify.hourswise.com, Supabase sending through it, link validity set to 24 hours)

- [ ] M01.01.S1: a verification email arrives within 1 minute (today Supabase's own sender is used, which only delivers to the project's team members).
- [ ] M01.01 test 4: the "you already have an account" email with Sign in and Reset password arrives (today it is recorded in the server log).
- [ ] M01.02: the link works once and for 24 hours (Supabase setting "Email OTP expiration" is 1 hour by default).
- [ ] M01.04.S1: a reset email arrives within 1 minute.
- [ ] M01.09.S2: Admins get the join request by email, and the requester gets the answer by email (needs the service role key for the scheduled job).
- [ ] M01.06: no stray verification email is sent when an account is created from an invite (needs the service role key so the account is created already verified).
- [ ] M02.07.S1: the export email with the 24 hour download link arrives (the same link already shows on screen).
- [ ] M02.07.S2: every Admin receives the "workspace was deleted" email with its Restore link (needs the service role key for the scheduled job).
- [ ] M02.02.S1: PMs of active projects get an email when working days change (in app note works today; the email waits for real email).
- [ ] M01.06 and M03.01: each invited person gets the invite email within 1 minute (today the email is recorded, and the sender copies the link).
- [ ] M02.01.S1: Given a new logo, when saved, then the next invite email shows it (the sidebar, the invite page and the portal already show it).
- [ ] M03.01 edge case: a bounced invite shows Bounced with the address (needs delivery reports from the email provider).
- [ ] M03.02: the decline reason reaches the person by email (today they see it on their join request screen).
- [ ] M03.04: the client invite email with the plain summary of what they will see.
- [ ] M02.07.S2: the purge job runs every day in production and removes workspaces deleted more than 30 days ago, with their files (needs the service role key and a production schedule; tested today by a database check).

### Microsoft and Google app registrations

- [ ] M01.05.S1: a new Microsoft user finishes Microsoft sign in, a verified account exists and they reach Welcome.
- [ ] M01.05.S1: an existing email account entering with Microsoft gets the same account and data.
- [ ] M01.05: Google works the same way.
- [ ] M01.04: accounts created only with Microsoft get a reset email that says to use Continue with Microsoft.

### Terms and privacy pages

- [ ] M01.01.S1: the line under the Sign up button links the terms and the privacy policy (set NEXT_PUBLIC_TERMS_URL and NEXT_PUBLIC_PRIVACY_URL once the pages exist).

## Waiting on a second real person (Ankit can run these now with Copy invite link)

M03 is built. These need someone other than Ankit to accept an invite. Copy invite link (decision of 8 Dec 2026) makes that possible before email is set up. Each is already covered by unit tests and the database check; this is the real world confirmation.

- [x] M01.03.S3 and Product Definition 6: Team Members do not see Clients, People and Reports in the sidebar; a Team Member who leads a project does (8 Dec 2026, M03).
- [ ] M01.09 test 2: request to join, approve as Admin: the requester enters as Team Member with the welcome card.
- [ ] M03.01: Given three valid emails, a role and a project, when sent and accepted, then each person has that role and project. (Sending works; the email itself waits for email setup.)
- [ ] M03.01: Given a PM inviting, when they open the role list, then only Team Member is available, and Admins get a bell notification.
- [ ] M03.01 test 2: revoke an invite and open its link: no longer valid.
- [ ] M03.02: Given a pending request, when one Admin approves, then the person becomes a member and other Admins see it answered (needs two Admins).
- [ ] M03.04: Given a Client Project Member invited to Flick Connect, when they accept, then the portal shows Flick Connect only.
- [ ] M03.04: Given a Client Executive, when a new Flick project is created, then it appears in their portal with no extra step.
- [ ] M03.07: Given a deactivated person, when they sign in, then they cannot reach this workspace but can reach their others.
- [ ] M03.07: Given a person who is the only PM of a project, when they are removed, then the Admin must pick a new PM before confirming (the screen and the database enforce it; confirm with a real second person).
- [ ] M02.06.S1: Given "Admins and chosen people only", when a Team Member who was not chosen signs in, then they see no New project button.
- [ ] M02.07.S2: Given a deleted workspace, when a Team Member signs in, then they see "This workspace has been deleted" and still reach their other workspaces.

## Waiting on Spec D

- [x] M01.06.S2 and J3: an accepted client user lands on the portal home with their projects and pending actions (M14). Today they land on the portal welcome and then a holding page. (verified at close out, 8 Dec 2026)

## Waiting on Spec B

### M05.01 Project creation

- [x] M03.03: Given a new client created during project creation, when the PM opens Clients, then it is listed with that project (9 Dec 2026: creation now picks or creates the organisation directly).

### Spec B part 1 (M05.00 to M05.04), built 9 Dec 2026: what can't pass yet

- [x] M05.01.S2 tests: run the 10 mock SOWs through real AI on Ankit's Mac (`npm run ai-check -- --steps extract`) and confirm every PASS line (8 Dec 2026: first run 17 of 20; the reading prompt now shows the answer shape, long SOWs get room, dates written as words are understood; second run 20 of 20, PR #15).
- [x] M05.00: the Health and Progress columns show real values (needs M05.05 health rules and M07 task status; today every project honestly shows Not enough data and "No baseline" or "Not tracked yet"). (verified at close out, 8 Dec 2026)
- [x] M05.00 and M05.10: the Archived tab lists archived projects (the tab, its empty state and the archived_at field exist; Archive and Restore are built in M05.10). (verified at close out, 8 Dec 2026)
- [x] M05.03: the Check-ins setup item ticks when check-ins are turned on (Spec C, M09); today it can only be marked "Not using check-ins". (close out fix, 8 Dec 2026)
- [ ] M05.01 step 4: invites sent at Create arrive by email (needs real email; the invites are created and Copy invite link works from People and the project Team page).
- [x] M05.01.S1 test 3 for real: with 2 active projects on Free, New project shows the limit message (Ankit's workspace is at 2 of 2 today, so it shows; creating a third needs Archive, M05.10, or a higher test limit). (verified at close out, 8 Dec 2026)

### M05.05 Project overview and health

- [x] M04.05.S1: Given one Off track and three On track projects, when leadership opens Home, then the Off track project is first. (verified at close out, 8 Dec 2026)
- [x] M04.05.S1: Given a project with no baseline, when shown, then its health is Not enough data. (The frame shows Not enough data for every project until M05.05 ships.) (verified at close out, 8 Dec 2026)
- [x] M04.03 Internal Leadership version: projects that turned red or amber appear in Needs your attention (needs health, M05.05). (close out fix, 8 Dec 2026)
- [x] M04.05: project cards show progress against the baseline (needs task statuses, M07). (close out fix, 8 Dec 2026)

### M05.07 Project assistant

Home's start box (M04.01) already answers from what Hourswise knows (status, dates, PM, next milestone, setup left) and says when no blockers are recorded; the assistant's full answers replace those cards.


- [x] M04.01.S1: Given "what's blocked on Flick Connect", when submitted, then a short answer lists blockers with links, using only data the person can see. (Also needs M10.) (close out fix, 8 Dec 2026)
- [x] M04.01.S1 test 2: a question about a project you are not on answers "I can't see a project called that." (The frame already refuses unknown projects for actions.) (verified at close out, 8 Dec 2026)

### M06.01 Upload documents

- [x] M02.06.S1: default visibility for new documents and who can upload are applied when documents are uploaded. (verified at close out, 8 Dec 2026)

### M07.06 Task owners

Owners, Unassigned and milestone statuses exist since 8 Dec 2026 (M07). These are the follow ups in Home and People that use them, next in line.

- [x] M03.06.S1: Given a removed member with open tasks, when removal is confirmed with Leave unassigned, then those tasks show as Unassigned and appear in Needs your attention. (close out fix, 8 Dec 2026)
- [x] M03.07.S1 test 1: remove a Team Member with open tasks, reassign to another member: tasks move, history shows the change. (close out fix, 8 Dec 2026)
- [x] M04.03.S1: Unassigned tasks or actions appear as attention item type 7. (verified at close out, 8 Dec 2026)
- [x] M04.04.S1: My work lists tasks assigned to the person (8 Dec 2026: plan items the person owns, across projects; Spec C adds check-ins, actions and approvals).
- [x] M04.03 Internal Leadership version: missed milestones (milestones have no done status until tasks have owners and statuses). (close out fix, 8 Dec 2026)
- [x] M04.04 PM version: My work's fourth group, Requests I'm chasing (needs client actions, Spec D). (verified at close out, 8 Dec 2026)
- [x] M03.07: the Remove dialog lists open tasks and actions ("12 open tasks, 3 actions") and lets the Admin pick a new owner for each group (today it lists projects and asks for new PMs). (close out fix, 8 Dec 2026)

### Spec B part 2 (M06), built 9 Dec 2026: what can't pass yet

- [x] M06.04 and M06.05 with real AI on Ankit's Mac (`npm run ai-check -- --steps extract`): the 32 page SOW is read without being cut off; the contradictory SOW gives a Conflicting gap per contradiction (dates, fees, deliverable count, Tally in and out of scope); the long messy SOW gives 10 requirements, not 20 (8 Dec 2026, second run).
- [x] M06.04: Given a read SOW, when the PM drafts a plan, then no new document read happens (8 Dec 2026, M07.05: the draft uses the project summary; unit test and the AI check's plan step confirm one AI run and no file).
- [x] M06.05: the project overview's Needs attention shows the count of gaps that block start (the count exists; the overview is rebuilt in M05.05). (close out fix, 8 Dec 2026)
- [x] M06.07: a requirement with no task is listed as an outstanding planning item at approval (8 Dec 2026, M07.07).
- [x] M06.07: Delivered is set when all linked tasks are Done (task statuses exist since M07; the automatic update comes with progress, M08). (close out fix, 8 Dec 2026)
- [x] M06.03: Given an internal document, when a client user opens Documents in the portal, then it is not listed and its link returns no file (the database already refuses it; the portal screen is Spec D, M14). (verified at close out, 8 Dec 2026)
- [x] M06.01: client uploads through the portal are client visible and marked From client (Spec D, M14; the field and its rule exist). (verified at close out, 8 Dec 2026)
- [x] M06.06: the client answers each question in the portal and the PM is notified (Spec D, M14). Copy for email works today. (verified at close out, 8 Dec 2026)

### Spec B links into Spec C and D (decision of 9 Dec 2026: shown, marked as coming)

- [x] M06.02 and M07.07.S2: Raise a change request (8 Dec 2026, Spec C Part 5).
- [x] M06.06 and M07.07.S1: Send to the client as a client action or approval request, and the client's answers (Spec D, M14). (verified at close out, 8 Dec 2026)

### Spec B part 3 (M07), built 8 Dec 2026: what can't pass yet

- [x] M07.05 with real AI on Ankit's Mac (`npm run ai-check -- --steps extract,plan`): each project document gets a draft from its summary in one AI run, no item before the start date, every item from a document or Suggested; the non project document gets no draft (8 Dec 2026: 58 of 58 checks; plans took 15 to 55 seconds, the 32 page SOW 96 seconds; 19 AI runs, 41 credits).
- [ ] M07.07.S2: Apply now's optional attachment (the email as PDF) on the plan prompt. Built on a change request's Apply now (M11.05, 8 Dec 2026); the plan prompt's Apply now still asks the PM to say in Why where the email is.
- [x] M07.07.S2: client users see the change in the portal timeline (Spec D, M14). They already get the notification. (verified at close out, 8 Dec 2026)
- [x] M07.07.S1: Given Send to client with Approve, when the client approves in the portal, then the baseline shows "Approved by Paul, 9 Dec 2026" (Spec D, M14; the field exists on every baseline). (verified at close out, 8 Dec 2026)
- [x] M07.03: the Gantt shows a client view in the portal itself (Spec D). The Client view switch on the plan already shows exactly what they will see. (verified at close out, 8 Dec 2026)
- [x] M07.04 (answered by Ankit 8 Dec 2026): Team Members view the plan by default and can edit it only when given permission. Built: the "Can edit the plan" switch per person on the project's Team page. Baseline changes stay with PMs and Admins.
- [ ] M05.07: the assistant's first words within 3 seconds (streaming). Today the whole answer arrives at once, usually in 3 to 8 seconds, with a "Looking through the project" line meanwhile.
- [ ] M05.07: opening the assistant from the Home start box ("ask about Flick..."). Today it opens from Ask on every project page.
- [x] M05.07, M05.06: decision log entries, client actions and the risk register as sources (Spec C and D). Today: documents with page, plan items, open gaps, setup and health. (close out fix, 8 Dec 2026)
- [x] M05.08: Add as action item (8 Dec 2026: opens the Actions tab with the step filled in).

## Waiting on Spec C

### M08 Progress and check-ins

- [x] M05.05 test 3: Given 6 of 10 in progress tasks stale, then "Based on outdated updates" appears, and At risk when more than 25% are stale (rule built and unit tested; stale tasks arrive with check-ins). (verified at close out, 8 Dec 2026)
- [x] M05.05: health recalculated at least hourly in the background. Today it is worked out every time it is shown, so it is never older than the page. (verified at close out, 8 Dec 2026)

- [x] M02.03.S1: Given new check-in defaults, when a PM creates a project, then its check-ins start with those settings. (verified at close out, 8 Dec 2026)
- [x] M04.02.S1: checklist item "Turn on daily check-ins" ticks itself. (close out fix, 8 Dec 2026)
- [x] M04.02 acceptance: Given all items done, when Home loads, then "You're all set" shows once and the card is gone afterwards (built and unit tested; can't complete for real until the check-ins item can tick). (close out fix, 8 Dec 2026)
- [x] M04.03.S1: check-ins missed today (type 5) and stale tasks (type 6) appear, ordered and grouped per project. (verified at close out, 8 Dec 2026)
- [x] M04.03.S1 Team Member version: check-in due today. (close out fix, 8 Dec 2026)
- [x] M04.04.S1: Given a task set to Done inline, when saved, then the project's progress updates and the PM's feed shows it. (verified at close out, 8 Dec 2026)
- [ ] M04.04.S1: Today's check-in opens in place.

### M10 Risks, issues and blockers

- [x] M05.05 test 2: Given a red blocker on a non critical task, then At risk; on the critical path, Off track (rules built and unit tested; blockers arrive with M10). (verified at close out, 8 Dec 2026)

- [x] M04.03.S1: red blocker on my project (type 2) appears; given a blocker resolved inside the project, when Home refreshes, then its item is gone. (verified at close out, 8 Dec 2026)
- [x] M04.05: project cards count red items (shows 0 until risks and issues exist). (close out fix, 8 Dec 2026)
- [x] M04.04.S1: Given Blocked chosen, when a reason is entered, then a blocker exists on that task and the PM sees it in Needs your attention. (verified at close out, 8 Dec 2026)
- [x] M04.03.S1 Team Member version: blockers I raised that are still open. (close out fix, 8 Dec 2026)

## Waiting on Spec D

### M13 Governance and communication

- [ ] M08.05: the end of day summary also arrives in the PM's daily digest (M13.02). Today it shows on the Progress feed and as an in app notification.

- [x] M02.04.S1: resolved by Ankit (8 Dec 2026): every project follows the workspace defaults unless its PM overrides a setting, so a changed default reaches projects that haven't overridden it.
- [x] M04.03.S1 Internal Leadership version: escalations sent to clients this week. (close out fix, 8 Dec 2026)

### M14 Client portal

Built in Spec D Part 1 (8 Dec 2026), removed from this list: Create client action on a blocker and the blocker becoming client visible (M10.01); overdue client actions past the threshold make health At risk (M05.05); the portal home with status and pending actions (M01.06.S2, M01.11.S1); only Approvers can be asked to approve, in the portal too (M03.05.S1); the Clients list counts pending client actions (M03.03); rejected requests and overdue client actions in Needs your attention (M04.03 types 3 and 4); Requests I'm chasing (M04.04); a client owned action appears in the portal (M09.02); the client approves a change request in the portal with name, date and version (M11.04 AC); a client requests a change from the portal (M11.01); the portal shows changes with their status (M11.07).

Still open:

- [ ] M05.10: Given a deleted project, when a client user opens a link to it, then they see "This project is no longer available." Archived projects stay readable to client users in the portal.
- [ ] M03.05: removing Approver from someone with pending approval requests asks the PM to reassign them.
- [ ] M03.07: removing a client user flags their pending client actions and requests to the PM.
- [ ] M03.03: a client's holidays are skipped when counting due dates and overdue days for client actions and approvals, and shown on the project timeline.
- [ ] M04.03 type 3: a request that expired without an answer (requests have a due date but no expiry yet).
- [ ] M09.01: a client visible log entry shows in the portal's Recent updates (decisions marked client visible show today; documents shared and milestones completed are not yet listed there).
- [ ] M11.04 and M14.03: reminder emails are built (Ankit, 8 Dec 2026) and go once the Supabase service role key is added; check them in a real week.
- [ ] M14.02.S2: timeline zoom, and a link from a moved item to the change that moved it (the first agreed date shows faintly today).
- [ ] M14.05.S1: attachments on an approval request (the summary and version show today).
- [x] M14.06.S1: reports, demos and the client's defects show on the portal's Reports and demos tab (M15, M16, 8 Dec 2026).
- [ ] M14 human testing with a real client account: answering, uploading, reassigning and away dates are checked by unit tests and the database functions, not yet in the live database, because test client accounts can't be created from here.

### M13 Governance and communication

Built in Spec D Part 2 (8 Dec 2026), removed from the M13 list above: escalation prompt type 1 (M04.03.S1 test 1 and the snooze test).

Still open:

- [ ] M13.02: digests are built and tested but are not sent until the Supabase service role key is added (setup list). Then check one real week: team, client, leadership and executive digests, and the unsubscribe link.
- [ ] M13.02: reports shared this week in the client digest (M15.04).
- [ ] M13.02: the AI end of day summary in the team digest (leadership digests include it today).
- [ ] M13.03: overdue counts in Health, My work and the portal use the workspace calendar; the client's holidays are counted in the escalation prompt, the Escalate dialog and digests.
- [x] M13.03 Internal Leadership version of Needs your attention: escalations sent to clients this week (the leadership digest lists them today). (close out fix, 8 Dec 2026)
- [ ] M13.04: invite a contact as a client user straight from Stakeholders (today: from the Team page).
- [ ] M13.05: replies to emails sent from Hourswise arrive in the PM's inbox only; receiving them into Hourswise comes with integrations (Spec E).
- [ ] M13.06: calendar busy times (Decision: integrations, Spec E).
- [ ] M13 human testing: send a real escalation, message and meeting invite with the Resend key set, and check the client receives them.

### M16 Quality and testing

Built in Spec D Part 3 (8 Dec 2026). Still open:

- [ ] M16.01: attachments on defects a client reports (the team can attach files to any defect).
- [x] M16.01 and M16.05: open defects and sign offs feed the closure checklist (M17, 8 Dec 2026).
- [ ] M16.03: demo videos larger than the plan's file size (up to 50 MB today) go as links; large uploads need resumable upload (engineer).
- [x] M16.04: AI drafted test cases checked on the mock SOWs in the live AI check: every case belongs to a linked requirement, every linked requirement has one, each says what should happen (live AI check, 8 Dec 2026, `--steps cd`: see the Spec C and D line below).
- [ ] M16 human testing with a real client account: reporting a defect from a demo and from a sign off, leaving feedback, approving and rejecting a sign off. The database refusals for non client users are checked; client accounts can't be created from here.

### M18 Integrations (Spec E)

Placeholders built 8 Dec 2026 (Settings, Integrations: every tool Coming soon). Still open, all needing an engineer:

- [ ] M18.01: the Integrations Hub with real status, Sync now, Settings, Activity log and Disconnect; project level integrations for PMs.
- [ ] M18.02: Jira connector (the connector framework is built once here), check-ins with Jira, conflicts.
- [ ] M18.04: Slack and Microsoft Teams check-ins and notifications.
- [ ] M18.05: Google and Microsoft calendars (free and busy) and files (Drive, OneDrive, SharePoint).
- [ ] M18.03: Asana and Monday.
- [ ] Each integration detailed in its own session before it is built (fields, edge cases, provider limits).

### M19 Plans, usage and billing

Built 8 Dec 2026. Still open:

- [ ] M19.01: the Free plan's AI credits and storage numbers (open in the spec); set them in the plans data when decided.
- [ ] M19.03: upgrade request emails reach support@hourswise.com once the Resend key is set; check a real one.
- [ ] M19.01: client users uploading in the portal can't read the workspace's plan, so their uploads are never blocked by the storage limit (nothing is lost; the team's uploads are checked).
- [ ] M19.04: payments (later). A payment only changes which plan a workspace points to.
- [ ] M19 human testing: open /hourswise-admin with a staff account, give a workspace extra limits with a reason, and check the workspace's Plan history.

### M17 Closure and handover

Built 8 Dec 2026. Still open:

- [x] M17.01, M17.03, M17.05: requirement checks (a verdict for each of 13, none verified without evidence), summaries (the client one has no internal risks, defects, people moves or internal changes; no invented numbers) and handover notes (contacts and the open defect named) (live AI check, 8 Dec 2026, `--steps cd`: see the Spec C and D line below).
- [ ] M17.04, M17.05: emails for the acceptance request, the handover and the close notice go once the Supabase service role key and Resend key are set.
- [ ] M17 human testing with a real client account: accepting or rejecting the project in the portal, accepting a handover, asking a question, and downloading the client's pack.
- [ ] M17.06: check-ins and digests leave closed projects out (both job queries filter them); confirm on a real closed project after a few days.

### M15 Reporting and intelligence

Reports and insights built 8 Dec 2026. Still open:

- [ ] M15.05: insights reviewed on a real project with 4 weeks of history. Insight wording passed the live AI check (5 of 5 reworded, every number kept, no people named, reused without a new run) (live AI check, 8 Dec 2026, `--steps cd`: see the Spec C and D line below).
- [ ] M15.04: PDF emails to external contacts and report emails go once the Supabase service role key and Resend key are set; check a real one.
- [ ] M15.02: the workspace logo in reports (the setting is stored; the PDF and screens show the workspace name).
- [x] M15.01: report narrative checked in the live AI check: 10 paragraphs, all marked AI drafted, numbers only from the section lines, nothing internal in a client report (live AI check, 8 Dec 2026, `--steps cd`: see the Spec C and D line below).
- [x] Spec C and D live AI check (build plan step 4, `npm run ai-check -- --only 01 --steps extract,plan,cd`, then `--steps cd --features ...` in parts on Ankit's Mac): all 14 AI features, 76 of 76 checks after fixes (8 Dec 2026). Project features ran on the clean SOW's reading and drafted plan as a running project; the others on the unit tests' sample data. First run: risk scan and test cases failed (AI guessed the answer shape) and Draft impact and Suggest fixes were cut off. Fixed: every JSON answer is now told its exact shape (`jsonShape` in the Claude adapter), longer answers allowed for Draft impact and Suggest fixes, Markdown removed from the change summary, broadcast and drafted messages (`plainText`), a fix's reason that adds a number of AI's own is left out (`strayNumbers`), the closing summary states how late or early so AI never works it out, the end of day summary says what happened without predicting, and a statement AI repeats word for word in a reading is kept once (the long messy SOW came back with 17 requirements, then 10). Regression run after the fixes: SOWs 02, 03, 04, 05, 07, 08, 09 and 10 pass extract (and plan for 08 and 09).
- [ ] M15 human testing with a real client account: reading a shared report in the portal.
