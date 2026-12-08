# Hourswise Functional Spec E: Integrations

Dec 7, 2026 · @Ankit Dev Dumra

## About this spec

This spec defines M18 Integrations: how Hourswise connects to the tools teams already use. Every module in Specs A to D works fully without any integration; integrations only remove manual entry. They are built last, after the base is tested, as plug and play connectors a user turns on themselves.

**Build order** (**Decision**)

| Order | Integration | Why first |
| --- | --- | --- |
| 1 | Jira | The tool PMs in research use daily; the SOW details it most |
| 2 | Slack and Microsoft Teams | Check-ins and notifications where teams already talk |
| 3 | Google Workspace and Microsoft 365 | Calendars for the meeting scheduler; Drive, OneDrive and SharePoint files |
| 4 | Asana | Same pattern as Jira |
| 5 | Monday | Same pattern as Jira |

The connector framework is built once with Jira; each later integration reuses it.

**Status.** First version signed off by Ankit on 7 December 2026. Each integration will be detailed further (fields, edge cases, provider limits) in its own session before it is built.

## Rules for every integration

| Topic | Rule |
| --- | --- |
| Connecting | Through the provider's own sign in and permission screen (OAuth). Hourswise never asks for a password or API key typed into a form, except where a provider offers nothing else. |
| Who connects | Workspace level connections (a Jira site, a Slack workspace) by Admins; project level links (this project to that Jira project) by the project's PM; personal connections (my calendar) by each person. |
| Least access | Hourswise asks only for the permissions the features need, and says in plain words what each is for before connecting. |
| Source of truth | The connected tool stays the source of truth for its own records. Hourswise stores a reference, the copied values it shows, and the time of the last successful sync. |
| Freshness | Every synced value shows its source and last synced time. Older than 24 hours: labelled possibly stale (Product Definition, 8.7). |
| Sync | Changes arrive by the provider's push events where available, and by a check at least every 15 minutes otherwise. A manual Sync now is always available. |
| Conflicts | When the tool and Hourswise disagree (for example Jira says Done, a check-in says In progress), both are shown side by side on the item and in Needs your attention; the PM picks one. Nothing is overwritten silently. |
| Writing back | Hourswise writes to a connected tool only where a story says so, and every write is logged. |
| Failures | A failed sync shows on the Integrations Hub and the affected project: what failed, when it last worked, which data may be stale, and Reconnect or Retry. The project keeps working on manual data. |
| Expired access | The connector shows Needs reconnecting; the person who connected it and the Admins are notified. |
| Disconnecting | Stops sync at once. Copied data stays in Hourswise, marked "From Jira, no longer synced", unless the Admin chooses to remove it. |
| Limits | Integrations don't count against AI credits. Whether integrations are on the Free plan is a plan setting (M19). **Decision** |

## M18.01 Integrations Hub

**M18.01.S1 Connect and manage our tools in one place**

**Story.** As an Admin or PM, I want one page listing available integrations and their health, so that connecting a tool takes a minute and problems are easy to see.

**How it works**

1. Integrations (under Settings for Admins, project settings for PMs; hidden until built) lists each integration as a card: what it does, status (Not connected, Connected, Needs attention, Needs reconnecting), connected by, last sync.
2. Connect walks through the provider's sign in, explains each permission, then asks the setup questions for that tool.
3. Each connected card has: Sync now, Settings, Activity log (last 100 sync events), Disconnect.

**Acceptance criteria**

- Given a sync that failed an hour ago, when the Admin opens Integrations, then the card shows Needs attention with the error in plain words, the last good sync time, and Retry.

## M18.02 Jira

**M18.02.S1 Connect Jira and link a project**

**Story.** As a PM whose team works in Jira, I want my Hourswise project linked to our Jira project, so that progress flows in without anyone typing it twice.

**How it works**

1. The Admin connects the company's Jira site once.
2. In a project, the PM chooses Link Jira, picks the Jira project (and optionally a board or a filter), and maps statuses: each Jira status to Not started, In progress, Done or Blocked. Hourswise suggests the mapping from status names.
3. The PM chooses what to do with existing Jira work: **Import as plan items** (epics to deliverables, stories and tasks to tasks), or **Match to existing plan items** (Hourswise suggests matches by title; the PM confirms).
4. Linked items show a Jira badge with the issue key, opening Jira in one click.

**Rules**

- Synced from Jira into Hourswise: status, assignee (matched to project members by email), due date, title, last updated.
- Hourswise dates for baseline and milestones stay Hourswise's; Jira due dates that differ show as variance, not as plan changes.
- Issues created in Jira later appear in Needs attention as "New in Jira: add to plan?", never added silently.

**Acceptance criteria**

- Given a story moved to Done in Jira, when sync runs, then the matched task shows Done with "From Jira, 2 minutes ago" and project progress updates.
- Given a Jira assignee with no matching project member, when synced, then the task shows the Jira name as Unmatched and the PM is asked to match or invite.

**M18.02.S2 Check-ins with Jira**

**Story.** As a Team Member using Jira, I want my check-in to reflect Jira and write my answers back, so that I never update two tools.

**How it works**

1. For linked tasks, the check-in shows the current Jira status instead of asking again.
2. Status changes made in the check-in are written back to Jira (as a transition) when the person has connected their own Jira account; otherwise they stay in Hourswise and the PM sees a note.
3. Blockers and notes from the check-in are added to the Jira issue as a comment, marked "From Hourswise check-in". **Decision.**

**Rules**

- Write back uses the person's own Jira account, so Jira shows who made the change.
- A write back that Jira refuses (workflow rule, permission) is shown to the person and the PM; the Hourswise value stays, and the conflict is listed.

**Acceptance criteria**

- Given a blocker reported on a Jira linked task, when the check-in is submitted, then the Jira issue has a comment with the blocker text.

**M18.02.S3 Conflicts between Jira and Hourswise**

**Story.** As a PM, I want to see and settle disagreements between Jira and team updates, so that the status I report is right.

**Rules**

- A conflict exists when, within one working day, Jira and a Hourswise source give different statuses for the same item.
- Conflicts appear on the item (both values, both sources, both times) and in Needs your attention. Keep Jira, Keep Hourswise (written back if allowed), or Ask the owner.

**Acceptance criteria**

- Given Jira says Done and a check-in says In progress on the same day, when the PM opens the task, then both are shown and project progress uses neither until the PM chooses. **Decision.**

## M18.03 Asana and Monday

**M18.03.S1 Link a project in Asana or Monday**

**Story.** As a PM whose team uses Asana or Monday, I want the same linking as Jira, so that Hourswise works with whatever tool my team prefers.

**Rules**

- Same pattern as Jira (M18.02.S1 and S3): connect once, link a project or board, map statuses, import or match, sync status, assignee and due date, show conflicts.
- Write back in the first version: status only, through the person's own account. Comments on write back come later. **Decision.**
- One project links to one tool at a time.

**Acceptance criteria**

- Given an Asana task completed, when sync runs, then the matched Hourswise task shows Done from Asana.

## M18.04 Slack and Microsoft Teams

**M18.04.S1 Check-ins and notifications in chat**

**Story.** As a Team Member, I want to answer my check-in and get Hourswise notifications in Slack or Teams, so that I don't leave the tool I live in.

**How it works**

1. The Admin connects the Slack or Teams workspace; each person links their own account in one click.
2. **Check-ins:** the daily check-in arrives as a message with the person's tasks and quick status buttons, and a button for the full check-in page. Answers save exactly as in Spec C, M08.03.
3. **Notifications:** each person chooses, per notification type, email, chat or both (Product Definition, 8.2). Requests and escalations always also go by email.
4. **Project channel (optional):** the PM links a channel; Hourswise posts milestone completions, red blockers and applied changes there.

**Rules**

- Hourswise never posts to a channel that includes client users unless the PM marks the channel as client facing; then only client visible events are posted.
- Reading messages from channels into Hourswise is not in this version. **Decision.**

**Acceptance criteria**

- Given a person linked to Slack, when their check-in time comes, then they get one Slack message and can set task statuses from it.

## M18.05 Google Workspace and Microsoft 365

**M18.05.S1 Use our calendars for scheduling**

**Story.** As a PM, I want meeting suggestions to know when people are actually busy, so that proposed times really work.

**Rules**

- Each person may connect their Google or Microsoft calendar. Hourswise reads only free and busy times, never event details.
- The meeting scheduler (Spec D, M13.06) then avoids busy times for connected people, and creates the meeting in the PM's calendar with invites.

**M18.05.S2 Link files from Drive, OneDrive and SharePoint**

**Story.** As a PM or client user, I want to link files that live in Drive, OneDrive or SharePoint instead of uploading copies, so that everyone works from the original.

**How it works**

- Add from Drive, OneDrive or SharePoint in Documents and in client actions opens the provider's file picker.
- A linked file shows its name, location, last modified and a link; Hourswise checks access and shows when a file is no longer reachable.
- Read with AI (Spec B, M06.04) can read linked files the connected account can open.

**Rules**

- Linked files follow Hourswise visibility, but access is still controlled by the provider: a client user may need access granted in SharePoint itself; Hourswise says so when they can't open it.
- A client action marked Shared elsewhere with a SharePoint link (Spec D, M14.04) can be confirmed by the PM directly from the linked file.

## Placeholder build notes (8 December 2026)

Agreed with Ankit in the build plan (8 December 2026): until the connectors are built, Settings has an Integrations tab for Admins that lists every tool as Coming soon, in the build order above, with what it will do and who connects it. This replaces "hidden until built" in M18.01 for the Settings page only. No connection, sync or write back exists yet; nothing on the page can be clicked to connect. The PM's project level Integrations (project settings) stays hidden until built. Each integration is detailed in its own session before it is built (needs an engineer: provider apps, OAuth and webhooks).

## Spec E decisions needed

All confirmed by Ankit on 7 December 2026 as the first version.

1. Build order: Jira, then Slack and Teams, then Google and Microsoft calendars and files, then Asana, then Monday.
2. Integrations on the Free plan is a plan setting, decided with the business model.
3. Jira write back: status changes through the person's own account, and check-in blockers and notes as comments.
4. During a conflict, project progress uses neither value until the PM chooses.
5. Asana and Monday write back status only in their first version.
6. Slack and Teams: check-ins and notifications only; reading channel messages comes later.
