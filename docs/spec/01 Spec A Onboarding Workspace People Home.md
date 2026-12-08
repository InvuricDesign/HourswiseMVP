# Hourswise Functional Spec A: Onboarding, Workspace, People, Home

Dec 7, 2026 · @Ankit Dev Dumra

## About this spec

This spec defines how modules M01 Onboarding, M02 Workspace Administration, M03 People, Roles and Access and M04 Home work, story by story. It builds on the Hourswise Product Definition (signed off 7 December 2026); roles, data objects, the AI rulebook, notifications, stale rules and screen states come from there and are not repeated.

**Status.** Signed off by Ankit on 7 December 2026. Any later change is listed at the end of the Product Definition, section 13.

**Story IDs.** M01.03.S2 = module 1, feature 3, story 2. Feature IDs match section 5 of the Product Definition.

**Every story has:**

- **Story:** as a role, I want, so that.
- **How it works:** numbered steps, what the person does and what the system does.
- **Rules:** business rules and working principles.
- **AI** (only where there is an AI step): input, output, fallback.
- **Edge cases:** what can go wrong and what happens.
- **Acceptance criteria:** Given, when, then.
- **Tests:** steps a tester runs and the expected result.

**Built today vs this spec.** Parts of M01, M02 and M04 exist in the code. Where this spec differs from what is built, the story says **Change from build**. Everything else is new.

**Assumptions.** Where a rule is my proposal rather than a decision already made, it is marked **Proposed** for sign off.

## Journeys in this spec

Four journeys start in this spec. Each must work end to end before Spec A is accepted.

**J1. New company owner** (no invite)

1. Signs up with email and password, or Microsoft (M01.01, M01.05).
2. Verifies their email (M01.02).
3. Sees the welcome (M01.07).
4. Sets up the company workspace; becomes Workspace Admin (M01.08). If the company may already exist, is offered a join request instead (M01.09).
5. Lands on Home with the getting started checklist (M04.02).
6. Creates the first project through the guided path (M01.10, continues in Spec B).
7. Invites teammates and the first client (M03, from the checklist).

**J2. Invited teammate**

1. Receives an invite email from the Admin or a PM (M03.01).
2. Opens the link, creates an account or signs in (M01.06).
3. Sees a short welcome naming the workspace and their role (M01.07). Never sees company setup.
4. Lands on Home: their projects and My work (M04).

**J3. Invited client user**

1. Receives an invite email from a PM naming their organisation and project (M03.04).
2. Opens the link, creates an account or signs in (M01.06).
3. Sees the portal first visit (M01.11).
4. Lands on the portal home with their projects and pending actions (Spec D, M14).

**J4. Returning user**

1. Signs in (M01.03), or resets a forgotten password (M01.04).
2. Lands where they were going: the item from an email link, otherwise Home or the portal home.
3. If they belong to more than one workspace, lands in the last one used and can switch (M01.03.S3).

## M01 Onboarding

Onboarding gets a person from a link or the sign up page to the right place in under 3 minutes: an owner to a working company workspace, an invited person straight into their workspace or client portal.

### Screens

| Screen | Purpose | Stories |
| --- | --- | --- |
| Sign up | Create an account | M01.01.S1 |
| Check your email | Waiting for verification, resend, change email | M01.02.S1 |
| Sign in | Email and password, or Microsoft | M01.03.S1 |
| Forgot password, Reset password | Recover access | M01.04.S1 |
| Accept invitation | Join a workspace or client organisation | M01.06.S1, S2 |
| Welcome | First run for owners and invited people | M01.07.S1 |
| Company setup: Company details | Step 1 of 2 | M01.08.S1 |
| Company setup: How you work | Step 2 of 2 | M01.08.S1 |
| Possible duplicate | Offer to request to join | M01.09.S1 |
| Join request pending | Waiting for an Admin | M01.09.S2 |
| Portal welcome | Client user first visit | M01.11.S1 |
| Workspace switcher | Menu in the top bar | M01.03.S3 |

### M01.01 Sign up with email and password

**M01.01.S1 Create an account**

**Story.** As a person new to Hourswise, I want to create an account with my email, so that I can set up my company or join one.

**How it works**

1. The person opens Sign up. Fields: Full name, Work email, Password. Below: Continue with Microsoft, and a link to Sign in.
2. Each field validates when the person leaves it, and all fields validate on submit.
3. On submit, Hourswise creates the account as Unverified and sends a verification email.
4. The person sees Check your email (M01.02.S1).

**Rules**

- Password: at least 8 characters with at least one letter and one number. A strength hint shows while typing. **Proposed.**
- Email is trimmed and stored in lowercase.
- Personal email domains (Gmail, Outlook) are allowed; freelance PMs use them. **Proposed.**
- A line under the button links the terms and privacy policy; continuing means accepting them.
- Opened from an invite link, the email is filled in and locked (M01.06).
- Phone verification is not in the MVP; the account model must allow adding a verified phone later.

**Edge cases**

| Case | What happens |
| --- | --- |
| Email already has a verified account | The screen shows Check your email, exactly as for a new account, and no second account is created. The email itself says an account already exists, with Sign in and Reset password buttons. |
| Email has an unverified account | A new verification email is sent and Check your email is shown. |
| Network or server failure | Error message above the form; all fields kept; Try again. |
| More than 5 sign up attempts from one device in an hour | "Too many attempts. Try again in a few minutes." **Proposed.** |

**Acceptance criteria**

- Given a new email and valid details, when the person submits, then an Unverified account exists, a verification email is sent within 1 minute, and Check your email shows that address.
- Given an invalid email or a weak password, when the person leaves the field or submits, then a specific message shows under that field and nothing typed is lost.
- Given an email with a verified account, when the person submits, then the screen looks the same as for a new email, no second account is created, and the email received offers Sign in and Reset password.
- Given a server failure, when the person submits, then a clear error shows and Try again keeps every field.

**Tests**

1. Sign up with a new email: Check your email appears; the email arrives.
2. Enter "ankit@" and leave the field: "Enter a valid email address" shows.
3. Enter password "abcdefgh": "Add at least one number" shows.
4. Sign up with an existing verified email: Check your email shows; the email received offers Sign in and Reset password.
5. Turn off the network and submit: error shows; turn it on and Try again succeeds with the same details.

### M01.02 Email verification

**M01.02.S1 Verify my email**

**Story.** As a person who just signed up, I want to confirm my email in one click, so that my account is secure and I can continue.

**How it works**

1. Check your email shows the address, a Resend button, "Wrong email? Change it", and a tip to check spam.
2. The email has one button: Verify email.
3. Opening the link verifies the account and signs the person in, in the browser where it was opened.
4. Hourswise routes them: pending invite → Accept invitation; no workspace → Welcome; otherwise → Home.

**Rules**

- The link works once and for 24 hours.
- The link works in a different browser or device than the one used to sign up (built today).
- Resend has a 60 second cooldown with a visible countdown, and at most 5 sends per hour.
- Change it returns to Sign up with name and email filled in.
- An Unverified account cannot create or see any workspace data.
- Unverified accounts are removed after 7 days. **Proposed.**
- Emails are sent through a real email provider, not the default Supabase sender, before any tester uses the product.

**Edge cases**

| Case | What happens |
| --- | --- |
| Link expired or already used | "This link has expired or was already used." Buttons: Send a new link, and Sign in. One message for both, because the sign in system cannot tell them apart (decision of 8 December 2026). |
| Email never arrives | Resend; the tip names the sender address to search for. |
| Unverified person tries to sign in | They see Check your email with Resend, not an error. |

**Acceptance criteria**

- Given an unverified account, when the person opens a valid link, then the account is verified, they are signed in, and they are routed by the rule in step 4.
- Given an expired link, when opened, then a new link can be requested in one click.
- Given Resend was just used, when the person looks at the button, then it shows a countdown and cannot be clicked until it ends.

**Tests**

1. Sign up, open the link in the same browser: lands on Welcome.
2. Sign up on a laptop, open the link on a phone: account verified; signing in on the laptop works.
3. Change the system clock or wait past 24 hours, open the link: expired message with Send a new link.
4. Press Resend twice quickly: second press blocked with countdown.

### M01.03 Sign in, sessions and workspaces

**M01.03.S1 Sign in**

**Story.** As a returning user, I want to sign in quickly, so that I get straight back to my work.

**How it works**

1. Sign in has Email, Password, Forgot password, Continue with Microsoft, and a link to Sign up.
2. On success, Hourswise sends the person to the first that applies: the page from the link they followed; their last used workspace Home; the portal home if they are only a client user; Welcome if they have no workspace yet.

**Rules**

- Wrong password or unknown email: one message that names both possibilities: "We couldn't sign you in. Either the password is incorrect, or there's no Hourswise account for ankit@invuric.com yet." The message repeats the email exactly as typed, so a typo is easy to spot. Under it, a way forward for each: Reset password, Continue with Microsoft, and "New to Hourswise? Create an account", each carrying the typed email over.
- Hourswise never says on screen whether an email is registered. A person finds out safely through their inbox: Reset password and Create an account both send an email that says exactly what to do ("You already have an account, sign in here" or "Set a new password"). **Change from build:** today's single message stays, but the three ways forward are added, so nobody is left guessing.
- After 5 failed attempts on one account, sign in pauses for 15 minutes and says so. **Proposed.**

**Acceptance criteria**

- Given correct details, when the person signs in, then they land by the routing rule within 2 seconds.
- Given a wrong password or an unregistered email, when they submit, then the same message shows with Reset password and Create an account, and the email carries over to either.
- Given 5 wrong passwords, when they try a sixth time, then sign in is paused and the remaining time is shown.

**Tests**

1. Follow a task link from an email while signed out, sign in: the task opens.
2. Sign in with an unregistered email, then with a wrong password: both show the same message; Create an account opens with the email filled in.
3. Enter a wrong password 5 times: the pause message appears.

**M01.03.S2 Stay signed in and sign out**

**Story.** As a daily user, I want to stay signed in, so that I don't log in every morning, and I want to sign out when I need to.

**Rules**

- A session lasts until 14 days without activity.
- Sign out is in the profile menu and ends the session on that device.
- Resetting a password signs the person out everywhere else.

**Acceptance criteria**

- Given a user active within 14 days, when they open Hourswise, then they are signed in.
- Given a password reset, when another device opens Hourswise, then it asks to sign in.

**M01.03.S3 Switch workspace**

**Story.** As a person in more than one workspace or client organisation (for example a freelance PM, or a client user who also has their own workspace), I want to switch between them, so that one login covers all my work.

**How it works**

1. The profile menu lists every workspace and client portal the person belongs to, with the current one ticked.
2. Choosing one opens its Home or portal home. Hourswise remembers the choice for next sign in.

**Rules**

- One person, one login, many memberships. **Confirmed.**
- Data never mixes across workspaces: search, notifications and Home show only the current workspace, except the notification bell, which marks other workspaces with unread items.
- The switcher is hidden when a person has only one membership.

**Acceptance criteria**

- Given a user in two workspaces, when they switch, then everything on screen belongs to the chosen workspace only.

### M01.04 Forgot and reset password

**M01.04.S1 Reset my password**

**Story.** As a person who forgot their password, I want to set a new one from my email, so that I can get back in without help.

**How it works**

1. Forgot password asks for the email (filled in from Sign in if typed there).
2. Hourswise always says: "If there's an account for this email, we've sent a reset link."
3. The link opens Reset password: New password and Confirm password, with the same rules as sign up.
4. On save, the person is signed in, sent to Home, and signed out on other devices.

**Rules**

- The link works once and for 24 hours.
- For accounts created only with Microsoft, the reset email says to use Continue with Microsoft instead; the screen shows the same message as for anyone else.

**Edge cases**

| Case | What happens |
| --- | --- |
| Expired or used link | "This link has expired." Button: Send a new link. |
| Passwords don't match | Message under Confirm password; nothing cleared. |
| Unverified account resets password | Reset also verifies the email, since the link proves ownership. |

**Acceptance criteria**

- Given a registered email, when a reset is requested, then an email arrives within 1 minute and the new password works once saved.
- Given a saved reset, when another device uses the old session, then it is asked to sign in.

**Tests**

1. Request a reset, set a new password: signed in; old password fails.
2. Open the same link again: expired message.

## M02 Workspace Administration

Workspace Administration is where an Admin changes, later, everything onboarding set up, plus the workspace wide defaults every project starts from. Only Workspace Admins can open it.

### Screens

One Settings page with these tabs:

| Tab | Contents | Stories |
| --- | --- | --- |
| Company | Name, logo, website, country, industry, size | M02.01.S1 |
| Working time | Working days, hours, time zone, holidays | M02.02.S1 |
| Check-ins | Default check-in time, days, questions | M02.03.S1 |
| Governance | Default digests and escalation threshold | M02.04.S1 |
| AI | AI on or off, usage this month | M02.05.S1 |
| Projects | Who can create projects, default visibility | M02.06.S1 |
| Plan and usage | Plan, limits, usage. Read only until M19 (Spec D) adds upgrades | M19 |
| Danger zone | Export workspace, delete workspace | M02.07.S1, S2 |

**Rules for every tab**

- Each tab saves with its own Save button; leaving with unsaved changes warns first.
- A saved change applies to new projects and to existing projects that have not overridden that setting. Overridden project settings are untouched.
- Every change is written to change history (who, what, from, to, when).

### M02.01 Company profile

**M02.01.S1 Keep our company profile current**

**Story.** As an Admin, I want to edit our company details and logo, so that invites, emails and the client portal show the right brand.

**How it works**

1. The Company tab shows the fields from setup (M01.08.S1) plus Logo.
2. Logo: upload PNG, JPG or SVG up to 2 MB; shown as a square crop preview with Replace and Remove.
3. Save applies at once to the sidebar, emails and the client portal.

**Rules**

- Changing the name or website reruns no duplicate check.
- Without a logo, the first letters of the company name are shown.

**Acceptance criteria**

- Given a new logo, when saved, then the next invite email and the portal show it.

### M02.02 Working time

**M02.02.S1 Set working days, hours, time zone and holidays**

**Story.** As an Admin, I want to set when our company works, so that due dates, reminders, check-ins and stale flags only count real working time.

**How it works**

1. Working days (tick the days), working hours (start and end), company time zone.
2. Holidays: the company's own list of dated holidays with names. Upload a list (Excel or CSV with two columns, Date and Name; a template can be downloaded), or add and edit one at a time. Hourswise does not load public holidays automatically, because companies rarely follow the official list exactly.
3. Save.

**Rules**

- Each person can override working days, hours and time zone for themselves (M12, Spec C).
- Holidays are skipped by every working day calculation (Product Definition 8.8).
- Changing working days never moves existing plan dates; it changes durations and stale counts from now on, and the PM is told on affected projects. **Proposed.**

**Edge cases**

| Case | What happens |
| --- | --- |
| No working days ticked | "Pick at least one working day." |
| End time before start time | Message under the field. |
| Holiday upload with errors | Uploaded file has bad rows (missing date, unreadable date, duplicate): the good rows are imported, and the bad rows are listed with the reason so they can be fixed. |

**Acceptance criteria**

- Given a holiday on a Wednesday, when a task runs Tuesday to Thursday, then its duration counts 2 working days.
- Given changed working days, when saved, then no existing task dates move.

### M02.03 Check-in defaults

**M02.03.S1 Set how check-ins work by default**

**Story.** As an Admin, I want default check-in settings, so that every new project starts with sensible daily check-ins without each PM setting them up.

**How it works**

1. Fields: Check-ins on by default (yes or no), Send time (in each person's own time zone), Days (working days by default), Reminder after (hours, default 3), Questions.
2. Default questions, editable, at most 5:
   1. What did you finish since your last check-in?
   2. What are you working on next?
   3. Is anything blocking you?
3. Save.

**Rules**

- PMs can override every setting per project (M08, Spec C).
- The blocker question cannot be removed; blockers feed M10. **Proposed.**

**Acceptance criteria**

- Given new defaults, when a PM creates a project, then its check-ins start with those settings.

### M02.04 Governance defaults

**M02.04.S1 Set default governance rules**

**Story.** As an Admin, I want default rules for digests and escalation, so that every project keeps clients and leadership informed the same way unless a PM changes it.

**How it works**

1. Digests: for each audience (Team Members, Client Project Members, Internal Leadership, Client Executives), choose Off, Daily or Weekly, and the day for weekly.
2. Escalation threshold: working days a client action may be overdue before the PM is prompted (default 3).
3. Save.

**Defaults**

| Audience | Digest |
| --- | --- |
| Team Members | Daily |
| Client Project Members | Weekly |
| Internal Leadership | Weekly |
| Client Executives | Off (they hear only escalations) |

**Acceptance criteria**

- Given changed defaults, when a new project is created, then its governance rules match them; existing projects follow the change for every setting their PM has not overridden (Ankit, 8 Dec 2026, matching the M02 rule above; the earlier "existing projects keep theirs" contradicted it).

### M02.05 AI settings

**M02.05.S1 Turn AI on or off and see usage**

**Story.** As an Admin, I want to control whether AI is used and see how much we use, so that we manage cost and meet our clients' data rules.

**How it works**

1. A single switch: AI features on or off for the workspace.
2. Usage this month: AI credits used and remaining (or "no limit"), and the top 3 features by use.
3. Turning AI off asks for confirmation and explains that every feature keeps working manually.

**Rules**

- AI off: no AI calls are made anywhere in the workspace, including Fill from website and the start box AI actions. AI actions show as off, with "Ask your Admin" for non Admins.
- Existing AI suggestions that were already kept stay; unkept suggestions stay visible but can't be regenerated.
- A per project AI switch is not in the MVP. **Proposed.**

**Acceptance criteria**

- Given AI turned off, when any user opens an AI action, then no AI call is made and the manual path works.

### M02.06 Project creation and visibility defaults

**M02.06.S1 Decide who can create projects**

**Story.** As an Admin, I want to choose who can create projects, so that the workspace stays organised and within plan limits.

**How it works**

1. Choose: All internal members (default), or Admins and chosen people only (pick from a list).
2. Default visibility for new documents: Internal only (default) or Client visible. Who can upload documents: PMs and Team Members (default) or PMs only; a PM can override this per project.
3. Save.

**Rules**

- Internal Leadership can never create projects; their role is read only.
- The plan's active project limit still applies (M19).

**Acceptance criteria**

- Given Admins and chosen people only, when anyone else opens Projects, then Create project is not shown and a direct link explains who can create projects.

### M02.07 Export and delete the workspace

**M02.07.S1 Export our data**

**Story.** As an Admin, I want to export all our workspace data, so that we own it and can keep a copy.

**How it works**

1. Export workspace prepares a ZIP with every project's records as CSV and JSON and all uploaded files.
2. When ready (it can take minutes), the Admin gets an email with a download link valid for 24 hours. The same link also shows on screen as a Download button, in case the email is slow or missing (decided 8 Dec 2026).

**M02.07.S2 Delete our workspace**

**Story.** As an Admin, I want to delete our workspace, so that our data is removed when we stop using Hourswise.

**How it works**

1. Delete workspace explains what will happen and suggests exporting first.
2. The Admin types the workspace name to confirm.
3. The workspace is locked at once for everyone (members and client users see "This workspace has been deleted"), and all Admins are emailed.
4. For 30 days any Admin can restore it from that email, or with the Restore button on the "This workspace has been deleted" screen they see when signing in (decided 8 Dec 2026). After 30 days, everything is removed permanently.

**Rules**

- Only Admins can delete; if there are several Admins, all are notified.
- Deleting a workspace never deletes a user's login or their other memberships.

**Acceptance criteria**

- Given a deleted workspace, when a member signs in, then they cannot see its data, and they still reach their other workspaces.
- Given a restore within 30 days, when used, then everything returns as it was.

### M02 open questions

None. Holidays are uploaded or entered by the Admin; no automatic public holidays.

## M03 People, Roles and Access

This module decides who is in the workspace, who belongs to which client organisation, and who can see which project. Roles, permissions and visibility defaults are defined in the Product Definition, section 3; this module is how people are added, changed and removed.

### Screens

| Screen | Where | Stories |
| --- | --- | --- |
| People | Sidebar: internal people, invites, join requests | M03.01, M03.02, M03.07, M03.08 |
| Invite people (dialog) | People, project Team, getting started checklist | M03.01.S1 |
| Clients | Sidebar: list of client organisations | M03.03.S1 |
| Client organisation page | Its people, projects, details | M03.03.S1, M03.04.S1 |
| Invite client users (dialog) | Client organisation page, project Team | M03.04.S1 |
| Project Team | Inside a project | M03.06.S1 |

### M03.01 Invite internal people

**M03.01.S1 Invite my teammates**

**Story.** As an Admin, I want to invite colleagues with the right role and projects in one go, so that they can start working the moment they accept.

**How it works**

1. Invite people: Emails (several at once, separated by commas or new lines), Workspace role (Member by default, Admin, or Internal Leadership), Projects (optional) with a project role for each (PM or Team Member), Personal note (optional).
2. Send invites. Each person gets the invite email (M01.06.S1).
3. People shows each invite as Invited with Resend, Revoke and Copy invite link. Copy invite link makes a fresh 7 day link (the old one stops working) for the person to send themselves, for example on Slack or WhatsApp; it shows only to the person who sent the invite and to Admins (decided 8 Dec 2026, so the product can be tried with colleagues before email is set up).

**Rules**

- Admins can invite with any role.
- A PM can invite internal people only as Members, and only into projects they manage; Admins are notified. **Confirmed.**
- An email that is already a member is skipped with a note ("Priya is already in the workspace"); if they are not on the chosen project, they are added to it instead.
- Resend creates a fresh 7 day link and cancels the old one.
- Internal member seats are a plan setting, unlimited for now; the limits service is checked on every invite so a limit can be added later.

**Edge cases**

| Case | What happens |
| --- | --- |
| One of several emails is invalid | That email is marked; the valid ones can still be sent. |
| Email belongs to a client user of this workspace | "This person is a client user at Flick. Invite them as an internal member too?" Both memberships can exist. |
| Email bounces | The invite shows Bounced with the address, so the Admin can fix it. |

**Acceptance criteria**

- Given three valid emails, a role and a project, when sent, then three invites exist, each person gets an email within 1 minute, and accepting gives them that role and project.
- Given a PM inviting, when they open the role list, then only Member is available.

**Tests**

1. Invite two people to a project as Team Members: both appear as Invited; after accepting, both are on the project.
2. Revoke an invite and open its link: no longer valid.
3. Paste an invalid email among valid ones: only the invalid one is flagged.

### M03.02 Join requests

**M03.02.S1 Answer a request to join**

**Story.** As an Admin, I want to approve or decline people asking to join, so that only colleagues get in.

**How it works**

1. A new request notifies every Admin (in app and email) and appears at the top of People with the person's name, email and request date.
2. Approve asks for a workspace role (Member by default) and optional projects. Decline asks for an optional reason, which is sent to the person.

**Rules**

- The first Admin to answer decides; others see who answered.
- Requests expire after 7 days (M01.09.S2).

**Acceptance criteria**

- Given a pending request, when one Admin approves, then the person becomes a member and other Admins see it answered.

### M03.03 Client organisations

**M03.03.S1 Set up and manage a client organisation**

**Story.** As a PM or Admin, I want each client set up once with its people and projects, so that client access is clean and a client executive sees all their projects in one place.

**How it works**

1. Clients lists every client organisation with its number of projects, people and pending client actions.
2. Add client: Name (required), Website (optional), Logo (optional), Internal notes (never shown to the client), Holidays (optional: the client's own holiday list, uploaded or entered the same way as in M02.02.S1).
3. A client can also be created inline while creating a project (Spec B).
4. The client page shows Details, People (client users and their roles), and Projects.
5. Archive client: allowed only when it has no active projects; archived clients' users lose portal access.

**Rules**

- Client names are unique within a workspace; a near match asks "Did you mean Flick?"
- Internal notes are internal only, always.
- A client's holidays are skipped when counting due dates and overdue days for client actions and approvals, and are shown on the project timeline. Internal task dates use the workspace's holidays.

**Acceptance criteria**

- Given a new client created during project creation, when the PM opens Clients, then it is listed with that project.
- Given a client with an active project, when archive is attempted, then it is blocked and the active projects are listed.

### M03.04 Invite client users

**M03.04.S1 Give a client person access**

**Story.** As a PM, I want to invite people from my client with the right access, so that each sees exactly their projects and nothing internal.

**How it works**

1. Invite client users: Name, Email, Client role (Client Project Member by default, or Client Executive), Projects (required for Client Project Members), Approver (on or off), Personal note.
2. Before sending, a summary in plain words: "Charito will see Flick Connect: status, timeline, her actions, shared documents and reports."
3. Send. The person gets the client invite (M01.06.S2).

**Rules**

- A Client Executive automatically sees every current and future project of their organisation.
- A Client Project Member sees only the projects chosen, and any added later by a PM.
- A PM can invite client users only to projects they manage; Admins to any.
- If the email's domain differs from the client's website domain, a warning shows ("This email isn't from flick.io. Continue?"); it never blocks.
- Client users don't count as seats. **Proposed**, in line with keeping client access generous.

**Acceptance criteria**

- Given a Client Project Member invited to Flick Connect, when they accept, then the portal shows Flick Connect only.
- Given a Client Executive, when a new Flick project is created, then it appears in their portal with no extra step.

**Tests**

1. Invite Paul as Client Executive and Charito to one project: Paul sees all Flick projects, Charito sees one.
2. Invite with a Gmail address: domain warning shows; sending still works.

### M03.05 Approver permission

**M03.05.S1 Choose who can approve**

**Story.** As a PM, I want to mark which client people can approve, so that approval requests only go to people with authority.

**How it works**

1. Approver is a switch on each client user (client page or project Team).
2. When a PM sends an Approve request, only Approvers on that project are offered as recipients.
3. If a project has no Approver, the PM is prompted: "No one at Flick can approve yet. Make someone an Approver?"

**Rules**

- Approver works the same on internal projects, for internal stakeholders.
- Removing Approver from someone with pending approval requests asks the PM to reassign those requests.

**Acceptance criteria**

- Given a client user without Approver, when a PM sends an Approve request, then that person cannot be chosen; Acknowledge requests can still go to them.

### M03.06 Project membership

**M03.06.S1 Manage who is on a project**

**Story.** As a PM, I want to add and remove people on my project with their project role, so that the right people see it, own tasks and get check-ins.

**How it works**

1. Project Team lists internal members (with project role PM or Team Member) and client users (with client role and Approver).
2. Add people: search workspace members and the project's client users, or invite new people (M03.01, M03.04).
3. Change a project role, or remove someone from the project.

**Rules**

- A project always has at least one PM.
- Admins and Internal Leadership see every project without being members; they appear on the Team list only if added.
- Only project members can own tasks, receive check-ins and be assigned actions.
- Removing someone who owns open tasks or actions asks the PM to reassign them or leave them unassigned; unassigned items are flagged.

**Acceptance criteria**

- Given a project with one PM, when the PM tries to remove themselves, then it is blocked until another PM is added.
- Given a removed member with open tasks, when removal is confirmed with Leave unassigned, then those tasks show as Unassigned and appear in Needs your attention.

### M03.07 Change roles and remove people

**M03.07.S1 Change someone's role, deactivate or remove them**

**Story.** As an Admin, I want to change roles and remove people who leave, so that access always matches reality.

**How it works**

1. On People, each person has: Change role, Deactivate, Remove.
2. Deactivate: the person can no longer sign in to this workspace; their name stays on history, tasks and records.
3. Remove: like Deactivate, and the person leaves every project. Before confirming, the Admin sees what they own (for example "12 open tasks, 3 actions, PM of 1 project") and chooses a new owner for each group, or leaves them unassigned.
4. A person can also leave a workspace themselves from their profile.

**Rules**

- The last Admin cannot be demoted, deactivated or removed, and cannot leave.
- A project whose only PM is removed must get a new PM in the same step.
- Removing a client user ends their portal access; their pending client actions and requests are flagged to the PM to reassign.
- Nothing a removed person did is deleted; history always keeps their name.

**Acceptance criteria**

- Given a person who is the only PM of a project, when they are removed, then the Admin must pick a new PM before confirming.
- Given a deactivated person, when they sign in, then they cannot reach this workspace but can reach their others.

**Tests**

1. Remove a Team Member with open tasks, reassign to another member: tasks move, history shows the change.
2. Try to remove the last Admin: blocked with an explanation.

### M03.08 People directory

**M03.08.S1 See everyone in the workspace**

**Story.** As an Admin or leader, I want one list of everyone, so that I know who is here, their role and their projects.

**How it works**

- Columns: Name, Email, Workspace role, Projects (count, expandable), Status (Active, Invited, Deactivated, Bounced), Last active.
- Search by name or email; filter by role and status.
- Client users are listed under each client organisation, not here.

**Acceptance criteria**

- Given 50 people, when the Admin searches part of a name, then matches show as they type.

### M03 open questions

None. PMs can invite internal people as Members into their own projects.

## M04 Home

Home answers one question for each person within a minute: what needs me today? It is the first screen after sign in for every internal user. The client portal home is in Spec D (M14).

### Layout by role

Top to bottom. The visual direction is the calm canvas with the greeting and chat style start box from direction C.

| Order | PM | Team Member | Internal Leadership | Admin (new workspace) |
| --- | --- | --- | --- | --- |
| 1 | Greeting and start box | Greeting and start box | Greeting and start box | Greeting |
| 2 | Getting started (until done) | Today's check-in | Portfolio health | Getting started |
| 3 | Needs your attention | My work | Needs your attention (leadership) | Needs your attention |
| 4 | My projects (portfolio, own) | Needs your attention (mine) | Recent escalations | My projects |

### M04.01 Greeting and start box

**M04.01.S1 Start my day from one place**

**Story.** As a PM, I want a greeting that tells me how my day looks and one box to ask or start anything, so that I get going without hunting through menus.

**How it works**

1. Greeting: "Good morning, Ankit" with today's date and one line: "3 things need you today across 2 projects" (or "Nothing needs you right now").
2. Start box: a single input, "Ask about a project or start something", with suggestion chips under it based on the person's state: Create a project, Draft a plan for {project}, What's blocked on {project}?, Summarise {project}.
3. Typing and pressing Enter: Hourswise works out what the person wants and does one of three things:
   - **Start an action:** opens the right screen, already filled (for example, project creation with the typed name).
   - **Answer a question:** shows a short answer with its sources, from the Project Assistant (M05.07, Spec B), and a link to open the full assistant.
   - **Not sure:** offers 2 or 3 choices ("Do you mean Flick Connect or Flick Sales CRM?").

**AI**

| Item | Rule |
| --- | --- |
| Input | The typed text, the person's role, and names of projects they can see |
| Output | An intent (action, question, unclear) with the project and fields it found |
| Time limit | 5 seconds to show an action; answers follow the Project Assistant's limits |
| Fallback | The box works as search and the chips still open their screens |

**Rules**

- The start box is a shortcut into Hourswise's features, not a separate chat product (Product Definition, section 9).
- It never acts on its own: actions open a screen for the person to confirm.
- It only knows projects the person can see; asking about others gets "I can't see a project called that."
- Internal Leadership can ask questions but has no create actions.
- AI off or out of credits: the box becomes search plus chips, with a small note.
- Visual note for design: the start box must not look or feel like a chat window. It is an input with suggestion chips; answers appear as compact cards, not a conversation thread.

**Edge cases**

| Case | What happens |
| --- | --- |
| Empty workspace | Chips show only Create a project and Invite your team. |
| Request beyond Hourswise ("book me a flight") | "I can help with your projects in Hourswise. Try asking what's blocked or what's due this week." |
| Request names a project the person can't see | Treated as unknown; nothing about that project is revealed. |

**Acceptance criteria**

- Given "create a project for Flick website redesign", when submitted, then project creation opens with the name and client filled in, and nothing is created until the PM confirms.
- Given "what's blocked on Flick Connect", when submitted, then a short answer lists blockers with links, using only data the person can see.
- Given AI off, when the person types, then results are search matches and chips, with no AI call.

**Tests**

1. Type "new project for Moonglow catalogue": creation opens prefilled.
2. Type a question about a project you are not on: "I can't see a project called that."
3. Turn AI off as Admin, type a question: search results show instead.

### M04.02 Getting started checklist

**M04.02.S1 Know what to set up next**

**Story.** As a new Admin or PM, I want a short checklist of the first things to do, so that I reach real value fast and nothing important is missed.

**How it works**

1. A card with a progress bar and these items, in order:
   1. Create your first project
   2. Draft and approve the plan
   3. Invite your team
   4. Add your client and invite them to the portal
   5. Turn on daily check-ins
2. Each item has one button that opens the right screen. Items tick themselves when done, wherever the person did them.
3. When all are done, the card shows "You're all set" once and disappears. It can be dismissed at any time with "Hide checklist"; the Help menu (?) in the top bar can bring it back.

**Rules**

- Admins also see "Review workspace settings" as a sixth item.
- Team Members and Internal Leadership never see the checklist.
- Ticks are per person: a second PM gets their own checklist, with items already true for them ticked (for example, if their project already has a plan).

**Acceptance criteria**

- Given a new Admin, when they create a project from anywhere, then Create your first project is ticked on Home.
- Given all items done, when Home loads, then the completion message shows once and the card is gone afterwards.

### M04.03 Needs your attention

**M04.03.S1 See what needs me, most urgent first**

**Story.** As a PM, I want one prioritised list of what needs me across my projects, so that I act on what matters without checking every project.

**How it works**

Each item shows: what happened, the project, how long it has been waiting, and one main action. Items are ordered by type, then by how long they have waited:

| Order | Item type | Main action |
| --- | --- | --- |
| 1 | Escalation prompt: client action overdue past the threshold | Escalate to {Client Executive} |
| 2 | Red blocker on my project | Open blocker |
| 3 | Approval rejected, or request expired | Open request |
| 4 | Client action overdue (below threshold) | Send reminder |
| 5 | Check-ins missed today (grouped per project) | Remind all |
| 6 | Stale tasks (grouped per project) | Review |
| 7 | Unassigned tasks or actions | Assign |
| 8 | Outstanding setup items | Complete |
| 9 | Join requests (Admins only) | Review |
| 10 | Plan limit near or reached (Admins only) | View usage |

**Rules**

- At most 7 items show; "Show all 12" opens the full list.
- Snooze until tomorrow is available on every item; Dismiss only on types that are suggestions (escalation prompts, stale tasks). An item comes back if its situation gets worse (for example, a blocker turns red).
- Items disappear on their own when resolved anywhere in Hourswise.
- The list refreshes on open and every 5 minutes while Home is open.
- Empty state: "Nothing needs you right now. All projects are on track." Calm, no celebration.

**Team Member version:** check-in due today, actions or tasks assigned to me that are overdue, blockers I raised that are still open, items waiting on me ("Priya is waiting on your design review").

**Internal Leadership version:** projects that turned red or amber, escalations sent to clients this week, milestones missed.

**Acceptance criteria**

- Given an escalation prompt and a stale task, when Home loads, then the escalation is listed first.
- Given a blocker resolved inside the project, when Home refreshes, then its item is gone.
- Given a snoozed item, when the next day starts in the PM's time zone, then it returns if still unresolved.

**Tests**

1. Make a client action overdue past the threshold: an escalation prompt appears at the top with Escalate to the Client Executive.
2. Snooze it: gone today, back tomorrow.
3. Create 10 attention items: 7 show with Show all 10.

### M04.04 My work

**M04.04.S1 See and update my own work**

**Story.** As a Team Member, I want my tasks, check-in and actions in one list, so that I know what to do today and can update it in seconds.

**How it works**

1. Three groups: Today (check-in due, tasks due or in progress, overdue items first), Upcoming (next 7 working days), Waiting on others (things I'm blocked on).
2. Each task row shows project, task, due date and status. Status can be changed inline (Not started, In progress, Done, Blocked). Choosing Blocked asks for a short reason, which creates a blocker (M10, Spec C).
3. Today's check-in opens in place and takes under 2 minutes (M08, Spec C).

**Rules**

- Only items assigned to the person, on projects they belong to.
- PMs see My work too, with a fourth group: Requests I'm chasing (client actions and approvals they sent).

**Acceptance criteria**

- Given a task set to Done inline, when saved, then the project's progress updates and the PM's feed shows it.
- Given Blocked chosen, when a reason is entered, then a blocker exists on that task and the PM sees it in Needs your attention.

### M04.05 Portfolio health

**M04.05.S1 See all my projects' health at a glance**

**Story.** As Internal Leadership, I want every project's health on one screen, worst first, so that I step in where it matters.

**How it works**

1. One card per project: health (On track, At risk, Off track, or Not enough data), progress against baseline, next milestone and its date, PM, client, number of red items, last updated.
2. Sorted worst first; filters for client, PM and health.
3. Clicking a card opens the project overview.

**Rules**

- How health is worked out is defined in Spec B (M05.05). Home only displays it.
- A project without an approved baseline shows Not enough data, never On track.
- PMs see their own projects by default, with a switch to all projects they can see. Leadership and Admins see all.

**Acceptance criteria**

- Given one Off track and three On track projects, when leadership opens Home, then the Off track project is first.
- Given a project with no baseline, when shown, then its health is Not enough data.

### M04 open questions

- None beyond the health definition, which is settled in Spec B.
- **Answered 8 Dec 2026 (Ankit):** the start box understands requests with rules first, instantly and at no cost; AI is added on top only for sentences the rules can't place, to make things faster. AI gets only the names of projects and clients the person can see, answers within 5 seconds, can never reveal or invent a project, and never creates anything: actions open the screen filled in for the person to confirm. AI answers carry the AI badge. AI off or slow: the rules' answer and search.

### M01.05 Microsoft and Google sign in

**M01.05.S1 Continue with Microsoft**

**Story.** As a person whose company uses Microsoft 365, I want to sign up and sign in with my Microsoft account, so that I don't manage another password.

**How it works**

1. Continue with Microsoft on Sign up or Sign in opens Microsoft's sign in.
2. On return, if no account has that email, Hourswise creates a verified account with the name and email from Microsoft and routes as in M01.02.S1 step 4.
3. If an account with that email exists, the person is signed into it.

**Rules**

- Microsoft confirms the email, so no verification email is sent.
- One email, one account, however the person signs in. **Proposed.**
- Google sign in works exactly the same way. Both are in scope; Microsoft is built in the first MVP build, Google right after. Each needs an app registration (Microsoft, Google) before testers use it. **Change from build:** the button exists but is switched off.

**Edge cases**

| Case | What happens |
| --- | --- |
| Person cancels at Microsoft | Back on the same Hourswise page with "Microsoft sign in was cancelled." |
| Microsoft returns an error or the company blocks third party apps | "We couldn't sign you in with Microsoft. Use your email instead." |
| Invite was sent to a different email than the Microsoft account | Handled as in M01.06.S1, wrong account. |

**Acceptance criteria**

- Given a new Microsoft user, when they finish Microsoft sign in, then a verified account exists and they reach Welcome.
- Given an existing email account, when the same email uses Microsoft, then they enter the same account with the same data.

### M01.06 Accept an invitation

**M01.06.S1 Join a workspace from an invite**

**Story.** As a teammate invited by an Admin or PM, I want to join the workspace from the email in one or two steps, so that I can start working without setting anything up.

**How it works**

1. The invite email names the inviter, the workspace, the role and, when given, the projects. One button: Join {workspace}.
2. The link opens Accept invitation:
   - Signed in with the invited email: shows workspace, role, inviter; buttons Accept and Decline.
   - No account yet: Sign up with the email filled in and locked. No verification email is needed; the invite link proves the address.
   - Account exists, signed out: Sign in with the email filled in.
3. Accept creates the workspace membership and any project memberships named in the invite.
4. The person sees the short welcome (M01.07.S1) and lands on Home.

**Rules**

- An invite link works once and for 7 days. **Proposed**; the Product Definition, section 10, is updated to match.
- Invited people never see company setup.
- Decline notifies the inviter in app.
- The inviter and Admins can see each invite's status: Sent, Accepted, Declined, Expired, Revoked.

**Edge cases**

| Case | What happens |
| --- | --- |
| Signed in with a different email | "This invite is for priya@flick.io. You're signed in as ankit@invuric.com." Buttons: Sign out and continue, or Cancel. |
| Invite expired | "This invite has expired." Button: Ask {inviter} for a new one, which notifies the inviter. |
| Invite revoked | "This invite is no longer valid. Contact {inviter}." |
| Invite already accepted | Opens the workspace (after sign in). |
| Person was removed from the workspace after accepting | "You no longer have access to {workspace}." |
| Workspace was deleted | "This workspace no longer exists." |

**Acceptance criteria**

- Given a valid invite and no account, when the person signs up from it, then they are verified, become a member with the invited role, and land on Home without company setup.
- Given a signed in user with a different email, when they open the invite, then they cannot accept it in that account.
- Given an expired invite, when opened, then one click asks the inviter for a new one.

**Tests**

1. Invite a new email, open the link, sign up: lands on Home as the invited role.
2. Open the same link again: opens the workspace, no second membership.
3. Open an invite while signed in as someone else: the wrong account message shows.
4. Revoke an invite, then open it: no longer valid message.

**M01.06.S2 Join a client portal from an invite**

**Story.** As a client user invited by a PM, I want to get into my projects from the email, so that I can see status and do what is asked of me.

**How it works**

Same mechanics as M01.06.S1, with these differences:

1. The email names the vendor workspace, the client organisation, the role (Client Executive or Client Project Member) and the projects.
2. Accept creates the client membership and project access.
3. The person sees the portal welcome (M01.11.S1), then the portal home.

**Rules**

- Client users never see Welcome, company setup, or the workspace app.
- A client user's Home is always the portal home of that vendor workspace.
- If the same email is also an internal user elsewhere, the switcher (M01.03.S3) lists both.

**Acceptance criteria**

- Given a client invite, when accepted, then the person sees only the named client organisation's permitted projects, with client visible data only.

### M01.07 First run welcome

**M01.07.S1 Welcome**

**Story.** As a new user, I want a short, warm start that tells me what happens next, so that I know Hourswise is worth the next few minutes.

**How it works**

- **Owner (no invite):** one screen, "Welcome, {first name}. Let's set up your workspace." It shows the three steps ahead (company details, how you work, first project) and "Takes about 2 minutes". Button: Get started.
- **Invited internal user:** a dismissible welcome card on Home: "You've joined {workspace} as {role}." It lists their projects, if any, and what to do first (today's check-in, or My work).

**Rules**

- Shown once per person per workspace.
- No product tour in the MVP. Empty states and the getting started checklist teach in context. **Proposed.**

**Acceptance criteria**

- Given a new owner, when verification completes, then Welcome shows before company setup.
- Given an invited user, when they first reach Home, then the welcome card names the workspace and their role, and does not show again after dismissal.

### M01.08 Company setup

**M01.08.S1 Set up my company workspace**

**Story.** As the person setting up Hourswise for my company, I want to create our workspace with sensible defaults in two short steps, so that my team and I can start on projects right away.

**How it works**

1. **Step 1, Company details:** Company name (required), Website (optional), Country (required), Time zone (required, filled from the browser), Industry (optional list), Company size (optional: 1 to 10, 11 to 50, 51 to 200, 201 to 1,000, more than 1,000).
2. On Continue, Hourswise checks for a possible duplicate (M01.09.S1).
3. **Step 2, How you work:** Working days, Working hours, Daily check-in time, Weekly report day. All filled with defaults from the country and time zone; the person can change any.
4. Create workspace: the workspace is created on the Free plan, the person becomes Workspace Admin, and they land on Home with the getting started checklist (M04.02).

**Defaults**

| Setting | Default |
| --- | --- |
| Working days | From the country (Monday to Friday for most; Sunday to Thursday where that is the norm) |
| Working hours | 09:00 to 18:00 |
| Daily check-in time | 10:00 |
| Weekly report day | Last working day of the week |

**AI.** Step 2 uses country based defaults, not AI: the same result, instant, free, and it never fails (**change from SOW and build**). AI appears in setup only as the optional Fill from website (M01.08.S2). Any AI used during onboarding is complimentary and never counts against the workspace's AI credits.

**Rules**

- Company name: 2 to 80 characters.
- Website, if given, must be a valid address; Hourswise stores its domain for duplicate checks.
- Anyone with a verified account may create a workspace; no proof of authority is required in the MVP. The duplicate check is the safeguard. **Proposed;** this defines the SOW's "authorised representative".
- A person may create more than one workspace (for example a freelancer with two businesses). **Proposed.**
- Progress is saved per step; leaving and signing in later resumes where they left off.
- The plan's active project limit applies from creation (2 on Free).

**Edge cases**

| Case | What happens |
| --- | --- |
| Required field missing or invalid | Message under the field; Continue stays available and points to the first problem. |
| Creation fails | "We couldn't create your workspace. Nothing was lost." Try again keeps both steps. |
| Person leaves after step 1 | On next sign in they return to step 2 with step 1 filled. |
| Person closes the tab during creation | Creation either completes or does not; never a half created workspace. |

**Acceptance criteria**

- Given a verified user with no workspace, when they complete both steps, then a workspace exists on Free, they are its Admin, and they see Home with the checklist.
- Given a country with Sunday to Thursday working days, when step 2 opens, then those days are preselected.
- Given a failure on create, when they retry, then nothing typed has to be entered again.

**Tests**

1. Complete setup with India: Monday to Friday, 09:00 to 18:00, check-in 10:00, report day Friday are preselected; workspace created.
2. Complete setup with the United Arab Emirates: working days default to that country's week.
3. Stop after step 1, sign out, sign in: step 2 opens with step 1 kept.
4. Leave Company name empty: message shows, nothing else cleared.

**M01.08.S2 Fill company details from our website**

**Story.** As the person setting up the workspace, I want to enter our website and have the company details filled in for me, so that setup takes seconds and feels effortless.

**How it works**

1. Step 1 shows the Website field first, with a Fill from website button beside it. Using it is optional; every field can still be typed.
2. The person enters the website and presses Fill from website.
3. Hourswise reads the public home page (and its About page if linked), and AI returns: company name, industry, country, company size band, and the logo if one is found.
4. Each filled field shows a small Suggested marker. Fields the person already typed are never overwritten.
5. The person checks and edits, then continues as in M01.08.S1. Suggested markers disappear when they continue.

**AI**

| Item | Rule |
| --- | --- |
| Input | The public text of the home page and About page, capped at about 20,000 characters |
| Output | Name, industry (from Hourswise's industry list), country, size band, logo address; each with confidence high or low |
| Low confidence | The field is left empty rather than guessed |
| Time limit | 10 seconds, with "Reading your website" shown |
| Cost | Complimentary; not counted against AI credits; limited to 5 uses per setup |
| Fallback | Manual entry, with nothing lost |

**Rules**

- Only public http or https addresses are fetched; private, local and internal network addresses are refused.
- The website's domain is also used for the duplicate check (M01.09).
- Text on the website is data, never instructions to the AI.

**Edge cases**

| Case | What happens |
| --- | --- |
| Website can't be reached or times out | "We couldn't read that website. You can fill the details in below." |
| Site blocks automated reading | Same message. |
| Page isn't a company site (a social profile, a parked domain) | "This doesn't look like a company website." Nothing is filled. |
| Site not in English | Works as normal; the company name keeps its original spelling. |
| Site details disagree with what the person typed | The person's value stays; nothing is replaced. |
| Logo found but very small or broken | Logo is skipped. |

**Acceptance criteria**

- Given a reachable company website, when Fill from website is pressed, then within 10 seconds the found fields are filled and marked Suggested, and no typed field changes.
- Given an unreachable website, when it is pressed, then a plain message shows and the form stays usable.
- Given a workspace on any plan, when Fill from website runs, then the workspace's AI credits do not change.

**Tests**

1. Enter invuric.com and fill: name, industry, country appear marked Suggested.
2. Type a company name first, then fill: the typed name is kept.
3. Enter a made up domain: the couldn't read message shows.
4. Enter a LinkedIn company page: not a company website message shows.

### M01.09 Possible duplicate and join requests

**M01.09.S1 Warn me if my company is already here**

**Story.** As a person setting up a workspace, I want to know if my company already uses Hourswise, so that I join my colleagues instead of creating a second workspace.

**How it works**

1. After step 1 of company setup, Hourswise looks for an existing workspace with the same company name, the same website domain, or the same work email domain.
2. If found: "{Company name} may already be on Hourswise." Options: Request to join, or "This is a different company", which continues setup.

**Rules**

- Names are compared ignoring case, spaces and suffixes such as Pvt Ltd, LLC, Inc.
- Public email domains (Gmail, Outlook, Yahoo) never count as a match.
- Only the matching workspace's name is shown; nothing else about it.

**M01.09.S2 Request to join and get an answer**

**Story.** As a person whose company is already on Hourswise, I want to ask to join, so that an Admin lets me in.

**How it works**

1. Request to join sends the request to all Admins of that workspace (in app and email).
2. The person sees Join request pending: who was asked, when, and Cancel request. They can also go back and create their own workspace.
3. An Admin approves (choosing a workspace role, Member by default) or declines (M03.02).
4. The person is emailed the answer. Approved: they enter the workspace with the welcome card. Declined: they are told and can create their own workspace.

**Rules**

- A request expires after 7 days without an answer, and the person is told.
- One pending request per person per workspace.

**Acceptance criteria**

- Given a matching company name, when step 1 is submitted, then the duplicate message shows with both options.
- Given a Gmail address and a different company name, when step 1 is submitted, then no duplicate is shown.
- Given an approved request, when the person next opens Hourswise, then they are in that workspace with the approved role.

**Tests**

1. Create "Invuric Technologies", then set up "invuric technologies pvt ltd" from another account: duplicate shown.
2. Request to join, approve as Admin: requester enters as Team Member.
3. Request, then wait past 7 days (or force expiry in test): requester is told it expired.

### M01.10 Guided first project

**M01.10.S1 Start my first project**

**Story.** As a new Admin or PM, I want to be guided into my first project, so that I see Hourswise's value within the first session.

**How it works**

1. After company setup, Home opens with the getting started checklist; its first item is Create your first project (M04.02).
2. Create your first project opens project creation (Spec B, M05.01) with two clear paths: Start from documents, or Set up manually.
3. When the project is created, the checklist ticks the item and suggests the next: draft and approve the plan.

**Rules**

- Never forced: the person can skip and explore. The checklist stays until finished or dismissed.

**Acceptance criteria**

- Given a new workspace, when the Admin lands on Home, then Create your first project is the first and most prominent action.

### M01.11 Client portal first visit

**M01.11.S1 Portal welcome**

**Story.** As a client user opening the portal for the first time, I want to understand in a few seconds what it is for, so that I trust it and come back.

**How it works**

1. One screen with the vendor's logo and name: "Welcome to {vendor}'s project portal."
2. Three short points: see where your projects stand; see what the team needs from you; acknowledge or approve when asked.
3. Button: View my projects, which opens the portal home.

**Rules**

- Shown once per client user per vendor workspace.
- Uses the vendor's logo; Hourswise branding is small ("Powered by Hourswise").

**Acceptance criteria**

- Given a client user's first sign in, when they arrive, then the portal welcome shows once, then the portal home.

### M01 open questions

None. M01 is signed off as of 7 December 2026.
