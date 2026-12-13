# Hourswise Functional Spec D: Clients, Reporting, Closure, Plans

Dec 7, 2026 · @Ankit Dev Dumra

## About this spec

This spec covers everything that reaches outside the delivery team, plus how the product is limited and paid for: M13 Governance and Communication, M14 Client Portal, M15 Reporting and Intelligence, M16 Quality and Testing, M17 Closure and Handover, and M19 Plans, Usage and Billing. It uses the template of Spec A and builds on the Product Definition and Specs A to C (all signed off 7 December 2026).

**None of these modules is built yet.**

**The client rule.** Every word a client reads comes from the PM, or from structured project data the PM has marked client visible. AI may draft text for clients, but nothing AI wrote reaches a client unless the PM has read and sent it. Automatic messages to clients (digests, reminders) contain only structured data: names, dates, statuses, counts.

**Decisions needed from Ankit** are marked **Decision** and listed at the end of each module.

**Status.** Signed off by Ankit on 7 December 2026.

## Journeys in this spec

**J11. A client executive checks in**

1. Paul, CTO of Flick, opens the portal from a bookmark (M14.01).
2. He sees his three projects with status, next milestone and how many actions his team owes.
3. He opens Flick Connect: where it stands, the timeline, the client visible blockers, and Charito's overdue upload (M14.02, M14.03).
4. He reassigns the upload to someone else in his team (M14.03).

**J12. Escalation**

1. Charito's upload passes the escalation threshold (M13.03).
2. The PM is prompted and escalates to Paul in one click, with a short message.
3. Paul gets an email and a portal item naming the item, owner, days overdue and what it is blocking.
4. Charito uploads; the PM confirms receipt; the blocker resolves.

**J13. Weekly client report**

1. On the report day, the PM generates the weekly client report from a template (M15.01).
2. Hourswise flags anything stale or missing; the PM reviews and edits (M15.03).
3. The PM shares it with Paul and Saurav; it appears in their portal and by email (M15.04).

**J14. Closure**

1. The PM opens Closure; a checklist is built from requirements, deliverables, defects and approvals (M17.01).
2. Open items are resolved or accepted as exceptions with a reason (M17.02).
3. The client accepts in the portal (M17.04); the handover pack goes to the receiving owner (M17.05).
4. The project closes, read only, with its full record (M17.06).

## M13 Governance and Communication

Governance decides who hears what, how often, and when a problem goes up the chain. Communication helps the PM write and record what goes out. Together they replace the PM's weekly status emails and "just checking in" messages.

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Communication (project section), Governance tab | Digests, escalation, approval settings for this project | M13.01.S1 |
| Communication, Stakeholders tab | Everyone involved, with and without logins | M13.04.S1 |
| Communication, Messages tab | Drafted and sent messages, the communication log | M13.05.S1 |
| Escalate (dialog) | Escalate an overdue client action | M13.03.S1 |
| Schedule a meeting (dialog) | Find a time and send an invite | M13.06.S1 |
| Time zones panel | Working hours overlap | M13.07.S1 |

### M13.01 Project governance rules

**M13.01.S1 Set how this project keeps people informed**

**Story.** As a PM, I want to adjust who gets updates and when escalation happens for my project, so that governance fits each client.

**How it works**

The Governance tab starts from the workspace defaults (Spec A, M02.04) and shows:

| Setting | Options | Default |
| --- | --- | --- |
| Digest per audience | Off, Daily, Weekly, per audience | Team Daily; Client Project Members Weekly; Internal Leadership Weekly; Client Executives Off |
| Escalation threshold | Working days overdue | 3 |
| Escalate to | Client Executives of the organisation, or chosen client users | All Client Executives |
| Client approval for plan changes | PM decides per change, Always through a change request, Inform only | PM decides per change |
| Digests paused | On or off | Off |

**Rules**

- Changes apply from the next digest or check, and are written to change history.
- Preview digest as any recipient shows exactly what they would receive.

**Acceptance criteria**

- Given Client Executives set to Weekly for one project, when the report day comes, then Paul receives that project's digest and not others'.

### M13.02 Project digests

**M13.02.S1 Keep each audience informed without effort**

**Story.** As a PM, I want each audience to get a short, regular update with only what matters to them, so that nobody needs to ask me for status.

**What each digest contains**

| Audience | When | Contents |
| --- | --- | --- |
| Team Member (daily) | Start of their working day | Their tasks due today and overdue, blockers on their work, changes affecting them, today's check-in link |
| Client Project Member (weekly) | Report day, 16:00 their time | Status, progress against plan, milestones in the next 2 weeks, their pending actions with due dates, client visible changes this week, reports shared this week |
| Internal Leadership (weekly) | Report day, 16:00 their time | Each project's health and reasons, red items, escalations sent |
| Client Executive (if turned on) | Report day | One line per project of their organisation: status, next milestone, overdue client actions by owner |

**Rules**

- Digests to client users contain only structured, client visible data: no AI written text (the client rule).
- Team and leadership digests may include the AI end of day summary (Spec C, M08.05) when one exists.
- A digest with nothing new is not sent.
- Every digest links to the right page and has an unsubscribe link for digests only.

**Acceptance criteria**

- Given Charito has an overdue upload, when her weekly digest is sent, then it lists the upload first with its due date.
- Given a week with no change on a project, when the report day comes, then no client digest is sent for it.

### M13.03 Escalation

**M13.03.S1 Escalate an overdue client action in one click**

**Story.** As a PM, I want to be prompted when a client action is overdue past the threshold and escalate it in one click, so that client delays reach someone who can fix them without me writing awkward emails.

**How it works**

1. When a client action is overdue past the threshold (counting the client's working days and holidays), the PM gets an escalation prompt in Needs your attention: "Charito's brand assets are 4 working days overdue and blocking Design. Escalate to Paul?"
2. Escalate opens a short dialog: recipients (preselected per governance), a message prefilled from a template with the item, owner, days overdue and what it blocks. The PM can edit it.
3. Send. The recipient gets an email and a portal item. The escalation is recorded on the client action.
4. The Client Executive can respond in the portal: Reassign to someone else in their organisation, Add a note ("Following up today"), or open the item.

**Rules**

- Hourswise never escalates on its own (Product Definition, section 3).
- Dismiss on the prompt hides it for 2 working days; it returns if still overdue.
- The same item can be escalated again after 2 working days; the message says it is a second escalation.
- **Internal escalation:** for blockers owned inside the team, the PM can escalate to Internal Leadership the same way. **Decision.**
- The message is from a template, not AI written, so it can go to the client without review. The PM can still edit it.

**Acceptance criteria**

- Given a client action 3 working days overdue with a threshold of 3, when the next check runs, then the PM sees the escalation prompt naming the owner, days and blocked work.
- Given Escalate sent to Paul, when Paul opens the portal, then he sees the item with Reassign and Add a note.
- Given the client's holiday on one of those days, when overdue days are counted, then that day is skipped.

**Tests**

1. Make a client action overdue past the threshold: the prompt appears; escalate; Paul gets the email.
2. Paul reassigns to Saurav: Saurav sees the action; the PM is notified.
3. Dismiss the prompt: it returns after 2 working days if still overdue.

### M13.04 Stakeholders

**M13.04.S1 Keep a list of everyone involved**

**Story.** As a PM, I want one list of everyone involved in the project, including people without a login, so that I know who to inform and who decides.

**How it works**

- The list shows project members, client users, and **external contacts** (name, email, organisation, role) who have no login.
- Each person has an optional note on their role in decisions (for example "Signs off budget").
- External contacts can receive shared reports by email (M15.04) and meeting invites (M13.06), and can be invited as client users later.

### M13.05 Draft and log messages

**M13.05.S1 Write project updates faster**

**Story.** As a PM, I want help drafting messages from what Hourswise knows, so that status updates, requests and reminders take a minute.

**How it works**

1. New message: choose recipients and purpose (status update, request, reminder, delay notice, other).
2. Draft (AI, optional) writes it from project data, in the PM's chosen tone (formal or friendly).
3. The PM edits, then sends by email from Hourswise or copies it to send elsewhere.
4. Sent messages are kept in the project's communication log. The PM can also log a message sent outside Hourswise (a summary and date).

**Rules**

- Replies to emails sent from Hourswise go to the PM's own inbox. Receiving messages into Hourswise comes with integrations (Spec E).

### M13.06 Smart Meeting Scheduler

**M13.06.S1 Find a time that works across time zones**

**Story.** As a PM, I want suggested meeting times that fit everyone's working hours and time zones, so that I don't do time zone maths.

**How it works**

1. Schedule a meeting: attendees, length, date range.
2. Hourswise suggests up to 5 slots inside everyone's working hours, avoiding leave and holidays, best overlap first.
3. The PM picks one; Hourswise emails a calendar invite to all attendees and logs the meeting (M09.01).
4. After the meeting, Add notes opens action extraction (Spec C, M09.02).

**Rules**

- In the MVP, slots use working hours, leave and holidays only, not people's calendars. Calendar busy times come with integrations. **Decision.**

### M13.07 Communication Window

**M13.07.S1 See when the team and client can talk**

**Story.** As a PM on a project across time zones, I want to see the hours when my team and the client are both working, so that I plan calls and urgent questions well.

**How it works**

- A day strip per weekday showing the team's and the client's working hours in the viewer's time zone, with the overlap highlighted.
- The overlap also shows on the project overview header for client projects.

**Rules**

- **F23 Communication Window** is defined as two things: this overlap view, and the escalation path in M13.03. **Decision**, closing the SOW's open item.

### M13 decisions needed

All confirmed by Ankit on 7 December 2026.

1. Client digests contain structured data only, never AI written text.
2. Internal escalation to Internal Leadership, the same way as client escalation.
3. Meeting slots use working hours, leave and holidays only until calendar integrations exist.
4. F23 Communication Window means the overlap view plus the escalation path.

### M13 build notes (8 December 2026)

- **Where it lives:** the project's Communication section now has four tabs: Log (Spec C), Messages, Stakeholders (with the Time zones panel) and Governance. The overview of a client project shows when both sides are working.
- **Governance (M13.01):** a project stores only what it overrides; everything else follows the workspace defaults (M02.04), and the screen marks overrides with Use default. Saving writes change history. Preview digest shows exactly what any team member, client user, Client Executive or leader would get for this project.
- **Digests (M13.02):** built from structured data in one place (`domain/governance.ts`) and sent by the scheduled job in each person's time zone: the team at the start of their working day (not on leave or holidays), the weekly ones on the report day at 16:00. Clients get one digest per project. A digest with nothing new is recorded and not sent; the same period is never sent twice. Client digests contain no AI text and no internal reasons. Every digest has an unsubscribe link for digests only, which changes nothing until the person presses the button. Sending needs the Supabase service role key (setup list); Preview works without it.
- **Escalation (M13.03):** at the threshold the PM's Needs your attention shows "Escalate?" naming the item, owner and days, counted on the workspace's working days plus the client's holidays. Escalate opens a template message (not AI) with recipients preselected per governance; the PM can edit both. The recipient gets an email and, for clients, the item marked "Escalated to you" in the portal with Reassign and Add a note. Dismissing hides the prompt for 2 working days; after an escalation the prompt returns 2 working days later as a second escalation. Blockers inside the team escalate to Internal Leadership from the register.
- **Client working hours (Ankit, 8 Dec 2026):** the Communication Window and meeting slots use the workspace's working hours in the client's time zone; client organisations have no hours of their own.
- **Stakeholders (M13.04):** team, client users and contacts without a login, each with an optional note on their part in decisions (team only). Contacts can get messages and meeting invites; giving one a login is done from the Team page.
- **Messages (M13.05):** a rule draft from project data is always available; AI rewrites it on request (feature `message_draft`). Messages going to anyone on the client side use client visible facts only. Email goes from Hourswise in the PM's name with replies to the PM's inbox; messages sent elsewhere are logged with a date. Everything is kept in the project's communication log.
- **Client reminders (Ankit, 8 Dec 2026):** besides the weekly digest (which Client Executives such as Paul can also get), the client user who owns an action (Charito) gets reminder emails for what is due on her or needs her input: a set number of working days before it is due (default 1), on the due date, and once on the first working day it is overdue. After that the escalation rule takes over. They go at the start of the client's working day, skip weekends and the client's holidays, and go once each. Governance holds the setting (workspace default, overridable per project). Only the owner gets them.
- **Who hears about overdue work (Ankit, 8 Dec 2026):** not every slip should reach the client's executives. By default the escalation prompt appears only when a client action is past the project's threshold and is holding up our work (linked to a blocker); the PM can widen it to every overdue item, and can always escalate anything overdue by hand from Team, Actions. The Client Executive digest names overdue items by the same rule.
- **Workspace defaults (Ankit, 8 Dec 2026):** every project follows the workspace governance defaults unless its PM overrides a setting for that project; a changed default reaches every project that hasn't overridden it. This replaces "existing projects keep theirs" in M02.04.S1.
- **Meetings (M13.06):** up to 5 slots inside everyone's working hours, avoiding leave and holidays, best overlap first, never two within an hour. The invite is a standard calendar file attached to the email, and the meeting is added to the Log for notes afterwards.

## M14 Client Portal

The portal is where client users see where their projects stand and do what is asked of them. It must be understood without training, work well on a phone, and show nothing that isn't client visible. It carries the vendor's brand; Hourswise is a small "Powered by" mark.

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Portal home | My projects and my actions | M14.01.S1 |
| Project: Status | Where it stands, next milestones, blockers, recent updates | M14.02.S1 |
| Project: Timeline | Gantt overview | M14.02.S2 |
| Project: Your actions | Uploads, information, acknowledgements, approvals | M14.03 to M14.05 |
| Project: Documents | Client visible documents and the client's uploads | M14.04.S1 |
| Project: Reports and demos | Shared reports and demos | M14.06.S1 |
| Request a change (dialog) | Ask for a change | M14.08.S1 |

### M14.01 Portal home

**M14.01.S1 See my projects and what is waiting on me**

**Story.** As a client user, I want one page showing my projects and what the vendor needs from me, so that I know in seconds whether I need to do anything.

**How it works**

1. Top: **Your actions** across all projects, overdue first, each with project, what is needed, due date and one button.
2. Below: one card per project: name, status, current phase, next milestone and date, and a count of pending client actions.
3. Client Executives see every project of their organisation and actions owned by anyone in it; Client Project Members see their assigned projects and their own actions first.

**Acceptance criteria**

- Given Paul and three Flick projects, when he opens the portal, then all three show, and overdue actions of anyone at Flick are listed with their owners.

### M14.02 Status and timeline

**M14.02.S1 See where the project stands**

**Story.** As a client user, I want an honest, plain summary of where my project is, so that I don't have to ask for a status update.

**How it works**

- Status label, mapped from health for clients: On track; Needs attention (At risk); Delayed (Off track); Planning (no baseline yet).
- The reasons behind the label, limited to client visible facts ("Design review milestone moved from 10 to 15 January").
- Progress against plan, current phase, next 3 milestones with dates.
- Client visible blockers, including those waiting on the client's own team.
- Recent updates: changes agreed, documents shared, reports shared, milestones completed.

**Rules**

- The status label is shown by default. The PM can hide it per project (Project settings), in which case the portal shows progress and milestones only. **Decision.**
- Reasons that refer to internal only data (internal risks, team performance, budget) are never shown.

**Acceptance criteria**

- Given a project At risk because of an internal risk only, when the client opens Status, then the label is Needs attention and no internal reason is shown; the PM's note (if any) is not shown either unless marked client visible.

**M14.02.S2 See the timeline**

**Story.** As a client user, I want to see the plan visually, so that I understand what happens when.

**How it works**

- A read only Gantt of client visible phases, milestones and deliverables, with Today line and zoom.
- An item moved since the first baseline shows its original date faintly and a link to the change that moved it.
- Works on a phone as a vertical list of phases and milestones.

### M14.03 Client actions

**M14.03.S1 Do what the vendor needs from me**

**Story.** As a client user, I want each request clearly stated with a due date and a way to respond, so that I don't hold up the project.

**How it works**

1. Each action shows: what is needed, why (what it blocks), due date, who asked, and the response options for its type: Upload, Answer questions, Acknowledge, Approve.
2. Reminders follow governance; overdue actions are marked.
3. A Client Executive can **reassign** any action within their organisation; the new owner and the PM are notified.

**Acceptance criteria**

- Given Paul reassigns Charito's upload to Saurav, when saved, then Saurav sees it in his actions and the PM sees the new owner.

### M14.04 Upload or mark shared elsewhere

**M14.04.S1 Provide a file or tell the vendor where it is**

**Story.** As a client user, I want to upload what is asked, or say I already shared it elsewhere, so that the project moves without duplicate effort.

**How it works**

1. Upload: one or more files with an optional note. They go to the project's Documents as "From client".
2. Shared elsewhere: a link (for example SharePoint) and an optional note.
3. Either way the action shows **Waiting for confirmation** until the PM confirms receipt, which completes it and resolves any blocker linked to it.

**Acceptance criteria**

- Given Shared elsewhere with a SharePoint link, when submitted, then the PM gets an attention item with the link and Confirm received.

### M14.05 Acknowledge and approve

**M14.05.S1 Acknowledge or approve what the vendor sends**

**Story.** As a client user, I want to see exactly what I'm asked to acknowledge or approve and respond in one click, so that agreements are quick and recorded.

**How it works**

1. The request page shows the summary written by the PM, the exact version (plan, change, deliverable, closure), attachments, and due date.
2. Acknowledge: one button. Approve: Approve, or Reject with a reason.
3. The response is recorded with name, time and version, and the PM is notified.

**Rules**

- **Backup approver:** an Approver can set an away period and name another Approver from their organisation; approval requests during that time go to both. **Decision**, from Priya's two week approver delay in research.
- A request already answered can't be answered again; a new version needs a new request.

**Acceptance criteria**

- Given Paul away with Saurav as backup, when an approval is sent to Paul, then Saurav also receives it and either can approve; the record shows who did.

### M14.06 Reports and demos

**M14.06.S1 See what the vendor has shared**

**Story.** As a client user, I want reports and demos in one place, so that I find the latest update and give feedback on work in progress.

**How it works**

- Reports shared with me (M15.04): read online or download as PDF.
- Demos (M16.03): a link or video and notes, with a feedback box. Feedback reaches the PM and is stored on the deliverable.

### M14.07 Preview as client

**M14.07.S1 See the portal exactly as my client does**

**Story.** As a PM, I want to view the portal as a specific client user, so that I'm sure what they see before sharing.

**Rules**

- Preview is read only and marked clearly "Previewing as Charito". Nothing done in preview is recorded as the client.

### M14.08 Request a change

**M14.08.S1 Ask the vendor for a change**

**Story.** As a client user, I want to request a change in the portal, so that it is captured properly instead of lost in email.

**How it works**

1. Request a change: what, why, how urgent, optional attachment.
2. It reaches the PM as a captured change request (Spec C, M11.01) and appears to the client as Received.
3. The client sees its status as the PM moves it: Received, Under review, Sent for your approval, Agreed, Declined.

**Rules**

- The client never sees the internal impact analysis, only what the PM sends.

### M14 decisions needed

All confirmed by Ankit on 7 December 2026.

1. Clients see a status label (On track, Needs attention, Delayed, Planning) by default; the PM can hide it per project.
2. Client Executives can reassign client actions within their organisation.
3. Backup approvers for away periods.

### M14 build notes (8 December 2026)

- **Where the PM manages client actions** (Ankit): inside Team, Actions, with a Client actions filter. A client action is an action item owned by a client user (or a Client Executive of the project's client). New action gives a client user one of three kinds: Do something, Upload a file, Answer questions (with the questions). Acknowledge and Approve are requests about an exact version of a change request or a plan version; they are sent from the change request (Send to client) and from Baselines (Send to client).
- **Status clients see** (Ankit): a snapshot of the team's health, saved when someone on the team opens the project and refreshed when it changed or is 15 minutes old. The portal shows its age ("Status updated 3 hours ago"). Client users never read internal tables; every portal read and write is a database function that returns client visible data only.
- Reasons shown to clients are worked out from client visible facts only: a milestone or deliverable that moved since the first baseline, overdue requests to the client, and blockers waiting on the client. A project At risk for internal reasons shows Needs attention with no reason.
- Each recipient of an approval gets their own request. An Approver away on the day it is sent also sends it to their backup. The first answer closes the others, and the record keeps who answered, when and which version.
- Upload or Shared elsewhere puts the action in Waiting for confirmation and the PM gets Confirm received in Needs your attention, with the link or files. Confirming completes the action and resolves the blocker it was holding up. Uploaded files become project documents From client.
- Create client action on a blocker waiting on the client makes the blocker client visible. Requirement gap questions can be sent to a client user as one Answer questions action; the gaps are marked Asked.
- The client's answer to a change request now comes from the portal (respond_change_request was replaced by portal_respond). Apply now stays for agreements reached outside Hourswise.
- An overdue client action past the workspace escalation threshold makes health At risk (M05.05). The PM's Home shows client actions to confirm, overdue client actions and rejected requests; My work shows Requests I'm chasing; the Clients list counts pending client actions.
- Preview as client opens the portal as a chosen client user of the project, read only, with a banner. The PM can hide the status per project in Project settings, Client portal.
- On a phone the timeline is a list; the Gantt shows a moved milestone's first agreed date faintly.
- Reports and demos show an empty state until M15 and M16. Reminders and escalation of client actions arrive with M13 governance.

## M15 Reporting and Intelligence

Reports are structured summaries the PM checks and shares. Intelligence is patterns found in the project's history. They stay separate: an insight enters a report only when the PM adds it (Product Definition, section 1).

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Reports (project section) | Reports for this project, drafts and shared | M15.01 to M15.04 |
| Report editor | Sections, data, narrative, verify, share | M15.01 to M15.04 |
| Reports (workspace sidebar) | Reports across projects; templates (Admins) | M15.02.S1 |
| Insights tab | Patterns from history | M15.05.S1 |

### M15.01 Generate a report

**M15.01.S1 Produce this week's report in minutes**

**Story.** As a PM, I want a report built from live project data in the right format for its audience, so that weekly reporting takes minutes, not an afternoon.

**How it works**

1. New report: choose a template and the period (default: since the last report of that template).
2. Templates in the MVP: Weekly client status, Weekly internal status, Monthly steering, Milestone report.
3. Hourswise fills each section from data: status and reasons, progress against plan (chart), milestones done and coming, work completed and planned, risks and blockers, changes, client actions pending, decisions.
4. **Draft narrative** (AI, optional): a short paragraph at the top and per section, written from that section's data only.

**AI**

| Item | Rule |
| --- | --- |
| Input | The report's sections' data (filtered for the audience) |
| Output | Short paragraphs, each marked AI drafted until the PM edits or keeps it |
| Fallback | Sections without narrative; the PM writes their own |

**Rules**

- The audience decides the data: a client audience uses only client visible data; internal audiences use everything the PM can see.
- Every number shows its as of time.

**Acceptance criteria**

- Given a Weekly client status report, when generated, then internal risks, budget and task level detail are absent.

### M15.02 Templates

**M15.02.S1 Shape reports to how we work**

**Story.** As an Admin, I want to adjust report templates for our company, so that every PM's reports look and read the same.

**Rules**

- Admins edit workspace templates: sections on or off, order, intro text, logo, audience. PMs can save a copy of a template for their project.
- A template's audience (client or internal) can't be changed after reports exist from it; copy it instead.

### M15.03 Review and verify

**M15.03.S1 Check the report before anyone sees it**

**Story.** As a PM, I want Hourswise to point out anything stale, missing or unchecked before I share, so that I never send a client wrong information.

**How it works**

1. Every section is editable rich text.
2. Verify lists problems: stale data (Product Definition, 8.7), missed check-ins in the period, AI drafted text not yet reviewed, items changed since the report was generated (Refresh offered).
3. The PM fixes or accepts each, then Mark verified.

**Rules**

- Reports for a client audience must be verified before sharing. Internal reports can be shared unverified, labelled as such.

**Acceptance criteria**

- Given an unreviewed AI paragraph in a client report, when Share is pressed, then sharing is blocked until it is reviewed.

### M15.04 Share

**M15.04.S1 Send the report to the right people**

**Story.** As a PM, I want to share a report with named people in one step, so that it lands in their inbox and portal.

**How it works**

1. Share: choose project members, client users and external contacts (M13.04).
2. Client users and members see it in Hourswise (portal Reports for clients) and get an email; external contacts get it by email as a PDF.
3. The shared report is frozen. Later edits create a new version, shared again if wanted.

**Acceptance criteria**

- Given a report shared with Paul and an external contact, when sent, then Paul sees it in the portal and by email, and the external contact receives a PDF.

### M15.05 Insights

**M15.05.S1 Learn from the project's history**

**Story.** As a PM or leader, I want patterns pointed out (recurring delays, estimates running over, growing scope, slow client responses), so that I fix causes, not just symptoms.

**Insights in the MVP** (calculated, with AI used only to word them)

| Insight | Based on |
| --- | --- |
| Recurring delays | The same phase or type of task slipping across milestones |
| Estimate accuracy | Actual against planned duration of completed tasks |
| Scope growth | Number and size of applied changes since baseline v1 |
| Client responsiveness | Average working days for the client to complete actions and approvals |
| Update health | Share of tasks stale and check-ins missed, at project level |

**Rules**

- Each insight shows the data behind it and links to it.
- **Not enough history:** insights need at least 4 weeks since baseline and 20 completed tasks; before that Hourswise says so.
- **No insights about individual people** in the MVP; patterns are at project or phase level. **Decision.**
- Add to report puts an insight into a chosen report; it is never added on its own.
- Leadership sees the same insights across all projects on the workspace Reports page.

**Acceptance criteria**

- Given a project 2 weeks after baseline, when Insights opens, then it shows the not enough history message.
- Given 60% of design tasks finishing late, when Insights opens, then Recurring delays names Design with the tasks behind it.

### M15 decisions needed

All confirmed by Ankit on 7 December 2026.

1. Four templates in the MVP; client reports must be verified before sharing.
2. Insights are calculated, worded by AI, and never about individual people.
3. Insights need 4 weeks and 20 completed tasks of history.
4. Template audiences (Ankit, 8 December 2026): Weekly client status and Milestone report are client reports; Weekly internal status and Monthly steering are internal.
5. PMs and Admins create and share reports (Ankit, 8 December 2026). Team Members and Leadership read shared reports; Leadership also sees insights across projects.

### M15 build notes, part 1: reports (8 December 2026)

How the build reads the spec where it was silent. Change any of these and the matching code changes too.

- **Where it lives.** A Reports section on every project (list, New report, the report page with Verify, Share, PDF and versions) and the workspace Reports page (reports across projects, and the Templates tab Admins edit). Clients read shared reports on the portal's Reports and demos tab.
- **Templates.** The four templates are written the first time anyone in a workspace opens reports. Admins change name, audience, intro text, logo on or off, and which sections show in what order. A PM saves a copy for one project from New report. Monthly steering starts without Work and Client actions; Milestone report starts without Progress, Risks and Decisions.
- **What a section holds.** Status and reasons; progress against plan with a planned against done chart; milestones done in the period and the next five; work completed in the period and planned for the next two weeks; risks and blockers; changes in the period; pending client actions; decisions in the period; testing per deliverable (M16). Client reports leave out tasks, internal risks (only client visible blockers), changes not shared with the client, internal decisions and anything about money.
- **Data is saved when generated.** What you checked is what is shared. Refresh rebuilds the data and keeps your paragraphs; it clears Mark verified.
- **Verify.** Lists stale items, missed check-ins in the period, AI text not reviewed and sections that changed since generated. Stale, missed and changed can be accepted as they are; AI text must be kept or edited. Any edit after Mark verified clears it.
- **Share.** Client reports need Mark verified and no unreviewed AI text. Internal reports go to project members only and can be shared unverified, labelled Not verified. External contacts come from Stakeholders and need an email; they get a PDF built in the app (a plain layout, standard fonts). Members and client users get the bell and an email.
- **Versions.** A shared report is frozen. Make a new version copies it as a draft (version 2, 3 and so on) to refresh, edit and share again.
- **AI.** Draft narrative writes the summary and one paragraph per section from that section's lines only (feature `report_narrative`). It never overwrites a paragraph the PM wrote.

### M15 build notes, part 2: insights (8 December 2026)

- **Where it lives.** An Insights tab on a project's Reports page (PMs, Admins and Leadership) and on the workspace Reports page (Admins and Leadership: every active project, the ones worth a look first).
- **Enough history.** An approved baseline at least 4 weeks old and 20 completed tasks. Before that the tab says what is missing.
- **How each is calculated.** Recurring delays: completed tasks and deliverables against their first baseline end, by phase; a phase shows when at least half of 3 or more items finished late. Estimate accuracy: working days from first In progress to Done against the working days planned in the first baseline. Scope growth: changes applied since the first baseline, items they added and how far they moved the end. Client responsiveness: working days from asking to done for completed client actions and approvals. Update health: share of tasks in progress with a stale flag, and check-ins missed on the project in the last 4 weeks. Each shows how it is calculated and the data behind it, linked.
- **AI wording.** AI rewords the headlines once per set of facts (feature `insight_wording`) and the wording is kept, so the same facts are never paid for twice. A wording that drops or changes any number is thrown away and the calculated wording shows. The calculated wording is always one click away. Leadership's view across projects uses the calculated wording, to stay quick and free.
- **Add to report.** The PM picks a draft report; the insight joins its Insights section (adding it again updates it; Refresh keeps it). A client report gets the headline only, never the task list behind it.

## M16 Quality and Testing

This module covers journey stage 09 (testing and final review), which had no task flow in the original SOW. It keeps defects, test plans, evidence of completion and the client's sign off in one place, so "done" means proven done.

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Quality (project section), Defects tab | All defects with severity and status | M16.01.S1 |
| Quality, Test plans tab | Test cases and runs per deliverable | M16.04.S1 |
| Quality, Demos tab | Demos shared with the client and their feedback | M16.03.S1 |
| Evidence panel (on a task or deliverable) | Proof of completion | M16.02.S1 |
| UAT sign off (dialog) | Send for client sign off | M16.05.S1 |

### M16.01 Defect Tracker

**M16.01.S1 Track every defect to closure**

**Story.** As a PM or Team Member, I want one list of defects with owner, severity and status, so that nothing found in testing is forgotten.

**How it works**

1. New defect: title, steps to reproduce, expected and actual result, severity (Critical, High, Medium, Low), linked deliverable, task or requirement, owner, attachments.
2. Statuses: Open → In progress → Fixed → Verified → Closed; or Won't fix (needs a reason).
3. The list shows counts by severity and status, and filters by deliverable, owner and severity.

**Rules**

- **Client users can report defects** from a demo or a UAT request in the portal. They arrive as "From client" with status New, for the PM to accept (Open) or decline with a reason. **Decision.**
- Critical and High open defects count toward deliverable readiness and closure (M17).
- Only the reporter or the PM can mark Verified.

**Acceptance criteria**

- Given a defect reported by Saurav during UAT, when submitted, then the PM sees it as New from client, and Saurav sees it as Received.

### M16.02 Completion evidence

**M16.02.S1 Prove work is done**

**Story.** As a PM, I want proof attached before work counts as done, so that "done" can be trusted and shown to the client.

**How it works**

1. Evidence on a task or deliverable: a file, a link, a test run (M16.04), or a demo (M16.03), with a note.
2. The PM marks evidence Verified, or Sends back with a comment.

**Rules**

- Project setting, evidence needed for Done: Off, Deliverables only (default), or All tasks. **Decision.**
- When evidence is needed, Done is blocked until evidence exists; the item shows Waiting for evidence.

**Acceptance criteria**

- Given Deliverables only, when a deliverable is set Done without evidence, then it asks for evidence first.

### M16.03 Demos

**M16.03.S1 Show work to the client and collect feedback**

**Story.** As a PM, I want to share a demo of a deliverable with the client and get their feedback in one place, so that review rounds don't scatter across email.

**How it works**

1. New demo: deliverable, title, a link or video upload, notes, client users to share with.
2. Client users watch it in the portal and leave feedback.
3. Each piece of feedback can become a defect, a change request, or be marked noted.

### M16.04 Test plans

**M16.04.S1 Plan and record testing**

**Story.** As a PM or tester, I want simple test cases per deliverable and a record of each run, so that I know what was tested and what failed.

**How it works**

1. Test plan per deliverable: test cases with title, steps and expected result.
2. **Draft test cases** (AI, optional) from the requirements linked to the deliverable. Any case, AI drafted or typed, can be edited (title, steps, expected result) or removed; editing keeps its requirement link (added 13 Dec 2026).
3. Run: each case marked Pass, Fail or Blocked, with tester and date. A Fail offers Create defect, prefilled.
4. The deliverable shows its latest run: "18 of 20 passed, 2 defects open".

**AI**

| Item | Rule |
| --- | --- |
| Input | The deliverable's linked requirements |
| Output | Test cases, each naming the requirement it checks |
| Fallback | Test cases written by hand |

### M16.05 UAT sign off

**M16.05.S1 Get the client's sign off on what was delivered**

**Story.** As a PM, I want the client to sign off a deliverable after testing, with the test summary in front of them, so that acceptance is formal and recorded.

**How it works**

1. Send for sign off: a deliverable (or several), with the latest test summary and open defects listed, to a client Approver.
2. The client approves, or rejects with reasons; rejections can be turned into defects.

**Rules**

- Open Critical defects show a warning before sending; the PM can still send.
- Sign offs feed closure (M17).

### M16 decisions needed

All confirmed by Ankit on 7 December 2026.

1. Client users can report defects from demos and UAT; the PM accepts or declines them.
2. Evidence for Done: project setting, default Deliverables only.
3. A client user sees the defects anyone at their client organisation reported, with status; the team's own defects stay hidden (Ankit, 8 December 2026).

### M16 build notes (8 December 2026)

How the build reads the spec where it was silent. Change any of these and the matching code changes too.

- **Where it lives.** A Quality section on every project with Defects, Test plans and Demos tabs. Evidence and UAT sign off sit on the Test plans tab (each deliverable has an Evidence button and a sign off status); the plan's item panel shows Waiting for evidence with a link.
- **Evidence counts once added.** Done is allowed as soon as evidence exists; the PM's Verify is a review, not a second gate. Evidence sent back no longer counts, so Done waits again. All tasks means tasks and deliverables; milestones and phases never need evidence.
- **Check-ins and evidence.** A check-in that marks an item Done while it waits for evidence leaves that item as it was; the person sees Waiting for evidence on the item.
- **Defect statuses.** Team members move Open, In progress and Fixed; the reporter or the PM marks Verified and Closed; Won't fix and Declined are the PM's, with a reason the client sees. A closed defect can be reopened by the PM.
- **Client defects.** Clients report from a demo shared with them or a sign off sent to them, without attachments in the MVP. They see Received, Being worked on, Fixed, Closed, Won't be fixed or Not taken forward.
- **Demos.** A link or an uploaded video (MP4, MOV or WebM, within the plan's file size). Longer videos go as a link. Feedback can become a defect, a change request (captured with the client as requester) or be marked noted. In the portal, demos and defects show on the Reports and demos tab.
- **Test plans.** A run records every case at once. AI drafts cases only from requirements linked to the deliverable; each case must name one of them or it is dropped; nothing is saved until the person keeps it (feature `test_cases`).
- **Sign off.** Sent as an approve request to client users with Approver (backups apply, the first answer closes the rest). The client sees the latest run and open defects per deliverable; open Critical defects show a warning and the PM can still send. A rejection can become a defect.

## M17 Closure and Handover

Closure proves everything promised was delivered or consciously accepted, records the client's acceptance, hands the work over and freezes the project's record.

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Closure (project section) | Checklist, exceptions, summary, acceptance, handover, close | M17.01 to M17.06 |
| Handover pack | What the receiving owner gets | M17.05.S1 |

### M17.01 Closure checklist

**M17.01.S1 See everything that must be true before closing**

**Story.** As a PM, I want a checklist built from the project itself, so that I close knowing nothing promised was missed.

**How it works**

1. Start closure builds the checklist from: requirements (verified?), deliverables (done, evidence, signed off?), milestones, open tasks, open defects, open risks and issues, pending client actions, open change requests, pending approvals.
2. Each item shows Complete, Incomplete or Unverified, with owner, deadline, source, and a link to fix it.
3. **Verify requirements** (AI, optional): compares each requirement with the delivered evidence and suggests Verified or Not shown, with the evidence it used. The PM confirms each.

**Acceptance criteria**

- Given 2 open High defects, when the checklist is built, then both appear as Incomplete with owners and a link to the defect.

### M17.02 Exceptions

**M17.02.S1 Accept what won't be finished, on the record**

**Story.** As a PM, I want to accept an open item as an exception with a reason and impact, so that the project can close honestly.

**Rules**

- An exception needs a reason and an impact statement.
- Exceptions marked client facing are listed in the client acceptance request.

### M17.03 Closure summary

**M17.03.S1 Write the project's closing record**

**Story.** As a PM, I want a closing summary drafted from the project's history, so that the record is complete without hours of writing.

**How it works**

- **Draft summary** (AI, optional) from scope, baseline v1 against final dates, changes, risks, defects, exceptions and final status.
- Two versions: internal, and client facing (client visible data only). The PM edits both.
- A Lessons learned section for the team, internal only.

### M17.04 Client acceptance

**M17.04.S1 Get the client's final acceptance**

**Story.** As a PM, I want the client to formally accept the project, so that completion is agreed and recorded.

**Rules**

- Sent as an Approve request with the client facing summary and exceptions (Spec A, M03.05). Status: Pending, Accepted, Rejected (with reasons).
- Internal projects use an internal stakeholder with the Approver permission.

### M17.05 Handover pack

**M17.05.S1 Hand the work over cleanly**

**Story.** As a PM, I want a handover pack assembled and sent to whoever takes over, so that support or the client's team can carry on without chasing me.

**How it works**

1. The pack is assembled: final documents, decisions log, change log, accepted exceptions, open defects (if any), key contacts, and a notes section (AI can draft the notes, optional).
2. A receiving owner is chosen (an internal member or a client user).
3. They Accept, or Ask for clarification (a question to the PM). The pack can be downloaded as a ZIP with a PDF index.

### M17.06 Close the project

**M17.06.S1 Close and keep the record**

**Story.** As a PM, I want to close the project once everything is settled, so that it is finished, read only and still findable.

**Rules**

- Close is available when every checklist item is Complete or an exception, and client acceptance is Accepted, or the PM records why it is closing without it (for example, the client stopped responding).
- On close: status Closed, read only for everyone, check-ins and digests stop, the client portal shows the project as Closed with its final record.
- **Closed projects do not count toward the active project limit**; archived ones do. This rewards closing properly. **Decision.**
- An Admin can reopen a closed project with a reason; reopening counts it again.

**Acceptance criteria**

- Given all items complete and acceptance recorded, when Close is confirmed, then the project is Closed, read only, and no longer counts toward the limit.

### M17 build notes (8 December 2026)

How the build reads the spec where it was silent. Change any of these and the matching code changes too.

- **Where it lives.** A Closure section on every project. Starting closure opens the checklist; nothing is stored about the checklist itself, it is worked out from the project on every view.
- **What counts as complete.** A requirement is Complete when Verified, Unverified when Delivered. A deliverable is Complete when Done, its evidence is verified (or not needed) and the client signed it off; internal projects need no sign off. Milestones must be reached. Every open task, open defect, open risk, issue or blocker, pending client action, open change request and pending approval or sign off is listed as Incomplete with its owner, deadline and a link.
- **Verify requirements.** AI compares open requirements with the evidence on their linked deliverables and only suggests; the PM marks each one verified (feature `closure_requirements`).
- **Exceptions.** Any Incomplete or Unverified item can be accepted as an exception with a reason and the impact; Client facing ones are listed in the acceptance request and in the portal. Exceptions can be removed while the project is open.
- **Summary.** Draft writes the internal summary, the client facing summary and lessons learned (feature `closure_summary`; without AI a plain draft from data). Drafts are marked for review and must be saved or kept before the acceptance request goes. The client facing text uses client visible facts only.
- **Acceptance.** Client projects send an approve request to client users with Approver (backups apply, the first answer closes the rest). Internal projects name someone on the project other than the PM, who accepts or rejects on the Closure page. A rejection needs a reason and the PM can send again.
- **Handover.** Notes are drafted the same way (feature `handover_notes`). The receiver is a project member or a client user; they accept or ask a question, and the PM is told. The pack downloads as a ZIP: a PDF index (notes, documents, decisions, changes, accepted exceptions, open defects, key contacts) and the latest version of each document. A client receiver's pack holds only what the portal shows them, without open defects.
- **Close.** Available when every item is Complete or an exception, and the client accepted or the PM records why they are closing without acceptance. The project becomes read only (the database refuses changes), check-ins and digests stop, open closure requests are cancelled, everyone on it is told, and it no longer counts toward active projects. An Admin can reopen with a reason if the plan has room.

### M17 decisions needed

All confirmed by Ankit on 7 December 2026.

1. Closing without client acceptance is allowed with a recorded reason.
2. Closed projects don't count toward the active project limit; archived projects still do.

## M19 Plans, Usage and Billing

This module enforces the free tier and measures usage, built so that numbers and plans change by configuration, never code (Product Definition, sections 8.9 and 11). Payments come later.

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Settings, Plan and usage (Admins) | Plan, limits, usage, history | M19.02.S1 |
| Limit messages (everywhere) | What the limit is and what to do | M19.03.S1 |
| Hourswise admin (internal, Hourswise team only) | Set a workspace's plan and overrides | M19.01.S2 |

### M19.01 Plan limits

**M19.01.S1 Enforce the plan's limits**

**Story.** As the Hourswise business, I want every workspace held to its plan's limits, so that the free tier gives real value and paid plans have a reason to exist.

**Limit keys in the MVP**

| Key | Free plan | Counts |
| --- | --- | --- |
| active\_projects | 2 | Active, On hold and Archived projects; not Drafts, Closed or Deleted |
| ai\_credits\_per\_month | 50 (set 11 Dec 2026 for testing, review at launch) | Credits used by AI runs this period; onboarding AI is free |
| internal\_members | Unlimited | Active internal members |
| client\_users | Unlimited | Active client users |
| storage\_gb | 1 (set 11 Dec 2026 for testing, review at launch) | All stored files |

**AI credits** (**Decision**, proposed weights; all are settings)

| AI step size | Examples | Credits |
| --- | --- | --- |
| Small | Start box answer, project summary, next steps, message draft | 1 |
| Medium | Gap questions, change impact, risk scan, report narrative, test cases | 2 |
| Large | Reading a document, drafting a plan, closure verification | 5 |

**Rules**

- Every limited action asks the limits service first; nothing else checks limits.
- The AI credit period starts on the day the workspace was created and resets monthly.
- A failed AI run costs nothing; a partial one costs the full amount.

**Acceptance criteria**

- Given 2 active projects on Free, when a third is attempted, then it is blocked before the form (Spec B, M05.01).
- Given a closed project, when counting active projects, then it is not counted.

**M19.01.S2 Change a workspace's plan (Hourswise team)**

**Story.** As the Hourswise team, we want to set a workspace's plan or give it extra limits, so that we can upgrade early customers and testers before payments exist.

**How it works**

- A small internal admin screen, visible only to Hourswise staff accounts: find a workspace, see its usage, change its plan, set overrides (for example 500 AI credits), with a reason. **Decision.**
- Every change is logged.

### M19.02 Usage view

**M19.02.S1 See how much we use**

**Story.** As an Admin, I want to see our plan, limits and usage, so that nothing surprises us.

**How it works**

- Plan name, each limit with used and remaining, and the next reset date.
- AI credits used this period by feature and by project, with the last 3 periods for comparison.

### M19.03 Limit reached and upgrade prompts

**M19.03.S1 Know before we hit a limit, and what to do**

**Story.** As an Admin or PM, I want warning before a limit and a clear path when I reach it, so that work is never lost or blocked by surprise.

**Rules**

- At 80% of a limit: the Admin sees a notice on Home and in Plan and usage.
- At 100%: only new usage of that limit is blocked, with a plain message: what the limit is, what is used, and the options.
- Options before payments exist: Request an upgrade, which sends the request to the Hourswise team with the workspace's usage, and confirms to the Admin that someone will be in touch. For projects, also archive or close a project.
- Nothing already created is ever locked, hidden or deleted because of a limit.

**Acceptance criteria**

- Given AI credits used up, when a PM drafts a plan, then the AI step shows the limit message and manual planning still works.

### M19.04 Payments (later)

Not in the MVP. When added, a payment only changes which plan a workspace points to; limits, usage and enforcement stay as above.

### M19 build notes (8 December 2026)

How the build reads the spec where it was silent. Change any of these and the matching code changes too.

- **Limit keys.** active_projects, ai_credits_per_month, internal_members, client_users, storage_gb, plus file_size_mb (the largest single file, from Spec B). The Free plan has 2 active projects, 50 MB per file, 50 AI credits per month and 1 GB of storage (the last two set 11 Dec 2026 for testing, reviewed at launch); members and client users are unlimited. Plans and overrides are data; no limit number is in the code.
- **What counts.** Active projects are every project that isn't closed or deleted (archived and on hold count; drafts live elsewhere). Team members are active workspace members; client users are active client users across the workspace's clients; storage is every stored file in the workspace.
- **AI credits.** Each AI feature has a size (small 1, medium 2, large 5) in a setting the Hourswise team owns; a feature without a size uses medium. The database prices every run from that setting: success and partial runs cost the full amount, failed and complimentary (onboarding) runs nothing. The period runs monthly from the day the workspace was created.
- **Where limits are checked.** Projects before the form and in the database; people and client users on every invite; storage on every team upload (documents, quality, changes and setup; client uploads in the portal are not blocked); file size on documents; AI credits on every AI step. At 100% only new use is blocked; nothing already created is locked.
- **Messages.** Every limit message says what the limit is, what is used, and the options: Request an upgrade, and for projects archive or close one. AI steps keep their manual route.
- **Request an upgrade.** Admins and PMs, from Plan and usage, the limit screens and the Help menu. It saves the request with the workspace's usage, emails it to support@hourswise.com with the requester as reply to, and tells them someone will be in touch. Once a day per workspace and limit.
- **Hourswise admin.** /hourswise-admin, for Hourswise staff accounts only (a list kept in the database; Ankit's account is the first). Staff find a workspace by name or a member's email, see its usage, change its plan and set overrides (a number, or no limit), with a reason. Every change is logged and shown to the workspace's Admins in Plan history.
- **Plan and usage.** Admins see each limit with used and remaining, warnings at 80% and 100%, the next reset date, this period's AI credits by feature and by project, the last 3 periods, and plan history. Home shows the same warnings to Admins.

### M19 decisions needed

All confirmed by Ankit on 7 December 2026.

1. AI credit weights: small 1, medium 2, large 5, as settings.
2. An internal Hourswise admin screen to set plans and overrides before payments exist.
3. Request an upgrade sends the request to the Hourswise team (no self service payment in the MVP).
