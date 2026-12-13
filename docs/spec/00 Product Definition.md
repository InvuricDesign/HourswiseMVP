# Hourswise Product Definition

Dec 7, 2026 · @Ankit Dev Dumra

## About this document

This is the single source of context for Hourswise: what it is, why it exists, who uses it, what each person can do, and what the MVP includes. Every functional spec builds on it.

**Who reads it.** Product managers, business analysts, designers, engineers, and the AI build agent. It is written to be read cold, with no earlier conversation needed.

**The document set.**

| Document | Covers |
| --- | --- |
| Product Definition (this document) | Goal, problems, personas, roles and access, scope, modules, data objects, shared systems, principles, architecture |
| Functional Spec A | Onboarding, Workspace Administration, People Roles and Access, Home |
| Functional Spec B | Projects, Documents and Requirements, Planning and Baseline |
| Functional Spec C | Progress and Check-ins, Team Coordination, Risks Issues and Blockers, Change Control, Resources and Capacity |
| Functional Spec D | Governance and Communication, Client Portal, Reporting and Intelligence, Quality and Testing, Closure and Handover, Plans Usage and Billing |
| Functional Spec E | Integrations (written last) |

**How the product is broken down.**

1. **Module.** A product area with its own place in the navigation, for example Planning and Baseline.
2. **Feature.** A capability inside a module, for example AI Plan Draft.
3. **User story.** One thing one role does, written with how it works, business rules, AI behaviour, edge cases, acceptance criteria and test cases.

**Journeys** sit alongside this hierarchy. A journey is an end to end path that crosses modules, for example creating a project, drafting its plan and getting it approved. Journeys are used to check the handoffs between modules and to test the product as a whole.

**Traceability.** Earlier work used Workflow, Task Flow and Feature IDs (W02 TF01, F06). Every module and feature keeps those IDs as a reference, so nothing from the original SOW is lost.

## 1. Product overview

Hourswise is a project manager's sidekick. It gives the PM, their team, their leadership and their client one trustworthy picture of a project, and it removes the manual follow up, chasing and reporting that eat a PM's day.

### Goal

A PM should be able to answer three questions in under a minute, for any project: where are we, what is blocked, and who needs to act. Everyone else involved should see the part of that answer that is theirs, without asking the PM.

### Problems it solves

These come from three PM interviews (Sarath, Aditya, Priya) and desk research.

| Problem | What happens today | What Hourswise does |
| --- | --- | --- |
| Fragmented project context | Scope, decisions and files sit across documents, chats, trackers and tools. PMs keep personal trackers. | One project record that holds documents, plan, decisions and status, and connects to the tools teams already use. |
| Unreliable progress visibility | Status depends on people updating Jira. They often don't, so the PM chases them. | Lightweight daily check-ins, stale update flags, and progress compared against the approved baseline. |
| Changes with hidden consequences | A change ripples into tasks, documents, tests, timeline and cost, and nobody traces it. | Change requests with impact analysis, client acknowledgement or approval, and a broadcast to the people affected. |
| Coordination and approval bottlenecks | Handoffs fail. A client approver goes quiet for two weeks and the project stalls. | Clear owners, pending client actions visible in the client portal, and escalation to the client executive. |
| Timeline and resource uncertainty | Absence, time zones and shortages surface too late. | Availability, workload and capacity views that flag constraints early. |
| Repetitive administration | PMs rebuild the same reports and logs by hand every week. | Reports drafted from live project data, reviewed by the PM before they go out. |

### Who it is for

The primary buyer and daily user is the **project manager at a services company**: an agency, studio, consultancy or IT services firm delivering projects for clients. Around the PM sit their team, their own leadership, and the client's people. Section 2 describes each.

### Where it sits

Hourswise does not replace Jira, Asana, Monday, Teams or Slack. Teams keep working in those tools. Hourswise sits above them at the project level: it connects what they hold, adds what they lack (baseline, change control, client visibility, governance), and keeps the PM in control.

### Product principles

1. **Manual first.** Every task can be done by hand, smoothly. AI saves time on top of the manual path and is never the only way through.
2. **The PM decides.** AI drafts, summarises, detects and suggests. Nothing it produces counts until a person keeps it.
3. **Never show stale as current.** Every piece of data knows its source and when it was last updated. Missing or old data is labelled, never hidden.
4. **Connected tools stay the source of truth** for their own records. Hourswise references them and never silently overwrites them.
5. **Internal by default.** Nothing reaches a client unless it is marked client visible.
6. **Notify by governance, not by noise.** People receive what their role and the project's governance rules say they should, and nothing more.
7. **Reports are not intelligence.** Reports are structured summaries. Insights are patterns and concerns. An insight enters a report only when the PM adds it.
8. **Earn the habit.** The free tier must let a PM reach real value (one project planned, tracked and shared with the client) before any limit appears.

## 2. Personas

Five personas use Hourswise. Only the Project Manager is grounded in interviews; the other four are working assumptions to validate with the 5 to 6 MVP testers.

| Persona | Side | Evidence | Main job in Hourswise |
| --- | --- | --- | --- |
| Project Manager | Ours | 3 interviews + desk research | Run projects end to end |
| Team Member | Ours | Indirect (from PM interviews) | Do the work, report progress, raise blockers |
| Internal Leadership | Ours | Assumed | See the health of all projects |
| Client Executive | Client | Assumed, from the Flick example | See all their projects, act when escalated |
| Client Project Member | Client | Assumed, from the Flick example | Provide what the project needs from the client side |

### Project Manager

**Who.** A delivery or project manager at a services company, running 2 to 6 client and internal projects at once across design, development, testing and business teams, often across time zones.

**What they use today.** Jira or similar for daily tracking, Gantt charts and spreadsheets for timelines and client reporting, email and Teams or Slack for communication, and personal trackers to hold it all together.

**Pains (from interviews).**

- Team members don't update the tracker, so the PM chases people for status (Aditya, Priya).
- Information is hard to find even when it exists (Priya).
- A client approver was unavailable for two weeks and the project stalled (Priya).
- Resource shortages and strict deadlines force replanning (Aditya).
- Changes cascade into documents, instructions and tests (Sarath, Priya).
- Reports and logs are rebuilt by hand each week (Aditya, Priya). Sarath already uses AI for reports, so reporting is not the central promise.

**What success feels like.** Opening Hourswise in the morning and knowing in a minute what changed, what is blocked and who to nudge, without sending a single "any update?" message.

### Team Member

**Who.** A designer, developer, tester or analyst on one or more projects. Works mostly in Jira, Figma or their own tools.

**What they want.** To spend as little time as possible on status reporting. A check-in should take under two minutes. They want clear priorities and to know who is waiting on them.

**Risk to design for.** Any extra tool feels like admin. If Hourswise asks too much of them, they will ignore it and the PM loses the data.

### Internal Leadership

**Who.** A founder, delivery head or account director at the services company, overseeing several PMs and projects.

**What they want.** A portfolio view: which projects are healthy, which are slipping, where the escalations are. Read only. They step in when a project is red, not before.

### Client Executive

**Who.** A senior person on the client side who owns the relationship across several projects, for example Paul, CTO of Flick, with three projects running.

**What they want.** To see the status of every project with the vendor in one place whenever they choose: where it stands, what is pending from their own team, the blockers, a Gantt overview. They do not want routine digests.

**When they hear from Hourswise.** Only when a client side action is overdue and the PM escalates it, for example Charito has not uploaded what was requested and it has become a red blocker.

### Client Project Member

**Who.** A person in the client's team assigned to one specific project, for example Saurav on Flick Sales CRM, Charito on Flick Connect.

**What they want.** To know what the vendor needs from them and by when, to upload it (or say it was shared elsewhere, for example SharePoint), and to acknowledge or approve something when the PM asks. Discussion mostly happens on email, Teams or Slack, not in Hourswise.

**When they hear from Hourswise.** A daily or weekly digest of their project's highlights, set by the project's governance rules, plus requests aimed at them.

## 3. User roles and access

Access works on two levels: a person's **workspace role** says what they can do across the company, and their **project role** says what they can do inside each project they are added to. One person can be PM on one project and team member on another.

### Organisations

- **Workspace.** The services company using Hourswise (for example, Invuric). It owns all projects, people and settings.
- **Client organisation.** A client the workspace works for (for example, Flick). A client organisation groups that client's people and its projects. A client project belongs to exactly one client organisation; an internal project belongs to none.

### Roles

| Role | Side | Logs in | Sees | Typical person |
| --- | --- | --- | --- | --- |
| Workspace Admin | Ours | Yes | Everything in the workspace | Founder, operations head |
| Project Manager | Ours | Yes | Projects where they are PM, in full | Delivery or project manager |
| Team Member | Ours | Yes | Projects they are added to | Designer, developer, tester |
| Internal Leadership | Ours | Yes | All projects, read only | Delivery head, account director |
| Client Executive | Client | Yes, client portal | All projects of their client organisation, client visible data only | Paul, CTO of Flick |
| Client Project Member | Client | Yes, client portal | Only projects they are assigned to, client visible data only | Saurav, Charito |

Rules:

- The person who creates the workspace becomes its first Workspace Admin. A workspace has at least one Admin at all times.
- Any internal user the Admin allows can create projects and becomes PM of what they create. A project can have more than one PM.
- Client users never see internal only data, other client organisations, or workspace settings.
- Client users join only by invitation from the PM or Admin. They cannot sign up on their own into a client organisation.

### Permissions added to a role

- **Approver.** Lets a client user (or an internal stakeholder on internal projects) receive approval requests. Paul can be a Client Executive and an Approver on one account.
- **Workspace admin rights** can be given to more than one internal user.

### Acknowledge and Approve

A PM can send any plan, timeline change, change request, deliverable or closure to a client user as one of two request types. Most items need neither; the PM decides when a formal record is worth it.

| Request type | Meaning | Who can receive it | Responses |
| --- | --- | --- | --- |
| Acknowledge | "I have been informed of this." Replaces confirming over email. | Any client user on the project | Acknowledge |
| Approve | "I consent to this." | Users with the Approver permission | Approve, or Reject with a reason |

Every response is stored with who responded, when, and what exact version they saw. An unanswered request has a due date and counts as a pending client action.

### Client actions

A client action is anything the project is waiting on from the client: a file to upload, information to provide, a request to acknowledge or approve. Each has one owner on the client side, a due date and a status.

- The client user can complete it in the portal by uploading, or mark it **Shared elsewhere** with an optional link or note (for example, a SharePoint location).
- Shared elsewhere does not close the action. The PM confirms it is received, which unblocks it.
- An overdue client action that blocks work becomes a **red blocker** (escalation rules below).

### Visibility: internal by default

Every record is either **internal only** or **client visible**. Nothing reaches a client unless it is client visible. Defaults:

| Record | Default | PM can change |
| --- | --- | --- |
| Project name, status, health | Client visible | Yes |
| Phases, milestones, deliverables (Gantt overview) | Client visible | Yes |
| Tasks and task owners | Internal only | Yes, per task |
| Client actions | Client visible | No |
| Blockers caused by a client action | Client visible | No |
| Other blockers, risks, issues | Internal only | Yes, per item |
| Documents | Internal only | Yes, per document |
| Change requests | Internal only until sent for acknowledgement or approval | Yes |
| Reports | Internal only until shared with named client users | Yes |
| Budget, rates, effort, internal notes, team performance | Internal only | No |

The PM can preview any project **as the client sees it** before sharing.

### Governance and escalation

Each project has governance rules, set by the PM from workspace defaults:

- **Digests.** Who receives a project digest, and how often (daily or weekly). Client Project Members receive their project's digest. Client Executives do not by default.
- **Escalation threshold.** How many days a client action can be overdue before it is flagged.
- **Escalation.** When the threshold passes, Hourswise prompts the PM: for example, "Charito's upload has been blocking work for 4 days. Escalate to Paul?" The PM sends it in one click, or dismisses it. Hourswise never escalates to a client on its own.

What an escalation carries: the overdue item, its owner, how long it has been overdue, and what it is blocking.

### Access by module

Full = create, edit, delete. Own = their own items only. View = read only. Client views show client visible data only.

| Module | Admin | PM | Team Member | Internal Leadership | Client Executive | Client Project Member |
| --- | --- | --- | --- | --- | --- | --- |
| Onboarding | Own | Own | Own | Own | Own (accept invite) | Own (accept invite) |
| Workspace Administration | Full | None | None | None | None | None |
| People, Roles and Access | Full | Invite to own projects | None | View | None | None |
| Home | Own variant | Own variant | Own variant | Own variant | Portal home | Portal home |
| Projects | Full | Full on own projects | View assigned | View all | View org projects | View assigned |
| Documents and Requirements | Full | Full | View, upload | View | View, upload when requested | View, upload when requested |
| Planning and Baseline | Full | Full | View | View | View overview | View overview |
| Progress and Check-ins | View | Full | Own (check-ins, own tasks) | View | View summary | View summary |
| Team Coordination | View | Full | Own actions | View | None | None |
| Risks, Issues and Blockers | View | Full | Raise, own | View | View client visible | View client visible, resolve own actions |
| Change Control | View | Full | View | View | Acknowledge, approve if Approver | Acknowledge, approve if Approver |
| Resources and Capacity | Full | Full on own projects | Own availability | View | None | None |
| Governance and Communication | Workspace defaults | Project rules | Receive | Receive | Receive escalations | Receive digests |
| Client Portal | Preview | Preview as client | None | None | Use | Use |
| Reporting and Intelligence | Full | Full | None | View | View shared reports | View shared reports |
| Quality and Testing | View | Full | Log defects, own | View | View client visible | View client visible |
| Closure and Handover | Full | Full | View | View | Accept if Approver | Accept if Approver |
| Integrations | Connect workspace | Connect per project | Connect own account | None | None | None |
| Plans, Usage and Billing | Full | See limits | None | None | None | None |

### Open questions

- Internal Leadership receives escalations: yes, when the PM escalates internally (Spec D, M13.03).
- Client users can report defects: yes, from demos and UAT; the PM accepts or declines (Spec D, M16.01).
- Client Executives cannot invite people in the MVP; only the PM or an Admin invites client users.
- Who can create projects: set by the Admin (Spec A, M02.06).

## 4. MVP scope

The MVP is a working desktop web application with 19 modules, all 27 original features, a client portal, role based access, and usage limits without payments. It is tested with 5 to 6 users, then handed to engineering, who keep the front end and move the back end from Supabase to Azure or AWS.

### Module map

Status as of 7 December 2026. Built = working today; Partly built = working but with known gaps against this document; To build = not started; Later = after the MVP base.

| # | Module | Features (original IDs) | Status |
| --- | --- | --- | --- |
| 1 | Onboarding | Sign up, email verification, sign in, password reset, Microsoft and Google sign in, first run experience, company setup, guided first project (W01 TF01, W01 TF02) | Partly built |
| 2 | Workspace Administration | Company profile, working days and check-in defaults, governance defaults, AI on/off and usage, workspace deletion (new) | Partly built |
| 3 | People, Roles and Access | Invite internal users, client organisations, invite client users, roles, Approver permission, project access, remove a person (all new) | To build |
| 4 | Home | Greeting and AI start box (F11), getting started checklist, Needs your attention, portfolio health (F15); one variant per role | Partly built |
| 5 | Projects | Project creation (F01), project overview and health (F15), Project Assistant (F11), AI Next-Step Planner (F21), outstanding setup items, edit, archive, delete | Partly built |
| 6 | Documents and Requirements | Document Hub with versions and types (F02), AI reading and stored summary, Requirement Gap Checker and client questions (F03) | Partly built |
| 7 | Planning and Baseline | Phases, milestones, deliverables, tasks, dependencies, Gantt and list view, AI plan draft (F06), approval, baseline versions | Partly built |
| 8 | Progress and Check-ins | Progress updates, Daily Progress Feed (F12), Stale-Task Flag (F13), daily check-ins, reminders, baseline comparison | To build |
| 9 | Team Coordination | Decision and Meeting Log (F04), One-Click Reassignment (F08), Priority Board (F19), coordination gaps, action items | To build |
| 10 | Risks, Issues and Blockers | Blocker and Delay Tracker (F14), Risk and Issue Register (F22), AI risk scan | To build |
| 11 | Change Control | Change Log (F05), Change Impact Analyzer (F16), Change Broadcast (F17), Client Approval Tracker (F18), rebaseline | To build |
| 12 | Resources and Capacity | Resource and Availability Manager (F07), reassignment (F08), workload and capacity forecast, AI recommendations (F21) | To build |
| 13 | Governance and Communication | Governance rules, digests, escalation prompts, Smart Meeting Scheduler (F10), Communication Window (F23), stakeholder list | To build |
| 14 | Client Portal | Client home, project status and Gantt overview, pending client actions, uploads and Shared elsewhere, acknowledge and approve, shared reports (new) | To build |
| 15 | Reporting and Intelligence | Report Generator (F20), audiences and templates, insights from history (F15) | To build |
| 16 | Quality and Testing | Defect Tracker (F25), Completion Evidence and Demo (F24), test plans, UAT sign off (journey stage 09, previously missing) | To build |
| 17 | Closure and Handover | Requirement Verifier and Closure Checklist (F26), Handover Pack and Closure Record (F27), client acceptance, archive | To build |
| 18 | Integrations | Integrations Hub (F09): Jira, Asana, Monday, Teams, Slack, Google Workspace, as plug and play connectors | Later |
| 19 | Plans, Usage and Billing | Plan limits, AI credit meter, usage view, upgrade prompts (new); payments | Limits in MVP, payments Later |

Shared services used by every module: notifications and email, AI engine and rulebook, drafts and autosave, change history, files, search. These are specified in section 8.

### In the MVP

- Modules 1 to 17 and module 19 (limits and usage only), working fully without any integration connected.
- Every AI step with its review step and manual fallback.
- Real email sending for invites, digests, requests and escalations.
- Light mode, desktop browsers.

### Not in the MVP

- Payments and invoicing (module 19 payments).
- Integrations (module 18), built after the base is solid.
- Native mobile apps. Mobile browser layouts beyond basic readability.
- Dark mode.
- Replacing Jira, Asana or similar tools.

### Plans and limits

The MVP enforces a free tier through limits that are settings, not code, so pricing can change without a release.

- **Limited on the free tier:** number of active projects and AI credits per month (2 active projects; archived projects count toward the limit, so archiving cannot be used to get around it).
- **Kept generous:** client access. Client users seeing Hourswise is the main way new workspaces find it.
- **When a limit is reached:** the user sees what the limit is, what they have used, and an upgrade prompt. Nothing already created is locked or lost; only creating more is blocked.
- **Usage view:** the Workspace Admin sees AI credits used and remaining, and active projects against the limit.

**Built to change.** Exact free tier numbers, AI credit amounts and paid plans are not decided yet. The architecture must still enforce limits from day one: every limit is a named plan setting read at runtime (section 11), so a new number or a new plan is a configuration change, not a code change. Phone verification is not in the MVP, but the sign up design must allow adding it later without reworking accounts.

### Open questions

- Free tier numbers for AI credits, client organisations and client users, decided with the business model.
- How archived projects are treated once paid plans exist (for example, a separate archive allowance).

## 5. Feature catalogue

Hourswise has 125 features across 19 modules; 119 are in the MVP (M18 and M19.04 come later). Each has a permanent ID (M07.05 = module 7, feature 5) that functional specs and user stories refer to. New = not in the original SOW.

Roles: Admin = Workspace Admin, PM = Project Manager, TM = Team Member, IL = Internal Leadership, CE = Client Executive, CPM = Client Project Member. AI = the feature has an AI assisted step.

### M01 Onboarding

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M01.01 | Sign up with email and password | All internal | No | W01 TF01 |
| M01.02 | Email verification and resend | All | No | W01 TF01 |
| M01.03 | Sign in, sign out, sessions | All | No | W01 TF01 |
| M01.04 | Forgot and reset password | All | No | W01 TF01 |
| M01.05 | Microsoft and Google sign in (Google after the first build) | All | No | W01 TF01 |
| M01.06 | Accept an invitation (internal or client) | TM, IL, CE, CPM | No | New |
| M01.07 | First run welcome | All | No | New |
| M01.08 | Company setup with suggested settings | Admin | Yes | W01 TF02 |
| M01.09 | Duplicate workspace detection and join request | Any new user | No | W01 TF02 |
| M01.10 | Guided first project | PM | No | New |
| M01.11 | Client portal first visit | CE, CPM | No | New |

### M02 Workspace Administration

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M02.01 | Company profile and logo | Admin | No | W01 TF02 |
| M02.02 | Working days, hours, time zone, holidays | Admin | No | W01 TF02 |
| M02.03 | Check-in defaults | Admin | No | New |
| M02.04 | Governance defaults (digests, escalation threshold) | Admin | No | New |
| M02.05 | AI on or off for the workspace | Admin | No | New |
| M02.06 | Who can create projects | Admin | No | New |
| M02.07 | Delete or export workspace | Admin | No | New |

### M03 People, Roles and Access

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M03.01 | Invite internal users with a workspace role | Admin | No | New |
| M03.02 | Approve or decline join requests | Admin | No | W01 TF02 |
| M03.03 | Client organisations | Admin, PM | No | New |
| M03.04 | Invite client users as Client Executive or Client Project Member | Admin, PM | No | New |
| M03.05 | Approver permission | Admin, PM | No | New |
| M03.06 | Project membership and project roles | Admin, PM | No | W02 TF01 |
| M03.07 | Change a role, deactivate or remove a person | Admin | No | New |
| M03.08 | People directory | Admin, IL | No | New |

### M04 Home

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M04.01 | Greeting and start box | PM, TM, IL | Yes | F11 |
| M04.02 | Getting started checklist | Admin, PM | No | New |
| M04.03 | Needs your attention | PM, TM, IL | No | New |
| M04.04 | My work (my tasks, my check-ins, my actions) | TM, PM | No | New |
| M04.05 | Portfolio health across projects | IL, Admin, PM | No | F15 |

### M05 Projects

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M05.01 | Create a project, manually or from documents | PM | Yes | F01, W02 TF01 |
| M05.02 | Client or internal project, client organisation link | PM | No | F01 |
| M05.03 | Outstanding setup items | PM | No | W02 TF01 |
| M05.04 | Project drafts with leave warning | PM | No | New |
| M05.05 | Project overview and health | All with access | No | F15, W03 TF01 |
| M05.06 | AI project summary | PM, IL | Yes | F11, W03 TF01 |
| M05.07 | Project Assistant (ask questions about the project) | PM, TM | Yes | F11 |
| M05.08 | AI next steps | PM | Yes | F21 |
| M05.09 | Edit project details | PM | No | New |
| M05.10 | Archive, restore, delete a project | PM, Admin | No | New |

### M06 Documents and Requirements

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M06.01 | Upload documents with type (SOW, PRD, proposal, other) | PM, TM, client when requested | No | F02 |
| M06.02 | Versions: replace, history, restore | PM | No | F02 |
| M06.03 | Client visibility per document | PM | No | New |
| M06.04 | AI reading and stored project summary | PM | Yes | F01 |
| M06.05 | Requirement Gap Checker | PM | Yes | F03 |
| M06.06 | Draft client questions from gaps | PM | Yes | F03 |
| M06.07 | Requirements list linked to tasks | PM | Yes | F06 |

### M07 Planning and Baseline

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M07.01 | Manual plan: phases, milestones, deliverables, tasks | PM | No | W02 TF02 |
| M07.02 | Dependencies and critical path | PM | No | W02 TF02 |
| M07.03 | Gantt view | All with access | No | W02 TF02 |
| M07.04 | List view | All with access | No | New |
| M07.05 | AI plan draft, reviewed item by item | PM | Yes | F06 |
| M07.06 | Task owners from project members | PM | No | New |
| M07.07 | Approve plan as baseline, outstanding planning items | PM | No | W02 TF02 |
| M07.08 | Baseline versions and comparison | PM, IL | No | W02 TF02 |

### M08 Progress and Check-ins

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M08.01 | Update task progress | PM, TM | No | W03 TF02 |
| M08.02 | Daily check-in: schedule, questions, send | PM | No | W03 TF03 |
| M08.03 | Answer a check-in (in app or by email link) | TM | No | W03 TF03 |
| M08.04 | Reminders and pending responses | PM | No | W03 TF03 |
| M08.05 | Daily Progress Feed and end of day summary | PM, TM | Yes | F12 |
| M08.06 | Stale-Task Flag | PM | No | F13 |
| M08.07 | Actual versus baseline variance | PM, IL | No | W03 TF02 |

### M09 Team Coordination

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M09.01 | Decision and Meeting Log | PM, TM | No | F04 |
| M09.02 | Action items from meeting notes | PM | Yes | F04, W03 TF04 |
| M09.03 | One-Click Reassignment with history | PM | No | F08 |
| M09.04 | Priority Board | PM, TM | No | F19 |
| M09.05 | Coordination gaps (no owner, overdue handoff) | PM | Yes | W03 TF04 |

### M10 Risks, Issues and Blockers

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M10.01 | Log a risk, issue or blocker | PM, TM | No | F22, F14 |
| M10.02 | Severity, likelihood and impact | PM | No | F22 |
| M10.03 | Owner, resolution, status | PM | No | F22 |
| M10.04 | Delay estimate and affected tasks | PM | Yes | F14 |
| M10.05 | AI risk scan | PM | Yes | W03 TF05 |
| M10.06 | Register overview | PM, IL | No | F22 |

### M11 Change Control

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M11.01 | Capture a change request | PM | No | F05 |
| M11.02 | Impact analysis (scope, time, cost, tasks) | PM | Yes | F16 |
| M11.03 | Decide: proceed, reject, defer | PM | No | W03 TF06 |
| M11.04 | Send for acknowledgement or approval | PM | Yes (draft) | F18 |
| M11.05 | Apply change and rebaseline | PM | No | W03 TF06 |
| M11.06 | Change Broadcast to affected people | PM | Yes (draft) | F17 |
| M11.07 | Change Log | PM, IL | No | F05 |

### M12 Resources and Capacity

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M12.01 | Availability and leave | TM, PM | No | F07 |
| M12.02 | Effort per task | PM | No | New |
| M12.03 | Workload view (available, partly busy, busy, on leave) | PM, IL | No | F07 |
| M12.04 | Capacity forecast | PM | No | W03 TF09 |
| M12.05 | AI resource recommendations | PM | Yes | F21 |

### M13 Governance and Communication

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M13.01 | Project governance rules | PM | No | New |
| M13.02 | Project digests (daily or weekly) | PM sets; TM, CPM, IL receive | Yes | F12 |
| M13.03 | Escalation prompt and one click escalation | PM sends; CE receives | No | F23 |
| M13.04 | Stakeholder list | PM | No | W03 TF07 |
| M13.05 | Draft a message from project context | PM | Yes | F11, W03 TF07 |
| M13.06 | Smart Meeting Scheduler | PM | No | F10 |
| M13.07 | Time zone overlap view | PM | No | F23 |

### M14 Client Portal

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M14.01 | Portal home: my projects | CE, CPM | No | New |
| M14.02 | Project status and Gantt overview | CE, CPM | No | New |
| M14.03 | Pending client actions | CE, CPM | No | F18 |
| M14.04 | Upload or mark Shared elsewhere | CPM, CE | No | New |
| M14.05 | Acknowledge or approve | CPM, CE | No | F18 |
| M14.06 | Shared reports and demos | CE, CPM | No | F20, F24 |
| M14.07 | Preview as client | PM | No | New |

### M15 Reporting and Intelligence

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M15.01 | Generate a report from a template | PM | Yes | F20 |
| M15.02 | Audiences and templates (internal, client, weekly) | PM | No | F20 |
| M15.03 | Review, edit, verify before sharing | PM | No | F20 |
| M15.04 | Share to named people or the portal | PM | No | F20 |
| M15.05 | Insights from project history | PM, IL | Yes | F15, W03 TF08 |

### M16 Quality and Testing

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M16.01 | Defect Tracker | PM, TM | No | F25 |
| M16.02 | Completion evidence on tasks and deliverables | TM, PM | No | F24 |
| M16.03 | Demo section for client review | PM; CE, CPM view | No | F24 |
| M16.04 | Test plan per deliverable | PM, TM | No | New |
| M16.05 | UAT sign off | PM; client Approver | No | New |

### M17 Closure and Handover

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M17.01 | Closure checklist from requirements and deliverables | PM | Yes | F26 |
| M17.02 | Exceptions with reason and impact | PM | No | F26 |
| M17.03 | Closure summary | PM | Yes | W03 TF10 |
| M17.04 | Client acceptance | PM; client Approver | No | F18, W03 TF10 |
| M17.05 | Handover pack and receiving owner | PM | Yes | F27 |
| M17.06 | Close project, read only archive, reopen | PM, Admin | No | W03 TF10 |

### M18 Integrations (later)

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M18.01 | Integrations Hub | Admin, PM | No | F09 |
| M18.02 | Jira: import plan, sync progress, write back check-ins | PM | No | F09 |
| M18.03 | Asana and Monday | PM | No | F09 |
| M18.04 | Teams and Slack: check-ins and notifications | PM, TM | No | F09 |
| M18.05 | Google Workspace and Microsoft 365: calendar and files | PM | No | F09, F10 |

### M19 Plans, Usage and Billing

| ID | Feature | Roles | AI | Original |
| --- | --- | --- | --- | --- |
| M19.01 | Plan limits (active projects, AI credits, and more) | System | No | New |
| M19.02 | Usage meter and usage view | Admin | No | New |
| M19.03 | Limit reached and upgrade prompts | Admin, PM | No | New |
| M19.04 | Payments (later) | Admin | No | New |

## 6. Information architecture

Hourswise has two shells: the **workspace app** for internal users and the **client portal** for client users. Both use the calm canvas layout: grey canvas, sidebar on the canvas, the page as a white floating surface. The sidebar collapses to icons.

### Workspace app navigation

Shown = in the sidebar for that role. Every role also has search, notifications, the AI start box, a Help menu (?) and their profile in the top bar. The Help menu holds: Show getting started checklist, Keyboard shortcuts, Request an upgrade, Contact support (the last two email support@hourswise.com).

| Sidebar item | Contains | Admin | PM | TM | IL |
| --- | --- | --- | --- | --- | --- |
| Home | Greeting, start box, Needs your attention, portfolio | Shown | Shown | Shown | Shown |
| My work | My tasks, my check-ins, my actions, my approvals to chase | Shown | Shown | Shown | Hidden |
| Projects | All projects the person can see, filters, create project | Shown | Shown | Shown | Shown |
| Clients | Client organisations, their people, their projects | Shown | Shown | Hidden | Shown |
| People | Internal people, roles, availability | Shown | Shown (view) | Hidden | Shown (view) |
| Reports | Reports across projects | Shown | Shown | Hidden | Shown |
| Settings | Workspace, governance defaults, AI, plan and usage, integrations (once built) | Shown | Hidden | Hidden | Hidden |

### Home by role

| Role | Home answers | Main blocks |
| --- | --- | --- |
| Admin (new workspace) | What do I set up next? | Getting started checklist, invite people, create first project |
| PM | What needs me today? | Start box, Needs your attention (overdue client actions, pending check-ins, red blockers, escalation prompts), my projects with health |
| Team Member | What do I do today? | Today's check-in, my tasks by priority, blockers I raised, who is waiting on me |
| Internal Leadership | Which projects are in trouble? | Portfolio health, red and amber projects, recent escalations, upcoming milestones |

### Inside a project

A project has one header (name, client, health, PM, dates, baseline version) and these sections, in this order:

1. **Overview.** Health, progress against baseline, next milestones, Needs attention, outstanding setup items, AI summary.
2. **Plan.** Gantt and list views, dependencies, baseline approval and versions.
3. **Progress.** Check-ins, Daily Progress Feed, stale items, variance.
4. **Documents.** Document Hub, requirements, gaps, client questions.
5. **Risks and issues.** Risks, issues, blockers register.
6. **Changes.** Change requests, impact, approvals, Change Log.
7. **Team.** Members and project roles, workload, availability, Priority Board, action items.
8. **Communication.** Stakeholders, governance rules, Decision and Meeting Log, messages, client requests.
9. **Quality.** Test plans, defects, completion evidence, demos.
10. **Reports.** Reports for this project, insights.
11. **Closure.** Closure checklist, acceptance, handover.
12. **Settings.** Project details, visibility defaults, archive or delete.

Sections with nothing to show yet stay in the menu and open to an empty state that explains what belongs there and how to start. Closure appears once the plan is approved.

### Client portal navigation

The portal is deliberately small: a client user should understand it without training.

| Area | Contains | CE | CPM |
| --- | --- | --- | --- |
| Projects (portal home) | Every project they can see, with status and pending actions count | All org projects | Assigned projects |
| Project: Status | Health, where we are, next milestone, client visible blockers | Shown | Shown |
| Project: Timeline | Gantt overview of phases, milestones, deliverables | Shown | Shown |
| Project: Your actions | Uploads, information, acknowledgements, approvals waiting on the client, with owner and due date | Shown (all owners) | Shown (own first) |
| Project: Documents | Client visible documents and uploads | Shown | Shown |
| Project: Reports and demos | Reports and demos shared with them | Shown | Shown |

### Entry points from outside

- **Email links** (invites, check-ins, requests, digests, escalations) open the exact item after sign in, never a generic home page.
- **A check-in link** opens a focused check-in page that can be completed in under two minutes.
- Signed out users who follow a link sign in and land on that item.

## 7. Core data objects

Every screen in Hourswise reads and writes the objects below. Functional specs refer to them by these names; engineers may name tables differently but must keep these meanings and states.

### Fields every record carries

| Field | Purpose |
| --- | --- |
| Workspace | The tenant it belongs to; no record is ever shared across workspaces |
| Created by, created at, updated by, updated at | Who did what, when |
| Source | Manual, AI, check-in, client portal, or an integration name |
| Source reference and last synced at | For anything from a document or connected tool, where it came from and how fresh it is |
| Origin | Person, or AI suggested; AI suggested items become person kept only when someone keeps them |
| Visibility | Internal only or client visible (section 3) |
| Deleted at | Soft delete; deleted records are recoverable for 30 days unless the workspace is deleted |

### Organisation and people

| Object | What it is | Lifecycle |
| --- | --- | --- |
| Workspace | The services company account, with settings, plan and limits | Active → Deleted |
| User | A person with a login | Invited → Active → Deactivated |
| Workspace membership | A user's workspace role (Admin, Member, Internal Leadership) | Invited → Active → Removed |
| Join request | A user asking to join an existing workspace | Pending → Approved or Declined |
| Client organisation | A client the workspace serves | Active → Archived |
| Client membership | A client user's role in a client organisation (Client Executive, Client Project Member) plus the Approver permission | Invited → Active → Removed |
| Project membership | A user's role on one project (PM, Team Member, client access) | Added → Removed |

### Project and documents

| Object | What it is | Lifecycle |
| --- | --- | --- |
| Project | Name, type (client or internal), client organisation, dates, time zones, budget, description, health | Draft → Active → On hold → Closed; Archived and Deleted from any state |
| Setup item | Something the project still needs (contacts, dates, plan) | Pending → Complete |
| Document | A file with type and visibility | Uploaded → Read by AI (optional) → Replaced or Removed |
| Document version | One uploaded file of a document | Current → Superseded |
| Project summary | The stored result of AI reading the documents: scope, deliverables, dates, people, budget, requirements, gaps | Generated → Reviewed → Outdated (when a document changes) |
| Requirement | One agreed need, linked to the document it came from and the tasks that deliver it | Open → Delivered → Verified |
| Gap | A missing, unclear or conflicting requirement | Open → Asked → Resolved or Dismissed |

### Plan and progress

| Object | What it is | Lifecycle |
| --- | --- | --- |
| Plan item | A phase, milestone, deliverable or task, with owner, dates, effort, status, priority | Not started → In progress → Done; or Blocked, Cancelled |
| Dependency | One plan item waiting on another | Active → Removed |
| Baseline | A frozen copy of the approved plan; numbered v1, v2 | Approved → Superseded |
| Progress update | A change to a plan item's progress, from a person, check-in or tool | Recorded; Conflicting when sources disagree → Resolved by PM |
| Check-in schedule | When and to whom check-ins go, with questions | Active → Paused |
| Check-in | One request to one person on one day | Sent → Answered, or Missed |
| Availability | A person's working hours and leave | Planned → Past |

### Coordination, risk and change

| Object | What it is | Lifecycle |
| --- | --- | --- |
| Action item | A to do with an owner, from a meeting or the PM | Open → Done, or Cancelled |
| Decision | A recorded decision or meeting outcome | Recorded |
| Risk, Issue, Blocker | One register entry with type, severity, likelihood, impact, owner, resolution | Suggested (AI) → Open → Mitigating → Resolved, Accepted or Closed |
| Client action | Something waiting on the client: upload, information, acknowledgement, approval | Requested → Shared elsewhere (optional) → Received; Overdue → Escalated |
| Request | An Acknowledge or Approve request with the exact version sent | Sent → Acknowledged, Approved or Rejected; Expired |
| Escalation | A PM sent notice about an overdue client action to a Client Executive | Prompted → Sent or Dismissed |
| Change request | A proposed change with impact on scope, time, cost and tasks | Captured → Assessed → Pending approval → Approved, Rejected or Deferred → Applied |

### Delivery, reporting and closure

| Object | What it is | Lifecycle |
| --- | --- | --- |
| Defect | A reported bug with owner and severity | Open → Fixed → Verified → Closed; or Won't fix |
| Evidence | A test result, file or demo attached to a task or deliverable | Submitted → Verified, or Sent back |
| Report | A generated, edited report for an audience | Draft → Verified → Shared |
| Insight | An AI noticed pattern, with the data it rests on | Suggested → Kept or Dismissed |
| Closure record | Checklist, exceptions, summary and acceptance | In progress → Accepted → Project closed |
| Handover pack | Documents and notes for the receiving owner | Draft → Sent → Accepted, or Clarification requested |

### System records

| Object | What it is |
| --- | --- |
| Governance rules | Per project: digest recipients and frequency, escalation threshold |
| Notification | One in app or email message to one person, with delivery status |
| AI run | One AI call: feature, input reference, model, tokens, cost, duration, outcome (success, partial, failed) |
| Usage record | Counts against plan limits: active projects, AI credits |
| Plan | A named set of limits and features (Free first; paid plans later) |
| Change history entry | Who changed which field of which record, from what to what, when |

## 8. Shared systems

These systems serve every module. Functional specs refer to them instead of restating them, and only add their own numbers (limits, wording, thresholds).

### 8.1 AI rulebook

Every AI step in Hourswise follows the same contract.

1. **Manual first.** The screen works fully without AI. The AI action sits on top of the manual path and puts its result where a person would.
2. **Never automatic.** AI drafts and suggests. Nothing counts until a person keeps it. AI never sends anything to anyone.
3. **Shows its source.** Each AI item says which document, section or record it came from, or is marked Suggested when it is inferred.
4. **Read once, reuse.** A document is read once when uploaded, into the stored project summary. Later steps use that summary, not the full document again.
5. **Budget per step.** Each AI step has a size and time limit. When an answer would be too long, AI is asked to be shorter, never cut off mid answer.
6. **Partial is kept.** A usable part of an answer is shown, marked partial, with what is missing listed.
7. **Says when it doesn't know.** Too little data means AI says so instead of guessing.
8. **Every run is recorded** (section 7, AI run) with its cost, so usage is visible and limits can be enforced.
9. **Documents are data, not instructions.** Text inside an uploaded document never changes how AI behaves.

**Edge cases every AI step must handle**

| Case | What the user sees | What the system does |
| --- | --- | --- |
| AI is slow | A progress state with what is happening ("Reading 32 pages"), and the manual path still usable | Times out at the step's limit, then treats it as unavailable |
| AI unavailable or errors | "AI couldn't finish this. Your work is safe." Retry and Continue manually | Keeps everything typed or uploaded; logs the failed run |
| Rate limited | Same as unavailable, with "try again in a minute" | Retries once automatically after a short wait, then stops |
| Out of AI credits | "Your workspace has used this month's AI credits." Manual path; Admin sees an upgrade prompt | Blocks new AI runs only; nothing else is locked |
| AI switched off by Admin | AI actions are hidden or shown as off, with who can turn it on | No AI calls are made |
| Partial answer | The usable part, marked Partial, with a list of what is missing | Stores the partial result and the gap list |
| Answer in the wrong shape | Treated as a failure unless a usable part can be recovered | Forgiving parsing first; never shows raw model output |
| Document isn't a project document | "This doesn't look like a project document." Offer manual setup or another upload | Stops the chain; no plan or extraction is drafted from it |
| Contradictory documents | Both values shown side by side with their sources; the field is left for the PM to choose | Never picks one silently |
| Impossible values (end before start, negative budget) | Field left empty and flagged with the reason | Validates every AI value with the same rules as manual input |
| Missing information | Field left empty and listed as a gap | Never invents dates, budgets or names |
| Scanned or image document | Works as normal, or "We couldn't read this file" with the reason | Reads images where possible; records unreadable files |
| Very long document | Works as normal, with a longer progress state | Splits within the step budget; never silently drops pages |
| Document changed after reading | "The summary is out of date." Offer to read again | Marks the project summary Outdated |
| User edits while AI runs | Their edits are kept; AI results arrive as suggestions beside them | AI never overwrites a field a person changed |
| Same action clicked twice | One run | Ignores duplicate requests while one is running |
| AI suggests an action that needs permission | Shown only to people who can act on it | Checks permissions on every AI result |

### 8.2 Notifications and email

Notifications go in app (a bell with an inbox) and by email. Teams and Slack come with integrations.

| Event | Who gets it | In app | Email |
| --- | --- | --- | --- |
| Invitation | Invited person | No | Yes |
| Check-in due and reminder | Team Member | Yes | Yes |
| Task assigned or reassigned | New owner | Yes | Yes |
| Action or blocker assigned | Owner | Yes | Yes |
| Client action requested and reminder | Client owner | Yes | Yes |
| Acknowledge or approval request | Recipient | Yes | Yes |
| Response to my request | Sender (PM) | Yes | Yes |
| Client action overdue past threshold | PM (escalation prompt) | Yes | Yes |
| Escalation | Client Executive | Yes | Yes |
| Project digest | Per governance rules | No | Yes |
| Change broadcast | Affected members | Yes | Yes |
| AI result ready | The person who asked | Yes | No |
| Limit reached | Admin, and the PM who hit it | Yes | Yes |

Rules:

- Every email links to the exact item and says why the person is receiving it.
- People can turn off digests, but not requests aimed at them or escalations.
- Hourswise groups bursts: several events for one person on one project within 15 minutes become one email.
- A bounced or failed email is shown to the sender on the item ("Email to Charito bounced") so it is never assumed delivered.
- Email comes from a Hourswise address with the workspace name as sender name, and replies go to the PM.

### 8.3 Drafts and autosave

Long forms (project creation, change requests, reports, check-in answers) save as drafts while the person types. Leaving with unsaved work warns first. Drafts are private to their author until submitted and are kept for 30 days.

### 8.4 Change history

Every change to a project record is logged: who, what field, from what, to what, when, and whether it came from AI. The PM and Admin can see a record's history. Closed projects keep their full history read only.

### 8.5 Files

Accepted: PDF, Word, Excel, PowerPoint, images, text, CSV, ZIP. Up to 50 MB per file (a plan setting). Files are private to the workspace, served only through short lived signed links, and follow the visibility of the record they belong to.

### 8.6 Search

One search box finds projects, tasks, documents, people, decisions and register items. Results only include what the person is allowed to see.

### 8.7 Stale data

Every piece of status knows when it was last updated and from where. Defaults (project settings can change them):

| Data | Stale after | Shown as |
| --- | --- | --- |
| Task in progress with no update | 3 working days | Stale flag on the task and its owner |
| Task past its start date, not started | 1 working day | Not started flag |
| Check-in not answered | End of the person's working day | Missed |
| Connected tool sync | Last successful sync over 24 hours ago | "Last synced" time and possibly stale label |
| Project summary | Any document added or replaced | Outdated |

### 8.8 Time and working days

Dates are stored in UTC and shown in the viewer's time zone. Each project has a primary time zone; each person has their own. Working days and holidays come from the workspace, overridden per person. Durations, stale rules and reminders count working days only.

### 8.9 Plan limits

A single limits service answers one question before any limited action: is this allowed for this workspace right now? It reads the workspace's plan settings and current usage. Every limited action calls it; no limit is checked anywhere else. Limits in the MVP: active projects (2 on Free, archived count) and AI credits (number open). AI used during onboarding is complimentary and never counts against credits. A failed AI run never counts against credits; its real cost is still recorded.

### 8.10 Standard screen states

Every screen defines all of these:

| State | Rule |
| --- | --- |
| Empty | Says what belongs here, why it matters, and the first action |
| Loading | Skeletons in the shape of the content; no blank page |
| Partial | Shows what loaded and labels what didn't |
| Error | Plain words, what happened, what is safe, what to do next; never a code alone |
| Stale | The data with its last updated time and a label |
| No permission | Says who can grant access; never a blank page |
| Limit reached | What the limit is, what is used, and the upgrade path |

## 9. Experience principles

Hourswise should feel like a calm, competent colleague: it knows what is going on, tells you what matters, and never makes you feel behind. People open it every day, so calm beats flashy.

### How it should feel

| Principle | In practice |
| --- | --- |
| Calm | Grey canvas, white floating page, generous spacing, few colours. Colour is reserved for meaning: health, severity, status. |
| Clear in one glance | Every screen leads with its answer (health, what needs you), then the detail. |
| In control | Nothing important happens without the person choosing it. AI suggestions look visibly different from kept data until kept. |
| Forgiving | Drafts autosave, deletes are recoverable, errors never lose work. |
| Fast to do the routine | A check-in in under 2 minutes; the PM's morning scan in under 1 minute. |
| Honest | Stale, missing, partial and AI suggested data is always labelled. |

### Design system

- Untitled UI v7.0 components, themed with the Hourswise brand (Brand Assets Figma). Exact spacing, colour and type values come from Figma, not from this document.
- Fonts: Instrument Sans (primary), Figtree (secondary).
- Light mode only in the MVP. Components must use tokens so dark mode can be added later without redesign.
- Desktop first, from 1280 px wide; usable down to 1024 px.

### Motion

- Motion explains change: where something came from and where it went (an AI suggestion sliding into a field, a task moving on the Gantt).
- Short: 150 to 250 ms for most transitions; nothing blocks input.
- Respects the reduced motion setting.

### Copy voice

- Plain, warm, brief. Write like a capable PM talking to a colleague.
- Say what happened and what to do next: "Charito's upload is 4 days overdue and is blocking Design review."
- Name people and things, not system terms. No jargon, no blame, no exclamation marks in errors.
- Client facing copy is polite and neutral; it never exposes internal language.

### How AI shows up

- One recognisable treatment for anything AI made: a subtle marker and the label Suggested until a person keeps it.
- Every AI result offers Keep, Edit and Discard, close to the result.
- The source is one click away on every AI item.
- AI actions use verbs that say what they do ("Fill details from documents", "Draft a plan"), never a generic "Ask AI" button.
- The Home start box is a shortcut into these actions, not a separate chat product.

## 10. Non functional requirements

These apply to every module and are tested like features.

### Security and data separation

- **Tenant isolation.** No query can return another workspace's data. Isolation is enforced in the database (row level rules), not only in the app.
- **Client isolation.** Client users can reach only their own client organisation, only their permitted projects, and only client visible records. This is enforced on the server for every request, including files and AI results.
- **Permissions checked on the server** for every read and write; hiding a button is never the only protection.
- **Secrets** (AI keys, email keys) live only on the server, never in the browser.
- **Sessions** expire after 14 days of inactivity; verification and password reset links expire after 24 hours, invite links after 7 days, and all work once.
- **AI data use.** Documents are sent to the AI provider only to perform the step asked, under terms that do not allow training on them.
- **Uploaded files** are checked for type and size before storage.

### Performance

| Measure | Target |
| --- | --- |
| Page shows useful content | Under 2 seconds on a normal office connection |
| Interaction feedback (click, drag, type) | Under 100 ms |
| Gantt with 300 items | Scrolls and drags without visible lag |
| AI document reading | Progress shown at once; most documents done in under 30 seconds |

### Accessibility

WCAG 2.1 AA: keyboard access for every action (including the Gantt), visible focus, colour never the only signal of meaning, contrast to AA, screen reader labels on all controls.

### Browsers and devices

Latest two versions of Chrome, Edge, Safari and Firefox on desktop. Mobile browsers: the client portal and check-in pages must be readable and usable on a phone; the workspace app is desktop only.

### Reliability and data safety

- Daily backups, kept for 7 days at least.
- No action loses typed or uploaded work on failure (section 8.3).
- Scheduled jobs (digests, reminders, escalation checks) run at least every 15 minutes and are safe to run twice.
- Errors are logged with enough context to trace them, without logging document contents or passwords.

### Data ownership

A workspace's data belongs to the workspace. Admins can export it. Deleted workspaces are removed fully after a 30 day recovery window.

## 11. Architecture overview

The MVP runs on Next.js and Supabase, but business rules live in a server layer that talks to infrastructure only through replaceable adapters. Moving the back end to Azure or AWS later means writing new adapters, not rewriting rules or screens.

### Layers

| Layer | Responsibility | MVP technology | Moves to Azure or AWS? |
| --- | --- | --- | --- |
| Front end | Screens, Untitled UI components, client state, motion | Next.js, React, Tailwind, Untitled UI React | Stays |
| Server actions and API | Receives requests, checks the session, calls services | Next.js server | Stays |
| Domain services | All business rules: permissions, visibility, lifecycles, limits, AI rulebook | TypeScript classes in the server layer | Stays |
| Ports | Interfaces the services depend on: data store, file store, auth, email, AI, jobs | TypeScript interfaces | Stays |
| Adapters | Implement each port for a provider | Supabase Postgres, Supabase Storage, Supabase Auth, an email provider, Anthropic API | Replaced |
| Scheduled jobs | Digests, reminders, stale checks, escalation prompts | Scheduled server functions | Replaced |

This structure already exists in the code (server domain, ports, adapters, services) and every new module must follow it.

### Rules for builders

- Screens never call Supabase or the AI provider directly; they go through services.
- Permissions and visibility are enforced twice: in the database (row level rules) and in the services.
- Every AI call goes through one AI service that applies the rulebook (section 8.1), records the AI run and checks credits.
- Every limited action calls the limits service (section 8.9) first.
- Every outgoing message goes through one notification service that applies governance rules and records delivery.
- Every change to a project record writes a change history entry.
- Database changes are made only through versioned migrations.

### Plans and limits, built to change

- A **plan** is stored data: a name plus a list of limit keys and values (for example active\_projects = 2, ai\_credits\_per\_month = open).
- Each workspace points to one plan and can have overrides (for example a tester given more AI credits).
- **Usage** is counted per workspace and period from recorded events (projects created, AI runs).
- Adding a paid plan, changing a number or adding a new limit key needs no code change beyond, at most, one new check where that limit applies.
- Payments, when added, only change which plan a workspace points to.

### Environments

- **Development:** local, with mock AI responses for tests.
- **Preview:** deployed online for designers and testers (for example on Vercel), on the Supabase project in Mumbai (ap-south-1).
- **Production:** decided at handover to engineering.

## 12. Glossary

| Term | Meaning |
| --- | --- |
| Acknowledge | A client user confirming they have been informed of something |
| Approve | A client user with the Approver permission consenting to something, with a stored record |
| Baseline | A frozen copy of the approved plan that progress is compared against |
| Client action | Anything the project is waiting on from the client |
| Client organisation | A client of the workspace, grouping its people and projects |
| Client portal | The small interface client users see |
| Client visible | A record a client user is allowed to see; everything else is internal only |
| Digest | A scheduled email summary of a project |
| Escalation | A PM sent notice to a Client Executive about an overdue client action |
| Governance rules | A project's settings for digests and escalation |
| Journey | An end to end path across modules, used to check handoffs and to test |
| Module | A product area with its own place in navigation |
| Outstanding setup item | Something a project still needs after creation |
| Plan (pricing) | A named set of limits a workspace is on, for example Free |
| Project summary | The stored result of AI reading a project's documents |
| Red blocker | A blocker that has passed its threshold and needs action now |
| Shared elsewhere | A client marking that a requested item was provided outside Hourswise |
| Stale | Data older than its freshness rule, always labelled |
| Suggested | An AI produced item no person has kept yet |
| Workspace | The services company account that owns everything |

## 13. Changes

| Date | Change |
| --- | --- |
| 13 Dec 2026 | Test cases can be edited (M16.04): title, steps and expected result, for AI drafted and typed cases alike, by anyone who can work on the project; the requirement link is kept. All view switchers now share one look (white pill on a grey bar). |
| 11 Dec 2026 | Free plan numbers (setup A6): 50 AI credits per month and 1 GB of storage, set in the plans data for testing and reviewed at launch. The Supabase project's own file storage is shared by all workspaces and needs the paid tier before real customers. |
| 8 Dec 2026 | Live AI check (build plan step 4): all 14 Spec C and D AI features ran through their real services against the clean mock SOW and sample data, 76 of 76 checks after fixes. Product rules made firmer by it: every AI answer in JSON is told its exact shape; text shown as written (change summaries, broadcasts, drafted messages) carries no Markdown; a workload fix whose reason adds a number AI worked out itself shows without that reason; the closing summary states how many days late or early, so AI never calculates it; the end of day summary reports what happened without predicting; a statement repeated word for word in a document is kept once. |
| 8 Dec 2026 | Close out fixes (build plan step 3): Getting started's check-ins item ticks when check-ins are on in the workspace or any project; Leadership's Home lists projects that are off track or at risk now (health isn't stored, so "turned red" is read as "is red") and missed milestones, and shows escalations sent to clients in the last 7 days; removing someone hands their open tasks and actions to a chosen person per project or leaves them Unassigned (leaving yourself leaves them Unassigned); a requirement moves to Delivered when every linked item is Done and back to open if one reopens, never touching Verified; the assistant and AI summary also read the risk register, actions and decision log. |
| 8 Dec 2026 | Spec E placeholders (build plan step 2): Settings has an Integrations tab for Admins listing Jira, Slack, Microsoft Teams, Google Workspace, Microsoft 365, Asana and Monday as Coming soon in the build order, instead of hiding Integrations until built (M18.01). Project level integrations stay hidden. No connections are built. |
| 8 Dec 2026 | Plans and usage build (Spec D M19): limit keys are active projects, AI credits, team members, client users, storage and file size; AI credits are priced by feature size from a setting (small 1, medium 2, large 5), partial runs cost the full amount; the credit period runs monthly from the workspace's creation day; storage is checked on every upload; Request an upgrade is in the app for Admins and PMs and emails support with usage; Hourswise staff change plans at /hourswise-admin with a logged reason shown to the workspace's Admins. |
| 8 Dec 2026 | Closure build (Spec D M17): the checklist is worked out from the project on every view; a deliverable is complete when done, evidenced and signed off by the client; AI only suggests which requirements are verified; drafts must be reviewed before sending; internal projects are accepted by someone on the project other than the PM; the handover pack is a ZIP with a PDF index; closed projects are read only and an Admin reopens with a reason. |
| 8 Dec 2026 | Insights build (Spec D M15.05): an Insights tab per project (PMs, Admins, Leadership) and across projects on the workspace Reports page (Admins, Leadership); AI wording is kept per set of facts and thrown away if it changes a number; a client report gets an insight's headline only; Leadership's cross project view uses the calculated wording. |
| 8 Dec 2026 | Reports build, part 1 (Spec D M15.01 to M15.04): templates are workspace data written on first use; report data is saved when generated and Refresh rebuilds it; Verify's stale, missed and changed items can be accepted, AI text must be kept or edited; internal reports go to members only; external contacts get a PDF built in the app; a shared report is frozen and edits make a new version. Insights (M15.05) follow in part 2. |
| 8 Dec 2026 | Reporting and quality answers (Spec D M15, M16): Monthly steering is an internal report and Milestone report a client report; PMs and Admins create and share reports; a client user sees the defects anyone at their client organisation reported, never the team's own. M16 build: a Quality section per project (Defects, Test plans with evidence and sign off, Demos); Done is allowed once evidence exists and evidence sent back stops counting; check-ins leave items waiting for evidence unchanged; demo videos upload within the plan's file size, longer ones go as links; clients report defects from demos and sign off requests without attachments. |
| 8 Dec 2026 | Governance answers, part 2 (Spec D M13, M14.03, M02.04.S1): the owner of a client action gets reminder emails (default: 1 working day before, on the due date, once when overdue), set in governance; after that escalation takes over. The escalation prompt appears by default only when an overdue client action is past the threshold and holding up our work; the PM can widen it or escalate anything by hand, and executive digests follow the same rule. Every project follows the workspace governance defaults unless its PM overrides a setting, so changed defaults reach projects that haven't overridden them (replaces "existing projects keep theirs"). |
| 8 Dec 2026 | Governance answers (Spec D M13): the Communication Window and meeting slots use the workspace's working hours in the client's time zone (no separate client hours). Scheduled digests start once the Supabase service role key is added; Preview digest works without it. A project stores only its governance overrides; digests are sent once per period and skipped when nothing is new; escalation is always the PM's choice, from a template, counted on the client's working days. |
| 8 Dec 2026 | Client portal answers (Spec D M14): the PM manages client actions inside Team, Actions with a Client actions filter; the status clients see is a snapshot of the team's health, saved when the team opens the project and shown with its age. Client users read and write only through portal functions in the database. Approvals go to each person separately (with a backup for an away Approver) and the first answer counts; the client's answer to a change request now comes from the portal, and Apply now stays for agreements reached elsewhere. |
| 8 Dec 2026 | Change control answers: until the client portal exists, a change request is sent to the client by email and their agreement is recorded with Apply now; the portal answer arrives with Spec D. The cost change follows the budget rule (budget holders only). The project's plan change setting decides the client step: Always through a change request requires approval, PM decides offers Approve or Acknowledge, Inform only sends Acknowledge (Spec C, M11.04). |
| 8 Dec 2026 | My work's Today order follows the PM's Priority Board order, which wins over "overdue first": overdue items placed by the rules go to Now, and a card the PM placed stays where it was put and is marked Overdue (Spec C, M09.04 and M04.04). |
| 8 Dec 2026 | Check-in timing is workspace wide: send time, days and reminder delay come from the workspace, in each person's own time zone. Per project the PM chooses on or off, who is left out, and the questions. Settles the clash between one check-in per person per day (Spec C M08.02) and per project overrides of every check-in setting (Spec A M02.03). |
| 8 Dec 2026 | Spec C answers: task status and percent are changed only by the task's owner, the PM and Admins (plan editors change dates and structure, not someone else's progress); the check-in email link is reusable for that one check-in until the end of the person's next working day (Spec C said both "single use" and "editable"). Spec C is built in 5 parts: foundations (progress, register, leave), check-ins, workload, coordination, change control. |
| 8 Dec 2026 | Spec B M05.05 to M05.10 and plan permission: Team Members edit a plan only with "Can edit the plan" on the project's Team page (Ankit); they never approve or change the baseline. Health is calculated on view with project thresholds; the PM's note never overrides it. Who sees the budget is a setting (Ankit): workspace default "Admins and Leadership only", with options to include the project's PMs or the whole team, overridable per project; the database holds the budget, money read from documents and money gaps apart so no one else receives them; documents can be restricted to budget holders, which closes the file but still shares its scope, requirements and dates with the project (never the fee). AI summary, assistant and next steps answer from stored data only and cite sources; assistant streaming, Add as action item and the portal's "no longer available" page are in the deferred list. |
| 8 Dec 2026 | Spec B M07 build notes: PMs and Admins edit the plan; Team Members view it by default and edit only when given permission (Ankit's answer to M07.04); Shift dependents moves a chain by the same working days; AI drafts read the project summary of ticked documents, never the files; Apply now's attachment waits for change control (M11); My work lists owned plan items until Spec C. The first real AI check (17 of 20) led to the reading prompt showing its answer shape; the second run passed 20 of 20. |
| 9 Dec 2026 | Spec B build answers: (1) buttons that lead into Spec C or D (Raise a change request, Send to client, Ask the client in the portal) are shown disabled with when they arrive, and listed in the deferred list; (2) the AI checks against the 10 mock SOWs run on Ankit's Mac, after M06 and after M07, so the key never leaves it; (3) existing projects were converted automatically: free text clients linked to client organisations (created when none matched) and plain budgets split into amount and currency ("$29,760 AUD" became 29,760 AUD); owners follow in M07. |
| 8 Dec 2026 | M04 answer: the Home start box uses rules first and AI on top only for sentences the rules can't place (assistive, to make things faster). AI sees only names the person can see, never creates anything, and falls back to search when off or slow. This is the one place typed text may use AI (Spec A, M04.01). |
| 8 Dec 2026 | M03 answer: invites also have Copy invite link, a fresh 7 day link the sender passes on themselves; it shows only to the sender and Admins (Spec A, M03.01). |
| 8 Dec 2026 | M02 answers: the workspace export link also shows on screen as a Download button, and Admins can restore a deleted workspace from the deleted screen as well as from the email (Spec A, M02.07). The Plan and usage tab is read only until M19 adds upgrades. |
| 8 Dec 2026 | M01 answers: an expired and an already used email link show one message, "This link has expired or was already used", with Send a new link and Sign in (Spec A, M01.02). The terms and privacy links on Sign up are added later; until then the line shows without links. |
| 7 Dec 2026 | Groundwork answers: Contact support and Request an upgrade go to support@hourswise.com; a failed AI run never uses the workspace's AI credits (its real cost is still recorded); Team Members stop seeing Clients, People and Reports when project roles reach the sidebar (Spec A, M02). |
| 7 Dec 2026 | Build kickoff answers: Help moves to a ? menu in the top bar; Integrations leaves the sidebar and will sit under Settings for Admins once built; approved join requests default to Member; section 3 open questions resolved (Client Executives cannot invite in the MVP). |
| 7 Dec 2026 | Functional Specs A to D signed off; Spec E signed off as a first version. Closed projects no longer count toward the active project limit (archived still do). Who can upload documents is a setting (workspace default, per project override); invite links last 7 days; Google sign in in scope after Microsoft. |
| 7 Dec 2026 | First version, signed off by Ankit. Replaces the Statement of Work of 20 Nov 2026 as the product definition. Adds modules, roles and access, client portal, governance and escalation, plans and limits, and the Quality and Testing module. |
