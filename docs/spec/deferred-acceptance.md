# Deferred acceptance criteria

Spec A builds the frame for some features whose data only exists once a later module ships. Those acceptance criteria are listed here and are verified when that module ships, never by pulling the later module forward (decision of 7 December 2026).

How to use: when a module ships, run each criterion listed under it, tick it, and add the date. A spec is only fully accepted when none of its items remain open here.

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
- [ ] M02.07.S2: the purge job runs every day in production and removes workspaces deleted more than 30 days ago, with their files (needs the service role key and a production schedule; tested today by a database check).

### Microsoft and Google app registrations

- [ ] M01.05.S1: a new Microsoft user finishes Microsoft sign in, a verified account exists and they reach Welcome.
- [ ] M01.05.S1: an existing email account entering with Microsoft gets the same account and data.
- [ ] M01.05: Google works the same way.
- [ ] M01.04: accounts created only with Microsoft get a reset email that says to use Continue with Microsoft.

### Terms and privacy pages

- [ ] M01.01.S1: the line under the Sign up button links the terms and the privacy policy (set NEXT_PUBLIC_TERMS_URL and NEXT_PUBLIC_PRIVACY_URL once the pages exist).

## Waiting on Spec A, M03 (same spec, later module)

- [ ] M01.09 test 2: request to join, approve as Admin: the requester enters as Team Member with the welcome card (approving is M03.02).
- [ ] M01.06: invite emails are sent from the invite screens (M03.01, M03.04); until then invites are created for testing only.
- [ ] M01.03.S3 and Product Definition 6: Team Members do not see Clients, People and Reports in the sidebar (project roles reach the sidebar in M02 and M03).
- [ ] M02.01.S1: Given a new logo, when saved, then the next invite email shows it (invite emails are built in M03; the sidebar, the invite page and the portal already show it).
- [ ] M02.06.S1: Given "Admins and chosen people only", when a Team Member who was not chosen signs in, then they see no New project button (tested in code and the database; a real second account comes with M03 invites).
- [ ] M02.07.S2: Given a deleted workspace, when a Team Member signs in, then they see "This workspace has been deleted" and still reach their other workspaces (tested in the database with one Admin; a real second account comes with M03).

## Waiting on Spec D

- [ ] M01.06.S2 and J3: an accepted client user lands on the portal home with their projects and pending actions (M14). Today they land on the portal welcome and then a holding page.

## Waiting on Spec B

### M05.05 Project overview and health

- [ ] M04.05.S1: Given one Off track and three On track projects, when leadership opens Home, then the Off track project is first.
- [ ] M04.05.S1: Given a project with no baseline, when shown, then its health is Not enough data. (The frame shows Not enough data for every project until M05.05 ships.)

### M05.07 Project assistant

- [ ] M04.01.S1: Given "what's blocked on Flick Connect", when submitted, then a short answer lists blockers with links, using only data the person can see. (Also needs M10.)
- [ ] M04.01.S1 test 2: a question about a project you are not on answers "I can't see a project called that." (The frame already refuses unknown projects for actions.)

### M06.01 Upload documents

- [ ] M02.06.S1: default visibility for new documents and who can upload are applied when documents are uploaded.

### M07.06 Task owners

- [ ] M03.06.S1: Given a removed member with open tasks, when removal is confirmed with Leave unassigned, then those tasks show as Unassigned and appear in Needs your attention.
- [ ] M03.07.S1 test 1: remove a Team Member with open tasks, reassign to another member: tasks move, history shows the change.
- [ ] M04.03.S1: Unassigned tasks or actions appear as attention item type 7.
- [ ] M04.04.S1: My work lists tasks assigned to the person (owners are free text until M07.06).

## Waiting on Spec C

### M08 Progress and check-ins

- [ ] M02.03.S1: Given new check-in defaults, when a PM creates a project, then its check-ins start with those settings.
- [ ] M04.02.S1: checklist item "Turn on daily check-ins" ticks itself.
- [ ] M04.03.S1: check-ins missed today (type 5) and stale tasks (type 6) appear, ordered and grouped per project.
- [ ] M04.03.S1 Team Member version: check-in due today.
- [ ] M04.04.S1: Given a task set to Done inline, when saved, then the project's progress updates and the PM's feed shows it.
- [ ] M04.04.S1: Today's check-in opens in place.

### M10 Risks, issues and blockers

- [ ] M04.03.S1: red blocker on my project (type 2) appears; given a blocker resolved inside the project, when Home refreshes, then its item is gone.
- [ ] M04.04.S1: Given Blocked chosen, when a reason is entered, then a blocker exists on that task and the PM sees it in Needs your attention.
- [ ] M04.03.S1 Team Member version: blockers I raised that are still open.

## Waiting on Spec D

### M13 Governance and communication

- [ ] M02.04.S1: Given changed governance defaults, when a new project is created, then its governance rules match them; existing projects keep theirs.
- [ ] M04.03.S1: escalation prompt (type 1) is listed first; test 1 (overdue client action past threshold shows Escalate to the Client Executive) and test 2 (snooze until tomorrow, back the next day).
- [ ] M04.03.S1 Internal Leadership version: escalations sent to clients this week.

### M14 Client portal

- [ ] M01.06.S2 and M01.11.S1: the full portal home (status, pending actions). Spec A ships the portal welcome and a simple portal home listing the client's projects.
- [ ] M03.05.S1: Given a client user without Approver, when a PM sends an Approve request, then that person cannot be chosen; Acknowledge requests can still go to them.
- [ ] M04.03.S1: approval rejected or request expired (type 3) and client action overdue below threshold (type 4) appear.
- [ ] M04.04.S1: PM's "Requests I'm chasing" group lists client actions and approvals they sent.
