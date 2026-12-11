# Setup list and open items (close out, 8 December 2026)

Build plan step 3. Every open item in `docs/spec/deferred-acceptance.md` was rechecked against the code on 8 December 2026.
Items that now pass are ticked there with "verified at close out". What is left is sorted here into four groups.

## A. Ankit with Claude (no engineer needed)

| # | Item | What it unlocks |
| --- | --- | --- |
| A1 | Done 11 Dec 2026. Add `SUPABASE_SERVICE_ROLE_KEY` to `.env.local` on the Mac (from Supabase, Project settings, API). Never pasted in chat. | Scheduled jobs: check-ins sent, reminders, Missed, end of day summaries, digests, client action reminders, join request and deletion emails, the 30 day purge, invited accounts created already verified (M01.06, M01.09, M02.07, M08, M13, M14). |
| A2 | Email: verify `notify.hourswise.com` in Resend, add `RESEND_API_KEY`, point Supabase Auth's email (SMTP) at Resend, set Supabase "Email OTP expiration" to 24 hours. | Every email: verification, reset, invites, notifications, digests, escalations, report PDFs, acceptance and handover, upgrade requests (M01 to M19). |
| A3 | Done 11 Dec 2026. Add `JOBS_SECRET` and `CHECK_IN_LINK_SECRET` (any long random text). | The scheduler's call and check-in email links stay private. |
| A4 | Make sure `support@hourswise.com` is a real mailbox (or set `NEXT_PUBLIC_SUPPORT_EMAIL`). | Contact support and Request an upgrade (M19.03). |
| A5 | Terms and privacy pages: write them, then set `NEXT_PUBLIC_TERMS_URL` and `NEXT_PUBLIC_PRIVACY_URL`. | The Sign up line links them (M01.01). |
| A6 | Free plan's AI credits and storage. Done 11 Dec 2026: 50 credits per month and 1 GB, in the plans data (review at launch). | M19.01. |
| A7 | Before launch: put Invuric Technologies' active projects back to the plan's limit (raised to 10 for testing), in `/hourswise-admin`. | A fair Free plan for your own workspace. |
| A8 | Live AI check on the Mac (build plan step 4). Done 8 Dec 2026: 14 features, 76 of 76 checks after fixes. | M15.01, M15.05, M16.04, M17.01, M17.03, M17.05 and the other Spec C and D AI features. |
| A9 | Human testing with a second person and a client account (build plan step 6). | The "waiting on a second real person" list and every "human testing" item in the deferred list. |

## B. Needs an engineer

| # | Item | Why an engineer |
| --- | --- | --- |
| B1 | Microsoft and Google sign in: an Azure app registration and a Google OAuth client, connected in Supabase, then the two switches turned on. | Provider consoles, secrets and redirect URLs (M01.04, M01.05). |
| B2 | Production hosting with a scheduler calling `/api/jobs/run` every 2 minutes (development uses the dev server's own timer). | Hosting choice, cron, monitoring (M01.09, M02.07, M08, M13). |
| B3 | Email delivery reports (bounces) from Resend into Hourswise. | A webhook endpoint and signature checks (M03.01 edge case). |
| B4 | Spec E integrations: Jira first, then Slack and Teams, Google and Microsoft calendars and files, Asana, Monday. Each detailed in its own session first. | Provider apps, OAuth, webhooks, sync (M18, M13.05, M13.06). |
| B5 | Large demo videos: resumable uploads above the plan's file size. | Storage upload protocol (M16.03). |
| B6 | Project assistant streaming its first words within 3 seconds. | Streaming responses end to end (M05.07). |
| B7 | Payments (later): a payment only changes which plan a workspace points to. | Payment provider (M19.04). |

## C. Gaps found in the code at close out: all fixed 8 December 2026

These acceptance criteria were waiting on a later module that now exists; the links back are made (migration `20261224090000_close_out_gaps.sql`, unit tests in home and insights tests, `scripts/e2e/close-out-screens.mjs`, database check `supabase/checks/20261224090000_close_out_gaps.sql`). Handing tasks to a second person when removing someone is listed for human testing.

| # | Gap | Spec |
| --- | --- | --- |
| C1 | Getting started's "Turn on daily check-ins" never ticks, so "You're all set" can't show for Admins and PMs. | M04.02 |
| C2 | Project setup's Check-ins item only ticks when marked "Not using check-ins"; it should tick when check-ins are on. | M05.03 |
| C3 | Home project cards show 0 red items and "On baseline" instead of the red blocker count and progress against the baseline. | M04.05 |
| C4 | The Home start box answers "What's blocked on X?" with "Blockers are tracked once risks and issues arrive" instead of the open blockers. | M04.01 |
| C5 | Leadership Home: projects that are off track or at risk, missed milestones, and escalations sent to clients this week (the card is a placeholder). | M04.03, M13.03 |
| C6 | Team Member Home: check-in due today and blockers I raised in Needs your attention. | M04.03 |
| C7 | Removing a person: their open tasks and actions are not listed, reassigned or shown as Unassigned; tasks keep pointing at someone no longer on the project. | M03.06, M03.07 |
| C8 | A requirement is not set to Delivered when all its linked tasks are Done, so closure lists it as Incomplete until the PM verifies it. | M06.07, M17.01 |
| C9 | The project overview's Needs attention doesn't show the count of gaps that block the start. | M06.05 |
| C10 | The project assistant and AI summary don't use the decision log, client actions or the risk register as sources. | M05.06, M05.07 |

## D. Smaller features still open (spec items not yet built)

Not blocking human testing; each can be built later or moved out of the MVP by Ankit.

- Client holidays skipped in client due dates and overdue days, and on the timeline (M03.03, M13.03).
- Approval requests that expire without an answer (M04.03 type 3).
- Removing Approver from someone with pending approvals asks the PM to reassign them; removing a client user flags their pending items (M03.05, M03.07).
- The portal's Recent updates list documents shared and milestones completed (M09.01).
- Portal timeline zoom and a link from a moved item to its change (M14.02).
- Attachments on approval requests and on defects a client reports (M14.05, M16.01).
- A deleted project's link in the portal shows "This project is no longer available" (M05.10).
- Reports shared this week and the AI end of day summary in team and client digests (M13.02, M08.05).
- Invite a contact as a client user straight from Stakeholders (M13.04).
- The workspace logo in reports (M15.02).
- Apply now's optional attachment on the plan prompt (M07.07.S2).
- Opening the assistant from the Home start box (M05.07).
- Today's check-in opening in place on My work (it opens the check-in page today, M04.04).
- Client uploads in the portal aren't checked against the storage limit (M19.01).
