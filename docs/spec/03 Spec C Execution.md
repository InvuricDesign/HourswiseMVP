# Hourswise Functional Spec C: Execution

Dec 7, 2026 · @Ankit Dev Dumra

## About this spec

This spec defines how a project runs day to day after the plan is approved: modules M08 Progress and Check-ins, M09 Team Coordination, M10 Risks, Issues and Blockers, M11 Change Control and M12 Resources and Capacity. It uses the template and conventions of Spec A and builds on the Product Definition and Specs A and B (all signed off 7 December 2026).

**None of these modules is built yet.** Every story is new.

**Works with no integrations.** Integrations come last (Spec E). Until then, progress comes from three sources only: people updating their tasks, daily check-ins, and the PM. Every story here must be complete with those alone; integrations later add a fourth source, never a requirement.

**Decisions needed from Ankit** are marked **Decision** and listed at the end of each module.

**Status.** Signed off by Ankit on 7 December 2026.

## Journeys in this spec

**J8. A normal day**

1. At each person's check-in time, the team gets one check-in covering all their projects (M08.03).
2. Team Members answer in under 2 minutes: task statuses, what's next, anything blocking.
3. Progress, blockers and questions flow into each project; health recalculates (Spec B, M05.05).
4. Stale tasks and missed check-ins are flagged; the PM nudges in one click (M08.04, M08.06).
5. At the end of the PM's day, a short summary of what moved arrives (M08.05).

**J9. A blocker from check-in to resolution**

1. A Team Member says in the check-in that the client's brand assets haven't arrived (M08.03).
2. A blocker is created, linked to the task, waiting on the client (M10.01).
3. The PM turns it into a client action for Charito with a due date (Spec A and D).
4. It passes the escalation threshold; the PM escalates to Paul in one click (Spec D, M13).
5. Charito uploads; the PM confirms; the blocker resolves; health recovers.

**J10. A change from request to new baseline**

1. The client asks for an extra page; the PM captures a change request (M11.01).
2. Hourswise estimates the impact on scope, dates, cost and tasks (M11.02).
3. The PM sends it for client approval, or applies it at once because it was already agreed (M11.04, M11.05).
4. Baseline v2 is saved, affected people are told, the Change Log records it (M11.06, M11.07).

## M08 Progress and Check-ins

This module keeps an honest, current picture of progress without the PM chasing anyone. Team Members spend under 2 minutes a day on it; the PM sees what moved, what is stale and how far actual progress is from the baseline.

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Progress (project section), Feed tab | Everything that moved, newest first | M08.05.S1 |
| Progress, Check-ins tab | Today's responses: submitted, pending, missed | M08.04.S1 |
| Progress, Variance tab | Planned versus actual, slips against baseline | M08.07.S1 |
| Check-in settings (project) | Who, when, which questions | M08.02.S1 |
| Check-in page | Focused page for answering, in app or from email | M08.03.S1 |

### M08.01 Update task progress

**M08.01.S1 Record progress on my work**

**Story.** As a Team Member, I want to update my tasks in seconds from wherever I am, so that my PM knows where things stand without asking me.

**How it works**

1. Progress can be updated from My work (Spec A, M04.04), the plan, a task's panel, or the check-in.
2. Each update has a **status** (Not started, In progress, Done, Blocked, Cancelled) and, for tasks in progress, an optional **percent complete** in steps of 10.
3. Choosing Blocked asks for a reason and creates a blocker (M10.01).

**How progress adds up** (**Decision**)

- **Actual complete** for a phase or project = the share of work done, weighted by effort where set, otherwise by working days. A Done task counts 100%; an In progress task counts its percent (50% if none is given); others count 0%.
- **Planned complete** = the share of baseline work scheduled to be finished by today, from baseline dates.
- Health (Spec B, M05.05) compares the two.

**Rules**

- Every update records who, when and from where (task, My work, check-in, PM, later an integration).
- Only the task owner and the PM can change a task's status.
- If a newer update conflicts with an older one from another source (for example, the PM set In progress after the owner set Done), the newer one wins and both stay in history; the owner is notified.
- Completion evidence can be made mandatory for Done per project (M16, Spec D).

**Acceptance criteria**

- Given a project of two equal tasks, one Done and one In progress at 40%, when progress is calculated, then actual complete is 70%.
- Given a task set Done from My work, when the PM opens the feed, then the update shows with the person, time and source.

### M08.02 Check-in setup

**M08.02.S1 Set up daily check-ins for my project**

**Story.** As a PM, I want check-ins to run on their own every working day, so that I get updates without asking anyone.

**How it works**

1. Check-in settings start from the workspace defaults (Spec A, M02.03): on or off, send time, days, reminder delay, questions.
2. Who receives them: all Team Members on the project by default; the PM can exclude people.
3. Turn on. The first check-in goes out at the next send time.

**Rules**

- **One check-in per person per day, across all their projects.** A person on three projects answers once; each PM sees the part about their project. **Decision.**
- The send time is in each person's own time zone and working days.
- People on leave (M12.01) or on a holiday are skipped automatically.
- PMs don't receive check-ins for projects they manage unless they own tasks there.
- Channels: in app and email. Teams and Slack come with integrations.

**Acceptance criteria**

- Given a person on two projects with check-ins on, when their send time comes, then they get one check-in listing both projects' tasks.
- Given a person on leave today, when send time comes, then no check-in is sent and nothing is counted as missed.

### M08.03 Answer a check-in

**M08.03.S1 Tell my PM where I am in under 2 minutes**

**Story.** As a Team Member, I want a short check-in already filled with my tasks, so that I update everything in one go and get back to work.

**How it works**

1. The email and in app notification say "Your check-in for Monday" with one button.
2. The check-in page lists, by project, the person's tasks that are in progress, due within 3 working days, or overdue. Each has quick buttons for status and percent.
3. Then the questions (defaults: What did you finish? What's next? Is anything blocking you?).
4. Blocking: Yes opens a short form: which task, what is blocking, who or what it is waiting on (a teammate, the client, something else). Each becomes a blocker (M10.01).
5. Ask your PM (optional): a question that reaches the PM as an attention item.
6. Submit. A thank you with "See you tomorrow".

**Rules**

- **Answering from email does not require signing in.** The button opens a link that works only for that person's check-in, until the end of their next working day, and can do nothing else. **Decision.**
- Nothing to report is a valid answer: one click submits "No change today".
- A late answer is accepted until the next check-in is sent, and marked Late.
- Answers can be edited until the next check-in is sent.

**Edge cases**

| Case | What happens |
| --- | --- |
| Link opened after it expired | "This check-in has closed. Sign in to update your tasks." |
| Link forwarded to someone else | Still works only for the original person's check-in; the page names whose check-in it is. |
| Submission fails | "We couldn't send your check-in. Your answers are saved." Try again. |
| A task listed was reassigned since sending | Shown greyed with "Reassigned to Priya" |

**Acceptance criteria**

- Given a check-in with 4 tasks, when the person sets statuses and submits, then the tasks update, the PM sees the response, and it took no more than one screen.
- Given a blocker reported, when submitted, then a blocker exists on the named task with the reason and who it waits on.
- Given the email link, when opened on a phone without signing in, then the check-in can be completed.

**Tests**

1. Answer a check-in from email on a phone: completes without sign in.
2. Report a blocker waiting on the client: a blocker exists and appears in the PM's Needs your attention.
3. Submit "No change today": recorded as submitted.

### M08.04 Reminders and responses

**M08.04.S1 See who has answered and nudge the rest**

**Story.** As a PM, I want to see today's responses at a glance and remind people in one click, so that I never chase anyone by message.

**How it works**

1. Progress, Check-ins tab: Submitted, Pending and Missed for today, with each person's answers expandable.
2. A reminder goes automatically after the reminder delay (default 3 hours).
3. Remind all pending sends one more reminder now.
4. A check-in not answered by the end of the person's working day becomes Missed.

**Rules**

- At most 2 reminders per check-in, automatic and manual combined.
- Missed check-ins on two consecutive working days appear in the PM's Needs your attention.

**Acceptance criteria**

- Given 3 pending responses, when Remind all is pressed, then each gets one reminder and the button then shows when the last reminder was sent.

### M08.05 Daily Progress Feed and end of day summary

**M08.05.S1 See what moved today**

**Story.** As a PM, I want one feed of everything that moved, and a short written summary at the end of my day, so that I know the state of the project without reading every update.

**How it works**

1. Feed: status changes, check-in answers, blockers raised and resolved, documents added, client actions completed. Filters by person, type and date.
2. **End of day summary** (AI): at the end of the PM's working day, a 5 to 8 line summary per project: what was finished, what started, new blockers, what slipped, who didn't check in. It arrives in app and in the PM's daily digest.

**AI**

| Item | Rule |
| --- | --- |
| Input | The day's feed for the project (no documents) |
| Output | A short summary with links to the items it mentions |
| Frequency | Once per project per working day, only if something moved. **Decision** |
| Fallback | The digest lists the feed items without a summary |

**Acceptance criteria**

- Given a day with no updates, when the PM's day ends, then no summary is generated and no AI credit is used.

### M08.06 Stale-Task Flag

**M08.06.S1 Catch work that has gone quiet**

**Story.** As a PM, I want tasks that haven't been updated flagged automatically, so that problems surface before they become delays.

**Rules** (defaults from the Product Definition, section 8.7; editable per project)

- In progress with no update for 3 working days: Stale.
- Past its start date and still Not started after 1 working day: Not started.
- The flag shows on the task, in the owner's My work, and in the PM's Needs your attention (grouped per project).
- Actions: Nudge owner (a notification asking for an update), or Still on track (the PM resets the clock, with an optional note).

**Acceptance criteria**

- Given a task In progress last updated 3 working days ago, when the day starts, then it is flagged Stale and the owner sees it in My work.
- Given Still on track pressed, when 3 more working days pass with no update, then it is flagged again.

### M08.07 Variance against the baseline

**M08.07.S1 See how far we are from the plan**

**Story.** As a PM or leader, I want to see where actual progress differs from the baseline, so that I can explain slips and act early.

**How it works**

1. A line chart of planned complete and actual complete over time, from the baseline start to today.
2. A table of slips: milestones and deliverables whose current date is later than their baseline date, sorted by working days late, with owner.
3. Forecast end date: the current end date of the critical path, compared with the baseline end.

**Rules**

- Variance is always measured against the latest baseline; earlier versions can be chosen (Spec B, M07.08).

**Acceptance criteria**

- Given a milestone moved from 10 to 15 January without a new baseline, when Variance opens, then it shows 3 working days late (with the weekend skipped).

### Part 1 build notes (8 December 2026)

- Who changes a task's status and percent (Ankit, 8 Dec 2026): the task's owner, the project's PM and Admins. Team Members with "Can edit the plan" change dates and structure, not someone else's progress. The database enforces it; every change is logged with who, when and from where (task, My work, check-in, PM, plan).
- Progress weighting uses one rule for health and workload: a task's effort where set, otherwise 4 hours per working day (M12.02). A Blocked task keeps the percent it had reached.
- Blocked from a task or My work asks what is blocking it, who or what it waits on, and how serious it is, then raises a blocker linked to the task (origin "task"), tells the PM, and shows Create client action when it waits on the client (the action itself arrives with the client portal, Spec D M14).
- A blocker turns red after the number of working days set in Project settings, Health rules (default 2).
- Leave is managed on the Availability and leave page (account menu). Admins manage anyone's; PMs manage the people on projects they lead. When leave covers due work, each affected project's PMs get a notification and a Needs your attention item naming the tasks, with Reassign.

### Part 2 build notes (8 December 2026)

- Check-in timing is workspace wide (Ankit, 8 Dec 2026): send time, days and reminder delay come from Settings, Check-ins, in each person's own time zone. Per project the PM chooses on or off, who is left out, and the questions (each project section of the combined check-in shows that project's questions). This settles the clash between "one check-in per person per day" and "PMs can override every setting per project" (Spec A M02.03).
- Check-in settings live in Project settings (Daily check-ins); a project without its own settings follows the workspace default.
- The email link is derived from the check-in with a server secret and only its hash is stored, so a reminder carries the same link. It answers or edits only that check-in, until the next check-in is sent or the end of the person's next working day, whichever comes first.
- A blocker reported in a check-in names the task, what blocks it, who or what it waits on, and how serious it is (default Medium). It reaches the PM by notification and as a "New blocker" item in Needs your attention until it is 2 working days old (then the red blocker rule takes over).
- Ask your PM reaches the PM as a notification and a Needs your attention item.
- Only a progress change or Still on track restarts the stale clock. A check-in that leaves a task as it was does not, so work that sits still for days is still flagged. The stale and not started thresholds are Health rules in Project settings (defaults 3 and 1 working days).
- The end of day summary is written at the end of the workspace's working hours in the project's time zone, once per working day, only when something moved. It shows on the Progress feed and as a notification; the daily digest arrives with Spec D M13.02.
- Scheduled jobs (sending, reminders, Missed, summaries) need the service role key and run every 2 minutes with the app; a production timer is needed at deploy.

### Part 3 build notes (8 December 2026)

- Variance (M08.07) is the Progress section's Variance tab, for PMs, Admins and Internal Leadership. Planned and actual complete are weighted like health (effort, else 4 hours per working day). Actual on a past day is rebuilt from the progress log as it stood that day; work marked done before the log existed (before Part 1) counts from today. The forecast end is the current end of the critical path, never earlier than today while work is open.
- Workload (M12.03) is on each project's Team, Workload tab and on People, Workload. Admins and Internal Leadership see everyone; PMs see the people on projects they lead. A person's capacity is their hours per day (availability page; default 8, or the workspace's working hours if shorter) on their own working days, less holidays and leave (half days count half). Milestones carry no hours; deliverables and tasks do.
- Work on projects the viewer can't see comes from the database as hours only, without title, project or id.
- The capacity forecast (M12.04) is the 8 week view of the same grid, with hours by role title and the flags. Role titles are set on each person's availability page; people without one are grouped as "No role title" and never count as short. Flags also reach the PM's Needs your attention: a person on their projects over 100% in the next 4 weeks, and tasks starting in the next 4 weeks with no owner.
- Suggestions (M12.05) are on the project's Workload tab. Rules work out the candidate moves (same role title, the new owner stays at or under 100%, date shifts only for tasks off the critical path and within their slack, at most 5 working days); AI only picks up to 5 and explains them. Apply works the move out again on the server and runs it through the normal plan rules. Dismiss hides a suggestion for that view.
- Reassign (M09.03) is on a task's panel, on each task in a workload cell, and for several tasks selected in the plan's List view. Only plan editors reassign; the new owner must be on the project's team.

### Part 4 build notes (8 December 2026)

- The Decision and Meeting Log (M09.01) is the project's Communication section. Meetings and decisions sit on one timeline, newest first; decisions taken in a meeting sit under it. Search covers titles, notes, context and decided by; filters are type, person and date. Entries link to tasks, risks and documents; links to change requests arrive with M11. Only the author and the PM edit an entry, and only the PM makes one client visible (the database enforces both). Apply now logs a Decision automatically, naming what changed and the new baseline.
- Add meeting notes (M09.02) takes pasted text or a Word, PDF or text file. AI (feature `meeting_actions`) suggests actions and decisions; each must quote a line that is really in the notes, or it is dropped. Relative dates such as "by Friday" are worked out from today in the workspace time zone. Owners are matched to project members by name; a name that matches no one, or more than one person, stays as text to fix. Without AI the notes show beside the form and the PM adds items by hand. Nothing is saved until Save meeting; kept owners are notified.
- Action items are created by hand on the Actions tab, from a meeting, from a next step (Add as action item, M05.08) or from a check-in question. The owner and the PM change them; an owner who is not the PM or the creator changes the status only. Add to plan turns one into a task in the phase chosen and marks the action done with a link to the task. Overdue actions appear in the owner's My work and the PM's Needs your attention.
- An action owned by a client user is stored now and readable by that client user; it shows in the portal as a client action when Spec D M14 arrives.
- The Priority Board (M09.04) is the Team, Priorities tab. Placement rules: overdue, blocked with dependents and critical path work in Now; due within 5 working days in Next; the rest in Later. The PM drags cards, or uses the arrows and the column menu (keyboard and touch). A PM placed card stays where it was put; if it later becomes overdue it is marked Overdue, not moved.
- My work's Today order (Ankit, 8 Dec 2026): the PM's board order wins over "overdue first". My work groups are Today, Upcoming, Waiting on others and Later, and action items are marked done in place.
- Coordination gaps (M09.05) are the Team, Gaps tab, using the six rules as written. Each gap has one fix (Assign, Nudge, Reassign, Reply, Add action) and Dismiss; a dismissed gap stays hidden; the same rule firing for another item or owner shows as a new gap (an overloaded owner shows again the next day if still over 120%). Gaps also reach the PM's Needs your attention. A check-in question gets a PM reply from the Gaps tab or the Progress, Check-ins tab, and the person sees it on their next check-in.

### Part 5 build notes (8 December 2026)

- The Changes section holds the Change Log (M11.07): CR-01, CR-02 and so on, with status, how agreed, effect on the end date, cost change (budget holders only) and baseline; filters by status and type; export to CSV and a print page that saves as PDF.
- Ways in (M11.01): New change request; Raise a change request from the plan prompt (the edit becomes the request's plan changes, so a dragged milestone arrives with its new date, and nothing in the plan changes); from What changed between document versions; from a meeting or decision in the log. Requests from the client portal arrive with Spec D. Anyone working on the project captures a request; the author edits it while it is Captured or Assessed; only the PM or an Admin decides, sends and applies (the database enforces it).
- Impact (M11.02): scope note, plan changes (new items, moves, removals), effort, people affected, new requirements and the cost change. The preview on the Gantt draws new items dashed and moved items with where they were; dragging a bar there changes the request, never the live plan. Work that waits on a new or moved item is pushed later in the preview (as Shift dependents would), so the effect on milestones and the end date is the real one, worked out in code. Draft impact (AI, feature `change_impact`) suggests affected items and requirements, new tasks with effort, documents and tests; only real ids and codes are kept, and the PM adds what fits. A request touching the same work as an open one shows "This may duplicate CR-04".
- Decide (M11.03): Proceed, Reject (reason, the requester is told when they are on the project) or Defer (a date; it returns in Needs your attention that day).
- Client step (Ankit, 8 Dec 2026): "Always through a change request" makes the client's approval required, "PM decides" offers Approve or Acknowledge, "Inform only" sends Acknowledge only. Only client users with Approver can be asked to approve (Spec A M03.05). The client facing summary is drafted by rules (AI rewrite on request, feature `change_client_summary`); the cost shows only if the PM ticks it. Each send records the version; after a rejection, Revise makes version n+1.
- The client's own answer arrives with the portal (Ankit, 8 Dec 2026). Until then the client gets the summary by email and replies to the PM, who records the agreement with Apply now. The database function for the answer exists already: only a client user the request was sent to answers, and only the version they were sent.
- Apply (M11.05): after approval (or acknowledgement where approval isn't required), or Apply now on any open request that the client hasn't rejected (who agreed, how, when, optional attachment). The plan changes are made from the preview worked out again against the plan as it is now; baseline v(n+1) is saved linked to the request (earlier ones are kept); new requirements are added; a Decision entry is logged with how it was agreed. The request then shows how its new work is going ("1 of 2 done").
- Broadcast (M11.06): after applying, a drafted message (AI rewrite on request, feature `change_broadcast`) to the owners of affected work and the team, plus client users when client visible work or milestones moved. Each internal person's copy lists their own changed work with old and new dates.
- Cost change (Ankit, 8 Dec 2026): money, so it follows the budget rule: kept in its own table, read and written only by people who can see the project budget.
- Log entries now link to change requests (M09.01).
- AI risk scan (M10.05) is Scan for risks on the register, for the PM. Hourswise builds numbered facts from stored data (health and variance, per phase stale and overdue work, late critical path work, unowned work soon, the register, coordination gaps, change requests, client actions, assumptions, exclusions and open requirement gaps); AI (feature `risk_scan`) suggests at most 7 risks, each citing the facts it rests on, and suggestions citing nothing real are dropped. Keep adds it to the register as Open with the suggested likelihood and impact to confirm; Dismiss hides it while the facts behind it read the same. When nothing changed since the last scan, that scan is shown again without AI. Not enough history: no baseline, or fewer than 5 working days since the project started.

### M08 decisions needed

All confirmed by Ankit on 7 December 2026:

1. Progress is status plus optional percent, weighted by effort, otherwise by working days.
2. One combined check-in per person per day across all their projects.
3. Check-ins can be answered from email without signing in, through a short lived link. Clarified by Ankit on 8 Dec 2026: the link is reusable for that one check-in (so answers can be edited) until the end of the person's next working day, and can do nothing else.
4. AI end of day summary once per project per working day, only when something moved.

## M09 Team Coordination

This module makes sure every commitment has an owner and nothing falls between people: decisions and meetings are recorded, action items are tracked, priorities are clear, and handoffs that stall are caught.

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Team, Priorities tab | The project's open work in priority order | M09.04.S1 |
| Team, Actions tab | Action items with owner, due date, status | M09.02.S1 |
| Communication, Log tab | Decision and Meeting Log | M09.01.S1 |
| Add meeting notes (dialog) | Paste or upload notes; extract actions and decisions | M09.02.S1 |
| Team, Gaps tab | Coordination gaps to fix | M09.05.S1 |

### M09.01 Decision and Meeting Log

**M09.01.S1 Record meetings and decisions in one searchable place**

**Story.** As a PM, I want every meeting and decision recorded against the project, so that when someone asks "who agreed to that?" the answer takes seconds.

**How it works**

1. Add to log: **Meeting** (title, date, attendees from team and client users or typed names, notes, decisions, action items) or **Decision** (what was decided, who decided, date, context, link to a source such as a document or email).
2. The log is a timeline, newest first, with search and filters (type, person, date).
3. Each entry can link to tasks, risks, change requests and documents.

**Rules**

- Entries are internal only by default; the PM can make one client visible.
- Entries can be edited by their author and the PM; every edit is in change history.
- A change applied with Apply now (Spec B, M07.07.S2) also creates a Decision entry automatically.

**Acceptance criteria**

- Given a decision logged with a link to the SOW, when someone searches a word from it, then it is found and the link opens the SOW.

### M09.02 Action items

**M09.02.S1 Turn meeting notes into owned actions**

**Story.** As a PM coming out of a meeting, I want to paste my notes and get the actions and decisions pulled out for me to check, so that nothing agreed is lost.

**How it works**

1. Add meeting notes: paste text or upload a file (Word, PDF, text).
2. Extract actions (AI) lists suggested **action items** (what, suggested owner, due date if mentioned) and **decisions**.
3. The PM keeps, edits or removes each. Owners are matched to project members by name; unknown names stay as text to fix.
4. Kept items are saved with the meeting entry. Owners are notified.
5. Action items can also be created by hand anywhere (Actions tab, a task, a risk).

**AI**

| Item | Rule |
| --- | --- |
| Input | The pasted or uploaded notes, project member names |
| Output | Action items and decisions, each quoting the line it came from |
| Fallback | The PM adds action items by hand from the notes shown beside the form |

**Rules**

- An action item has: title, owner, due date, status (Open, Done, Cancelled), and its source.
- An action item owned by a **client user** becomes a client action in the portal, with due date, reminders and escalation (Product Definition, section 3).
- Action items are not on the Gantt. Add to plan turns one into a task.
- Overdue action items appear in the owner's My work and the PM's Needs your attention.

**Acceptance criteria**

- Given notes saying "Priya to send revised wireframes by Friday", when extracted, then an action for Priya due that Friday is suggested with that line quoted.
- Given an action owned by Charito (client), when kept, then it appears in her portal as a client action.

### M09.03 One-Click Reassignment

**M09.03.S1 Hand work to someone else in one click**

**Story.** As a PM, I want to move a task or action to another person quickly, seeing how busy they are, so that work keeps moving when someone is away or overloaded.

**How it works**

1. Reassign on any task or action opens a short list of project members, each with their load this week (from M12) and whether they're on leave.
2. Pick a person; optionally add a note. Done.

**Rules**

- Both the previous and the new owner are notified; the task's history keeps every owner.
- Select several tasks in the list view to reassign them together.

**Acceptance criteria**

- Given a task reassigned from Rohan to Priya, when saved, then it leaves Rohan's My work, appears in Priya's, and history shows both.

### M09.04 Priority Board

**M09.04.S1 Agree what matters most right now**

**Story.** As a PM, I want a simple ranked view of open work that I can reorder by dragging, so that the team works on the right things first.

**How it works**

1. Three columns: **Now**, **Next**, **Later**. Open tasks and action items are cards with owner and due date.
2. Hourswise places cards at first: overdue, blocked items with dependents, and critical path work in Now; due within 5 working days in Next; the rest in Later.
3. The PM drags cards between and within columns. A card the PM placed stays where they put it.
4. Team Members see their own items in My work in this order.

**Rules**

- Only the PM reorders. **Decision.**
- A card whose situation turns urgent (it becomes overdue) is marked, but not moved, if the PM placed it.

**Acceptance criteria**

- Given the PM drags a task to the top of Now, when Priya opens My work, then that task is first in her Today list.

### M09.05 Coordination gaps

**M09.05.S1 Catch commitments falling between people**

**Story.** As a PM, I want Hourswise to spot work without a clear owner or a stalled handoff, so that I fix it before it causes a delay.

**What counts as a coordination gap** (**Decision**; rule based in the MVP, no AI)

| Gap | Rule |
| --- | --- |
| No owner | A task, deliverable or action item in the next 10 working days has no owner |
| Owner gone | The owner was removed from the project or deactivated |
| Stalled handoff | A task is Done, and the task waiting on it hasn't started 2 working days later |
| Unanswered question | A question asked in a check-in has had no reply for 1 working day |
| Decision without action | A decision logged 3 working days ago has no linked action or task |
| Overloaded owner | The owner is above 120% of their capacity this week (M12) |

**How it works**

- Gaps appear on Team, Gaps tab and in Needs your attention, each with one fix action (Assign, Nudge, Reassign, Reply, Add action) and Dismiss.

**Acceptance criteria**

- Given a design task Done on Monday and the build task depending on it Not started on Wednesday, when checked, then a stalled handoff gap names both tasks and owners.

### M09 decisions needed

All confirmed by Ankit on 7 December 2026.

1. Action items owned by client users become client actions in the portal.
2. Priority Board with Now, Next, Later; only the PM reorders.
3. Coordination gaps are rule based in the MVP, using the six rules above; AI is used only to extract actions from meeting notes.

## M10 Risks, Issues and Blockers

One register holds everything that threatens delivery, so the PM sees it early, gives it an owner and closes it with a recorded outcome.

| Type | Meaning | Example |
| --- | --- | --- |
| Risk | Something that might happen and would hurt the project | "The payment gateway vendor may not finish their API in time" |
| Issue | Something that has happened and is hurting the project | "The staging server is down" |
| Blocker | Something stopping a specific task right now | "Waiting for brand assets from Flick" |

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Risks and issues (project section), Register | All items, filterable; risk grid view | M10.06.S1 |
| Item panel | All fields, history, linked items | M10.01 to M10.04 |
| Scan for risks (dialog) | AI suggestions to keep or dismiss | M10.05.S1 |

### M10.01 Log a risk, issue or blocker

**M10.01.S1 Raise something that threatens delivery**

**Story.** As a PM or Team Member, I want to raise a risk, issue or blocker in seconds from wherever I notice it, so that it is visible and owned.

**How it works**

1. Ways in: New item in the register; Blocked on a task (My work, plan, check-in); a check-in's blocking question; AI scan suggestions (M10.05); a meeting note.
2. Fields: type, title, description, linked tasks or milestones, waiting on (a teammate, the client, a third party, other), owner, severity or likelihood and impact (M10.02).
3. Save. The owner and the PM are notified.

**Rules**

- Team Members can raise items and own them; only the PM can accept, close or delete.
- Items are internal only by default. A blocker caused by a client action is client visible (Product Definition, section 3).
- **Waiting on the client:** the PM can turn the blocker into a client action in one click, choosing the client user and due date. The blocker then follows that client action's status, reminders and escalation.

**Acceptance criteria**

- Given a task marked Blocked with reason "waiting for Flick's brand assets" and waiting on the client, when saved, then a blocker exists linked to the task, and the PM sees Create client action on it.

### M10.02 Severity, likelihood and impact

**M10.02.S1 Rate how serious it is**

**Story.** As a PM, I want a simple, consistent way to rate items, so that the worst ones rise to the top.

**Rules** (**Decision**)

- **Risks:** likelihood (Low, Medium, High) and impact (Low, Medium, High). Their combination gives the rating shown on a 3 by 3 grid: High and High is Critical; any High with a Medium is High; and so on.
- **Issues and blockers:** severity Low, Medium, High or Critical.
- **A blocker turns red** when any of these is true: severity High or Critical; it blocks a task on the critical path; it has been open more than 2 working days (project setting).
- Red blockers appear first in Needs your attention and count toward health (Spec B, M05.05).

**Acceptance criteria**

- Given a Medium blocker on a critical path task, when saved, then it shows as red.

### M10.03 Owner, resolution and status

**M10.03.S1 Drive each item to an outcome**

**Story.** As a PM, I want every item owned and closed with a recorded outcome, so that nothing lingers and we can learn from what happened.

**Rules**

- Statuses: Suggested (from AI) → Open → Mitigating → Resolved, Accepted or Closed.
- Resolved and Accepted need a short outcome ("Vendor delivered on 12 Jan"; "Accepted: we launch without dark mode").
- A risk that happens can be turned into an issue in one click, keeping its history.
- Items can be reopened; their history shows every status change.
- Open items past their target date appear in the owner's My work and the PM's Needs your attention.

**Acceptance criteria**

- Given Resolve pressed without an outcome, when saving, then it asks for the outcome first.

### M10.04 Delay and affected work

**M10.04.S1 See what a blocker is holding up**

**Story.** As a PM, I want each blocker to show what it is holding up and how much delay it is causing, so that I know which to fight first.

**How it works**

- Affected work: the linked task plus every item that depends on it, directly or further down the chain, with their owners.
- Delay so far: working days blocked.
- Effect on the end date: if the blocked work is on the critical path, the forecast end moves by the delay so far; this is shown in working days.

**Rules**

- These figures are calculated, not AI estimates. **Change from the SOW's AI delay estimate:** a calculation is exact, free and explainable. **Decision.**

**Acceptance criteria**

- Given a critical path task blocked 3 working days, when its blocker is opened, then it shows 3 working days of delay, its dependents, and the end date moving 3 working days.

### M10.05 AI risk scan

**M10.05.S1 Ask Hourswise what could go wrong**

**Story.** As a PM, I want Hourswise to look across the project and suggest risks I may have missed, so that I see problems coming.

**How it works**

1. Scan for risks (on request) reviews the project's state and returns up to 7 suggested risks, each with a reason and the facts it rests on ("3 of the 5 design tasks are stale and Design ends in 4 working days").
2. Each suggestion: Keep (it enters the register as Open, with suggested likelihood and impact to confirm), or Dismiss (optional reason).

**AI**

| Item | Rule |
| --- | --- |
| Input | Plan and variance, stale items, open blockers, gaps, change log, client actions, the project summary (no raw documents) |
| Output | Suggested risks, each with reason, evidence links and suggested ratings |
| Frequency | On request only. **Decision** |
| Fallback | The register works fully by hand |

**Rules**

- Dismissed suggestions are not suggested again unless the facts behind them change.
- Too little data (no baseline yet, or a project only a few days old): "There isn't enough project history yet to scan for risks."

**Acceptance criteria**

- Given a dismissed suggestion, when the scan runs again with nothing changed, then it is not suggested again.

### M10.06 Register overview

**M10.06.S1 See every risk, issue and blocker in one place**

**Story.** As a PM or leader, I want the full register with filters and a risk grid, so that I can review it in a weekly meeting in minutes.

**How it works**

- List: type, title, rating, status, owner, waiting on, age, linked items. Filters for type, status, rating, owner. Sort by rating by default.
- Risk grid: the 3 by 3 likelihood and impact grid with each open risk placed on it; clicking a cell lists its risks.
- Export to CSV.

**Acceptance criteria**

- Given 12 open items, when filtered to red blockers, then only those show, oldest first.

### M10 decisions needed

All confirmed by Ankit on 7 December 2026.

1. Ratings: risks by likelihood and impact on a 3 by 3 grid; issues and blockers by severity; the three red blocker rules above.
2. Delay and affected work are calculated, not estimated by AI.
3. AI risk scan on request only.

## M11 Change Control

Change Control captures every change to the agreed scope or plan, shows its impact, gets the right level of agreement, applies it to a new baseline and tells the people affected. It never slows a project down: a change already agreed elsewhere is applied at once with a record (Apply now, Spec B M07.07.S2).

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Changes (project section), Change Log | Every change request with status and impact | M11.07.S1 |
| Change request page | Description, impact, decision, approval, apply | M11.01 to M11.05 |
| Impact preview | Proposed plan changes shown on the Gantt | M11.02.S1 |
| Broadcast (dialog) | Message to affected people | M11.06.S1 |

**Change request lifecycle**

Captured → Assessed → Decided (Proceed, Rejected or Deferred) → Sent for approval (optional) → Approved or Rejected → Applied. A change agreed outside Hourswise goes Captured → Applied with an Apply now record.

### M11.01 Capture a change request

**M11.01.S1 Record a requested change**

**Story.** As a PM, I want to capture a change the moment it comes up, from wherever it comes up, so that it is never handled in someone's inbox only.

**How it works**

1. Ways in: New change request; Raise a change request from a plan edit (Spec B, M07.07.S2); from What changed between document versions (Spec B, M06.02); from a meeting note or decision; from a client request in the portal (Spec D, M14).
2. Fields: title, description, requested by (client user, team member, or a typed name), date requested, reason, type (Scope, Schedule, Cost, People), affected requirements and plan items, attachments.
3. Save. It is Captured.

**Rules**

- Title, description and requested by are required before assessment.
- A request similar to an open one (same affected items) shows "This may duplicate CR-04".
- Change requests are internal only until sent to the client.

**Acceptance criteria**

- Given a milestone dragged after approval and Raise a change request chosen, when the form opens, then the milestone and its new date are already filled in.

### M11.02 Impact analysis

**M11.02.S1 Understand what the change does to the project**

**Story.** As a PM, I want the impact on scope, dates, cost, effort and tasks laid out, so that I decide and explain the change with facts.

**How it works**

1. The Impact section has: scope change (text), plan changes (items to add, remove or move, with dates), effort change (hours), cost change (amount, internal), people affected.
2. **Draft impact** (AI, optional) fills these from the description, the project summary and the plan: affected requirements, tasks to add or redo, documents to update, tests to repeat, and estimated effort.
3. Plan changes show as a preview on the Gantt: new items dashed, moved items with their old position faded. The PM adjusts the preview directly.
4. Hourswise calculates the effect on milestones and the end date from the preview (not AI).

**AI**

| Item | Rule |
| --- | --- |
| Input | The request, the project summary, the plan, the requirements list |
| Output | Affected items and requirements, suggested new tasks with effort, documents and tests to update, each with its reason |
| Fallback | The PM fills the impact by hand |

**Rules**

- Cost change is typed by the PM; Hourswise has no rate cards in the MVP. **Decision.**
- The preview never touches the live plan until the change is applied.

**Acceptance criteria**

- Given a preview adding 5 working days of tasks on the critical path, when shown, then the end date effect reads +5 working days.

### M11.03 Decide

**M11.03.S1 Decide whether to go ahead**

**Story.** As a PM, I want to record my decision on each change, so that every request has a clear outcome.

**Rules**

- Proceed: moves on to approval (if wanted) or to Apply.
- Reject: needs a reason; the requester is told if they are a project member or client user.
- Defer: needs a date to revisit; it reappears in Needs your attention on that date.

### M11.04 Client acknowledgement or approval

**M11.04.S1 Get the client's agreement when it matters**

**Story.** As a PM, I want to send a change to the client for acknowledgement or approval in one step, so that agreement is recorded without an email thread.

**How it works**

1. Send to client: choose Acknowledge or Approve (Spec A, M03.05), recipients, due date, and whether to show the cost change.
2. A client facing summary is drafted (AI, optional): what changes, why, new dates, cost if shown. The PM edits it.
3. The client sees it in the portal and by email, and responds. Reminders and escalation follow the governance rules.
4. Rejected: the reason is shown; the PM can revise the change request (it becomes version 2) and send again.

**Rules**

- The setting "client approval for plan changes" (Spec B, M07.07.S2) decides whether this step is offered, required, or skipped.
- The client sees only the client facing summary, never the internal impact notes.

**Acceptance criteria**

- Given an Approve request, when Paul approves in the portal, then the change request shows "Approved by Paul" with the date and the exact version he saw.

### M11.05 Apply and rebaseline

**M11.05.S1 Apply the change to the plan**

**Story.** As a PM, I want an agreed change applied to the plan and baseline in one step, so that the plan, requirements and records stay in step.

**How it works**

1. Apply (available after approval, or when approval isn't needed): the previewed plan changes are made, baseline v(n+1) is saved and linked to the change request, the requirements list is updated, and a Decision entry is logged.
2. **Apply now** (already agreed elsewhere): available from the plan prompt and on any captured change request. It asks for who agreed, how, when, and an optional attachment, then applies as above.
3. After applying, the change request shows how its new or changed tasks are progressing ("3 of 5 done").

**Rules**

- A change rejected by the client can't be applied unless revised and agreed.
- Every applied change records how it was agreed: approved in Hourswise, acknowledged, or agreed outside (Apply now).

**Acceptance criteria**

- Given an approved change, when applied, then baseline v2 exists, linked to the change request, and v1 is kept.
- Given Apply now with a call on 8 December noted, when applied, then the Change Log shows "Agreed outside Hourswise: call, 8 Dec, with Paul".

### M11.06 Change Broadcast

**M11.06.S1 Tell everyone affected**

**Story.** As a PM, I want the people affected by a change told what changed and what it means for them, so that nobody works to an old plan.

**How it works**

1. After applying, Broadcast opens with a drafted message (AI, optional): what changed, why, the new key dates.
2. Recipients are preselected: owners of affected items, the project team, and client users if the change touches client visible items.
3. Each internal recipient's copy automatically lists their own affected tasks and new dates.
4. The PM edits and sends (in app and email), or skips.

**Acceptance criteria**

- Given a change moving two of Priya's tasks, when broadcast, then Priya's message lists those two tasks with old and new dates.

### M11.07 Change Log

**M11.07.S1 See the full history of changes**

**Story.** As a PM or leader, I want every change in one log, so that I can show the client exactly how and why scope and dates moved.

**How it works**

- Each row: ID (CR-01), title, requested by, date, status, how agreed, effect on end date, cost change (internal), baseline version.
- Filters by status and type; export to CSV and PDF.
- The client portal shows client visible changes that were sent, agreed or applied (Spec D).

**Acceptance criteria**

- Given three applied changes, when exported to PDF, then each shows how it was agreed and its effect on the end date.

### M11 decisions needed

All confirmed by Ankit on 7 December 2026.

1. No rate cards in the MVP: cost change is typed by the PM; AI suggests effort only.
2. Client users can request a change from the portal, which arrives as a captured change request for the PM.
3. The lifecycle and Apply now path as above.

## M12 Resources and Capacity

This module shows who is available, who is overloaded and what is coming, across all projects, so the PM moves work before it slips. It stays deliberately simple in the MVP: hours per week, leave, and a clear colour per person.

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Team (project section), Workload tab | Project members' load per week | M12.03.S1 |
| People (workspace), Workload view | Everyone's load across all projects | M12.03.S1 |
| My availability (profile) | Working hours and leave | M12.01.S1 |
| Capacity forecast | Next 8 weeks of load and gaps | M12.04.S1 |

### M12.01 Availability and leave

**M12.01.S1 Keep my availability current**

**Story.** As a Team Member, I want to enter my leave and working hours once, so that I'm not assigned work or check-ins when I'm away.

**How it works**

1. My availability: working days and hours (default from the workspace), time zone, role title (for example Designer), and leave entries.
2. A leave entry: from and to dates, full or half day, type (Leave, Training, Other), optional note.
3. PMs and Admins can add leave for others; the person is notified.

**Rules**

- Leave and holidays remove capacity, skip check-ins (M08.02) and show on the Gantt as a hatched band on the owner's items.
- Adding leave over days where the person owns due work flags those items to the PM: "Priya is on leave 12 to 14 Jan; 2 tasks are due then."

**Acceptance criteria**

- Given leave added for 3 days with 2 tasks due, when saved, then the PM gets an attention item naming both tasks with Reassign.

### M12.02 Effort per task

**M12.02.S1 Say how much work a task is**

**Story.** As a PM, I want to give tasks an effort in hours, so that workload reflects real work, not just dates.

**Rules**

- Effort is optional, in hours, on tasks (Spec B, M07.01).
- Effort is spread evenly over the task's working days.
- **A task without effort counts as 4 hours per working day** and is marked Estimated in workload views. **Decision.**
- AI plan drafts and change impact suggest effort (Spec B, M07.05; M11.02).

**Acceptance criteria**

- Given a 2 working day task with 6 hours effort, when workload is calculated, then it adds 3 hours to each of those days.

### M12.03 Workload view

**M12.03.S1 See who is free and who is overloaded**

**Story.** As a PM, I want each person's load per week across all their projects, so that I assign work to people who actually have room.

**How it works**

1. Rows are people; columns are weeks; each cell shows booked hours against capacity and a colour:

| Colour | Load |
| --- | --- |
| Available | Under 70% |
| Partly busy | 70% to 100% |
| Busy | Over 100% |
| On leave | More than half the week on leave |

2. Clicking a cell lists the tasks behind it, grouped by project.
3. From a task in that list: Reassign (M09.03) or open it to move dates.

**Rules**

- The load includes all of a person's projects, so the PM sees their real availability.
- A PM sees task details only for projects they can see; other projects' work shows as "8 hours on other projects". **Decision.**
- Internal Leadership and Admins see the workspace wide view.

**Acceptance criteria**

- Given Priya has 30 hours on project A and 15 on project B in a 40 hour week, when project A's PM views workload, then Priya shows Busy at 113%, with 15 hours on other projects and no detail of project B.

### M12.04 Capacity forecast

**M12.04.S1 See capacity problems coming**

**Story.** As a PM or leader, I want the next 8 weeks of load and gaps, so that I can hire, rebalance or move dates before a crunch.

**How it works**

- The workload grid looking 8 weeks ahead, plus a summary by role title: hours needed versus hours available per week.
- Flags: a person over 100% in any coming week; a role short of hours in any coming week; tasks in the next 4 weeks with no owner.
- Flags feed coordination gaps (M09.05) and Needs your attention.

**Rules**

- Calculated from plan dates, effort, availability and leave; no AI.

**Acceptance criteria**

- Given designers booked at 130% in week 3, when the forecast opens, then week 3 shows the Designer role short by the extra hours, with the people named.

### M12.05 AI resource recommendations

**M12.05.S1 Get suggestions to fix overloads**

**Story.** As a PM, I want suggestions for fixing overloads, so that I find a workable rebalance quickly.

**How it works**

1. Suggest fixes (on request) on the workload or forecast view.
2. Up to 5 suggestions, each concrete and explained: "Move 'Checkout page design' from Priya (130%) to Ananya (55%), both Designers." or "Shift 'QA round 2' 3 working days later; it is not on the critical path."
3. Each: Apply (runs the reassignment or date move, with the normal rules) or Dismiss.

**AI**

| Item | Rule |
| --- | --- |
| Input | Workload, role titles, plan with dependencies and critical path, leave |
| Output | Reassignments and date shifts, each with reason and effect on load |
| Fallback | The workload view and Reassign work by hand |

**Rules**

- Suggestions only move people within the same role title, and never move critical path dates without saying so.
- Moves that change a milestone or deliverable date follow the after approval rules (Spec B, M07.07.S2).

**Acceptance criteria**

- Given a suggestion applied, when saved, then the task's history shows the reassignment and both people are notified.

### M12 decisions needed

All confirmed by Ankit on 7 December 2026.

1. Tasks without effort count as 4 hours per working day, marked Estimated.
2. A PM sees a person's total load across projects, but other projects' details only if they can see those projects.
3. Workload colours at 70% and 100%.
