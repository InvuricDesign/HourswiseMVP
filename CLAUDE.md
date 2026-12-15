# Hourswise MVP

Hourswise helps project managers run projects. It sits **alongside** Jira, Asana, Monday, Teams, Slack and Google; it does not replace them.

## Source of truth: docs/spec

The signed off specification (7 December 2026) is in `docs/spec/`: README, Product Definition, and Functional Specs A to E. It replaces the SOW of 20 November 2026, which is history only. Never build from the SOW.

- Build one module at a time, in order: Spec A (M01 to M04), then B, C, D. Spec E (integrations) last, after it is detailed further.
- A story is done only when every acceptance criterion passes. Each story gets tests; AI stories also run against the mock SOWs (`test-fixtures/mock-sows`, `npm run ai-check`).
- Architecture follows Product Definition section 11: services, ports, adapters; one limits service, one AI service, one notification service; change history on every project record change.
- If the spec is unclear, contradicts itself, or clashes with existing code: ask Ankit, never guess.
- Any decision change goes into the matching spec file and is logged in Product Definition section 13 (the editable originals are Claude Docs linked from the Project's "Hourswise Spec Set Index").
- After each module, show Ankit what was built in plain language before moving on.

This MVP is tested with 5 to 6 users, then handed to engineering. The frontend is meant to be kept; the backend (Supabase today) may move to Azure or AWS.

## Product rules (from the SOW, apply everywhere)

1. **Connected tools are the source of truth** for their own records. Keep source references and last updated timestamps. Never present missing or stale data as current: label it (`DataFreshness`).
2. **AI is assistive.** AI drafts, summarizes, detects and recommends; the PM reviews and decides. Every AI step needs a review step, a defined behaviour when AI is unavailable, and a manual route to the same outcome (`AIUnavailableNotice`).
3. **Reporting is not intelligence.** Insights only go into a report when the PM chooses to include them.
4. **No dead ends.** Every failure shows a plain message and a retry, without losing what the user entered.
5. Every screen has designed empty, loading, error and AI unavailable states.

## Architecture

```
src/
  app/                 routes (Next.js App Router)
    (auth)/            signed out pages: sign up, log in, verify email, forgot and reset password, invite/[token] (Spec A M01.01 to M01.06)
    (onboarding)/      /welcome: owner welcome, company setup in two steps, join request status (M01.07 to M01.09)
    (portal)/          /portal: client portal (Spec D M14): home, projects/[id]?tab=status|timeline|actions|documents|reports|changes, settings (away and backup)
    client-preview/    /client-preview/[id]?as=: Preview as client for the PM (M14.07), read only
    digests/           /digests/unsubscribe/[token]: unsubscribe from digests from the email link (M13.02), no sign in
    start/             routes a person after sign in or verification: Welcome, last workspace Home, or portal
    (app)/             signed in area, wrapped in AppShell: home, my-work, projects, clients, people, reports, settings (Admin only, Spec A M02)
    hourswise-admin/   Hourswise staff only: workspace plans and overrides (Spec D M19.01.S2)
    workspace-deleted/ /workspace-deleted/[id]: locked workspace screen, Restore for Admins within 30 days (M02.07.S2)
                       M03 pages inside (app): people, clients, clients/[id], projects/[id]/team, leave-workspace
                       M04: (app)/home is HomeScreen by role (admin, pm, member, leadership); getting started, needs your attention, portfolio
                       M05 (Spec B part 1): projects (list with Active, Drafts, Archived tabs), projects/new (start, limit screen),
                       projects/new/[draftId]?step=client|details|documents|people|review (steps, autosaved to a draft)
                       M06: projects/[id]/documents?tab=files|summary|requirements|gaps and projects/[id]/documents/[docId] (preview, versions, What changed)
                       M05 part 4: projects/[id] overview (health, progress, milestones, next steps, AI summary), projects/[id]/edit is Project settings
                       (details with the date decision, health rules, archive and delete), projects/unavailable (deleted project link)
                       M07: projects/[id]/plan (Gantt and List, ?item= opens an item), projects/[id]/plan/baselines; my-work lists owned plan items
    api/jobs/run/      scheduled jobs (grouped email today), protected by JOBS_SECRET; instrumentation.ts calls it every 2 min in dev
    auth/              email link and sign in callback, /auth/oauth/[provider] starts Microsoft or Google
    dev/               design review gallery, development only (/dev/shell, /dev/onboarding)
  components/
    base/ application/ foundations/ shared-assets/   Untitled UI React
    hourswise/         Hourswise components: shell, logo, states, forms, auth, onboarding, projects, settings (one file per tab group, settings-kit for save bars and the unsaved changes guard),
                       people (people-kit: Sheet dialog, Select, Pill, PersonCell, CopyLink), clients
  lib/                 code shared by browser and server (validation rules, form state, countries, time zones: always use time-zones.ts, browsers report old names like Asia/Calcutta)
  server/              ALL backend access lives here (object oriented)
    ports.ts           interfaces: AuthGateway, CompanyRepository, ProjectRepository, PlanRepository, DocumentStorage, AIProvider,
                       AIRunRepository, LimitsRepository, NotificationRepository, EmailSender, ChangeHistoryRepository, JobsRepository,
                       LogoStorage, WorkspaceExportStore, PeopleRepository, ClientRepository, HomeRepository, ReadingRepository, DocumentRepository, PortalRepository
    domain/            entities and value objects with their rules (Project, WorkspaceSettings, WorkspaceConfig, PlanGraph, WorkCalendar
                       with holidays, limits and credits). WorkspaceConfig is every workspace default in companies.settings; missing or
                       invalid values fall back to the spec defaults; projects inherit them unless they override
    services/          business logic, depend only on ports. Feature services: Auth, Workspace, WorkspaceAdmin (Settings), People (invites, roles, teams),
                       Client, Home, Project, Plan, Document, Reading, DocumentReader, Risk, Progress, Availability, CheckIn (+ CheckInJobs), Workload, Variance, Coordination, Change, RiskScan, Portal, Governance (+ DigestJobs).
                       Shared services (Product Definition 11), one of each: AIService (every AI call), LimitsService
                       (every limit check), NotificationService (bell and email), ChangeHistoryService, JobRunner
    adapters/supabase/ Supabase implementations of the ports
    adapters/anthropic/ Claude implementation of AIProvider
    adapters/web/      reads public websites for Fill from website (private and local addresses refused)
    adapters/memory/   email queue fallback when there is no service role key (sends at once, keeps nothing); plan store for tests and the AI check
    adapters/email/    Resend sender (RESEND_API_KEY) and a log sender for development (emails recorded as "logged")
    container.ts       composition root: the one place implementations are chosen (per request)
    session.ts         requireWorkspace / requireVerifiedUser helpers for pages and actions
  proxy.ts             session refresh and route guard
supabase/migrations/   SQL schema, applied to the Supabase project in order
```

**The backend boundary is the most important rule in this repo.**
- Only `src/server/adapters/**` may import `@supabase/*` or `@anthropic-ai/sdk`.
- Pages and server actions get services from `services()` (or `requireWorkspace()`), never a database client.
- Services depend on the interfaces in `ports.ts`, never on adapters. To move off Supabase, write new adapters and swap them in `container.ts`.
- Services and repositories return `Result<T>` (`src/server/result.ts`) with a user safe message, never throw to the UI.
- Every AI call goes through `AIService` (`askText` / `askJSON` with a context: workspace, user, feature, input). It checks the workspace AI switch and credits, ignores a duplicate run while one is in progress, records every run in `ai_runs` with its credits, and never throws. `askJSON` tells the model the schema's exact shape (`jsonShape` in the Claude adapter). AI wording is checked in code: `strayNumbers` and `plainText` (domain/grounding.ts) catch numbers AI wasn't given and Markdown in text shown as written. Services never call `AIProvider` directly. Only uploaded documents trigger AI in project creation; typed text never does there. The Home start box understands typed
  requests with rules first (`understandStart` in `domain/home.ts`); only sentences they can't place go to AI (`needsAi`,
  `HomeService.understand`, feature `home_start_box`), and AI answers are checked against names the person can see (`fromAiStart`).
- Projects (Spec B): creation is a server side draft (`project_setup_drafts`, private, 30 days, purged by JobRunner with its files),
  created by `ProjectService.startDraft` and turned into a project by `ProjectService.create`, which also creates an inline client,
  adds people and sends invites. The client is an organisation (`client_org_id`); `projects.client_name` is a copy kept in step by
  triggers. The active project limit is checked before any form (`roomForProject`) and again by the database (`projects_limit` trigger).
  Setup items are worked out from `project_setup_facts` by `setupItems` in `domain/project.ts` (Home uses the same rule), never stored.
- Documents are read by AI once per file into `document_readings` (`readingSchema`, feature `document_reading`); every later feature
  reuses the reading. `fillFromReadings` (domain/document-reading.ts) merges readings into suggestions in code: contradictions
  (two dates, two budgets, end before start) fill nothing and are listed, a client is only matched, never created, and fields the PM
  typed (`touched`) are never overwritten. AI output is checked field by field: a bad part is dropped, not the whole reading.
- Documents (M06): a `documents` row holds type and visibility for all its versions; `project_documents` rows are the versions
  (Restore adds a new version pointing at the old file). Changes that need a permission check go through database functions
  (`set_document_details`, `set_document_visibility`, `delete_document`, `restore_document`); who may upload is `can_upload_document`
  (project override, else the workspace default). `ReadingService` is the one place a document is read by AI; a file read before is reused.
  `DocumentService` builds the project summary from current readings plus `summary_corrections` (a correction keeps what AI said, so a
  contradicting re read shows both), imports AI gaps and requirements as Suggested, and drafts client questions (rule based without AI).
  File types and the 50 MB ceiling live in `src/lib/files.ts`; the plan's `file_size_mb` is checked by the limits service.
- Plan (M07): `domain/plan.ts` holds `PlanGraph` (lag aware finish to start links, `flagged`, `shiftDependents`, critical path,
  `approvalCheck` with Must fix and Outstanding) and `comparePlans` / `baselineChanges`. AI draft items live in `plan_items` with
  `review = 'pending'` beside the plan (`inPlan` leaves them out) until `finishReview`. Every plan change goes through
  `PlanService.commit`: after approval, a change to a milestone, a deliverable's end, the plan's end, or a phase, milestone or
  deliverable added or removed returns `needsDecision` and saves nothing until Apply now (baseline v+1 with its record, client
  users notified) or a change request (Spec C). Dependents are never moved automatically. Baselines are written only by
  `save_baseline` (PM or Admin). Owners are project members (`check_plan_owner` trigger); PMs and Admins edit the plan, others view.
  The AI draft reads `DocumentService.summaryFor` (the summary of ticked documents), never the files.
- Health (M05.05): `projectHealth` in `domain/health.ts`, worked out on every view by `HealthService` (bulk for lists), never stored.
  Thresholds are `projects.health_settings`. Blockers, client actions and stale tasks join the inputs when M10, M14 and M08 exist.
- AI summary, assistant, next steps (M05.06 to M05.08): `ProjectInsightService` answers from one brief (`buildBrief` in
  `domain/insights.ts`, numbered facts with source and link) built by `insightLoader` from stored data only; budget only for those
  who can see it. Assistant answers without a cited fact are replaced by "I couldn't find that in this project". Next steps are
  rule candidates (`stepCandidates`) that AI only ranks and words. Per person rows: `project_ai_summaries`, `project_next_steps`, `assistant_messages`.
- Lifecycle (M05.10): archived and deleted projects fail `can_manage_project` / `can_work_on_project` / `can_edit_plan`, so they are
  read only in the database. Archive, restore, delete and restore deleted are RPCs; JobRunner purges after 30 days with files.
- Budget visibility (8 Dec 2026): `can_see_budget(project)` decides (Admins and Leadership always; else the project's
  `budget_visibility` or the workspace `governance.budgetVisibility`, default 'admins'). Money lives only in budget tables:
  `project_budgets` (never `projects`), `reading_budgets` (`splitMoney` on save; readings refuse budgets), `comparison_budgets`;
  money gaps carry `about_budget`. Documents may be `restricted`: only budget holders open the file;
  others still get its reading (`restricted_document_sources` names it, `DocumentService.currentReadings` adds it as a closed source). `ProjectRecord.canSeeBudget`
  tells screens and AI; never infer it from the role.
- Execution (Spec C Part 1): progress goes through `update_task_progress` (owner, PM, Admin; `guard_task_progress` trigger) and is
  logged to `task_updates` with its source; `ProgressService` raises a blocker on Blocked. The register is `project_risks` +
  `risk_links`; ratings, red blockers and delay are calculated in `domain/risk.ts` (`RiskService.assess`). Leave and working
  pattern: `leave_entries`, `member_availability` (`AvailabilityService`, page /my-availability). Home adds red blockers,
  overdue register items and due work during leave in `HomeService.executionItems`.
- Check-ins (Spec C Part 2): timing is workspace wide; `projects.check_in_settings` holds on or off, excluded people and questions
  (`checkInSettingsFor`). `CheckInJobs` (run by JobRunner, privileged client) sends with `dueCheckIns` (domain/check-in.ts: each
  person's zone, working days, leave, holidays), reminds, marks Missed and writes `project_day_summaries` (AI only when something moved).
  One `check_ins` row per person per day, `check_in_projects` per project (PMs read their part). Answers go through `submit_check_in`
  (the person, or the server for the email link `/check-in/[token]`; `CheckInLinks` derives the link, only its hash is stored).
  Stale flags are `staleFlags` from `plan_items.progress_updated_at` / `stale_reset_at` with the Health rules thresholds; never stored.
  Pages: /check-in, /projects/[id]/progress (Feed, Check-ins), Daily check-ins in Project settings.
- Workload (Spec C Part 3): `domain/workload.ts` (`workload`, `roleSummary`, `forecastFlags`, `fixCandidates`, `varianceSeries`, `slips`),
  `WorkloadService` and `VarianceService` (services/capacity-service.ts). A person's work across all projects comes from `workload_items`
  (hours only for projects the viewer can't see). Suggestions are rule candidates that AI only picks and explains (feature
  `resource_recommendations`); Apply recomputes them on the server. `PlanService.reassign` moves one or several items (M09.03).
  Pages: /projects/[id]/team/workload (?weeks=8 forecast), /people/workload, Progress ?tab=variance.
- Coordination (Spec C Part 4): `domain/coordination.ts` (`checkExtraction`, `matchOwner`, `arrangeBoard`, `placementsForDrop`,
  `boardOrder`, `coordinationGaps`, `myWorkGroups`), `CoordinationService`. Log: `project_log_entries` (meetings and decisions,
  `meeting_id` nests decisions) + `log_entry_links`; Apply now logs a decision through the `decisions` hook in `PlanService`.
  Actions: `action_items` (client owned ones wait for the portal). Meeting notes AI is feature `meeting_actions`; every item must
  quote a line found in the notes. Board: `priority_placements` (PM placed cards only; others placed by rules); My work's Today
  follows `boardOrder`. Gaps are the six rules, dismissed per key in `coordination_dismissals`; PM replies to check-in questions
  via `reply_check_in_question`. Pages: /projects/[id]/communication, team/priorities, team/actions, team/gaps.
- Change control (Spec C Part 5): `domain/change.ts` (`previewChange`: ops applied to a copy of the plan with dependents
  pushed, effect worked out in code; `diffToOps` for a plan edit raised as a request; `nextSteps`, `approvalRule`, `personalChanges`),
  `ChangeService` (services/change-service.ts). `change_requests` (impact jsonb with ops; status changes PM only, the client's answer only
  through `respond_change_request`, applied rows final) and `change_request_costs` (budget holders only). `PlanService.applyChange` makes
  the changes and saves baseline v+1 with `changeRequestId`; `save_baseline` refuses a request that isn't agreed. A plan edit with
  decision `change_request` calls `captureFromPlan` through the hook in container.ts. AI: `change_impact`, `change_client_summary`,
  `change_broadcast` (rule drafts first). Pages: /projects/[id]/changes (log, new, [changeId], export), /print/changes/[id].
- Client portal (Spec D M14): client users are `client_memberships`, not company members, so they never read internal
  tables; every portal read and write is a `portal_*` security definer function (`portal_viewer` lets a PM read as a
  client user for Preview). `PortalService` (services/portal-service.ts) over `PortalRepository`. A client action is an
  `action_items` row owned by a client user (`for_client`, set by trigger) with `kind` task/upload/information, or a
  request (acknowledge/approve) about `subject_type` change_request or baseline and an exact `subject_version`. Each
  recipient gets a row; an away Approver's backup gets one too (`backup_approvers`); the first answer cancels the rest.
  Upload or Shared elsewhere sets status `waiting`; `CoordinationService.confirmReceived` completes it and resolves the
  linked blocker. Client facing status is `project_client_status`, a snapshot written by `PortalService.recordStatus`
  when the team opens the project; reasons come from `clientReasons` (domain/client-action.ts, client visible facts only).
  The team side lives in CoordinationService (addClientAction, clientActionFromBlocker, sendQuestions, requestResponse,
  sendBaseline, confirmReceived, chasing, pendingClientActions); ChangeService.send calls requestResponse.
- Governance (Spec D M13): `domain/governance.ts` (`resolveGovernance` over `projects.governance` overrides, `digestDue`,
  `teamDigest` / `clientDigest` / `leadershipDigest` / `executiveDigest` with signatures, `escalationPrompt`, `escalationMessage`,
  `meetingSlots`, `calendarInvite`, `communicationWindow`), `GovernanceService` (services/governance-service.ts: rules, Preview
  digest, escalation, stakeholders, messages, meetings, window; `loadDigestFacts` loads digest facts in bulk) and `DigestJobs`
  (services/digest-jobs.ts, run by JobRunner with the privileged client; `digest_runs` stops repeats and skips "nothing new";
  `DigestLinks` signs the unsubscribe link, page /digests/unsubscribe/[token]). Tables: `escalations` (a trigger marks the action
  `escalated_at`), `project_stakeholders`, `project_stakeholder_notes`, `project_messages`, `digest_unsubscribes`, `digest_runs`.
  The escalation prompt is added in `CoordinationService.attentionFor` (rules through the `rules` hook in container.ts); clients
  add a note with `portal_add_note`. Emails with attachments (invites) and messages go straight through `EmailSender`, not the queue.
  Pages: /projects/[id]/communication?tab=log|messages|stakeholders|governance.
- Quality (Spec D M16): `domain/quality.ts` (`defectMoves`, `evidenceState`, `runLine`, `signOffSummary`, `checkDraftCases`),
  `QualityService` and `PortalQualityService` (services/quality-service.ts). Tables: `defects` (numbered; client ones arrive `new` through
  `portal_report_defect`; `guard_defect` decides who moves what), `evidence` (`guard_evidence`: only the PM reviews), `test_cases`,
  `test_runs` + `test_results` (written whole by `record_test_run`), `demos` + `demo_feedback`, `sign_offs` (sent as an approve
  request with `subject_type = 'sign_off'`; `portal_respond` writes the answer). `projects.evidence_rule` (off, deliverables, all);
  `waiting_for_evidence` blocks Done in `guard_task_progress`, `update_task_progress` and check-ins. Portal: `portal_demos`,
  `portal_demo_feedback`, `portal_defects`, `portal_demo_file`. AI feature `test_cases`. Page: /projects/[id]/quality?tab=defects|tests|demos.
- Reports (Spec D M15.01 to M15.04): `domain/reports.ts` (`buildSections` and `sectionLines` filter facts for the audience in code,
  `verifyProblems`, `openProblems`, `shareBlock`, `checkNarrative`), `ReportService` (services/report-service.ts) with facts from
  `ReportRepository.facts` plus health, quality and stale flags through the `liveFacts` hook in container.ts; `reportPdf`
  (services/report-pdf.ts, pdf-lib) for external contacts and downloads. Tables: `report_templates` (workspace, or a PM's project copy;
  `seed_report_templates` writes the four; audience locked once used), `reports` (sections saved when generated; `guard_report`
  freezes shared ones and clears verified on edits), `report_shares`; `report_missed_check_ins`, `portal_reports`. AI feature
  `report_narrative`. Pages: /projects/[id]/reports, /projects/[id]/reports/[reportId] (+ /pdf), /reports?tab=reports|insights|templates.
- Insights (M15.05): `domain/patterns.ts` (`historyGate`, `patterns`, `checkWording`, `insightLines`), `PatternService`
  (services/pattern-service.ts) over `ReportRepository.patternFacts`; never stored, only AI wording per signature in
  `insight_wordings` (feature `insight_wording`). `project_check_in_counts` gives project level check-in counts.
  `ReportService.addInsight` puts one into a draft report's "insights" section. Tabs: /projects/[id]/reports?tab=insights, /reports?tab=insights.
- Closure (Spec D M17): `domain/closure.ts` (`closureChecklist` from facts and `closure_exceptions`, never stored; `outstanding`,
  `closeBlock`, `summaryDraft`, `handoverDraft`, `checkRequirementVerdicts`), `ClosureService` (services/closure-service.ts) over
  `ClosureRepository`. `project_closures` (one row per project; answers only through `respond_closure`, `respond_handover` and
  `portal_respond` with `subject_type = 'closure'`, `guard_closure`), `close_project` (acceptance or a reason), `reopen_project` (Admin,
  checks the limit), `portal_closure`. `isReadOnly` (domain/project.ts) covers archived and closed; `can_manage_project`,
  `can_work_on_project` and `can_edit_plan` refuse closed projects. Handover pack: ZIP (fflate) with a `listPdf` index; client receivers
  get `portalHandoverZip`. AI features `closure_requirements`, `closure_summary`, `handover_notes`. Pages: /projects/[id]/closure
  (+ /handover ZIP), portal Status tab card and /portal/projects/[id]/handover.
- Risk scan (M10.05): `domain/risk-scan.ts` (`scanFacts`, `checkScan`, signatures), `RiskScanService`; `risk_scans` and
  `risk_scan_dismissals` (PM only). Same facts as the last scan: shown again without AI. Feature `risk_scan`.
- Plan permission: `project_members.can_edit_plan` (Team page switch, `set_plan_editor`); only `canApprove` (PM, Admin) changes the baseline.
- Rich text (scope summary) is Markdown, rendered by `components/hourswise/markdown.tsx` as React elements (never HTML strings).
- Needs your attention (M04.03): each item has a stable key and a level; `arrangeAttention` orders by type and hides snoozed or
  dismissed items unless the level rose. New item types from later modules are added in `HomeService.view` and nowhere else.
- Every limited action asks `LimitsService.check(companyId, key)`. Plans and limits are data (`plans` table, `companies.limit_overrides`); no limit numbers in code.
  Plans and usage (Spec D M19): keys in `LIMIT_KEYS` (domain/limits.ts: `limitLevel` for 80% and 100%, `limitMessage` + `limitOptions`).
  `workspace_usage` counts them; uploads go through `LimitedStorage` (storage_gb). AI credits are priced by the `price_ai_run`
  trigger from `app_settings` 'ai_credits' (feature sizes); `ai_runs.project_id` comes from `AIContext.projectId`; the period is
  `ai_credit_period` (monthly from the workspace's creation day). `BillingService` (services/billing-service.ts) over
  `BillingRepository`: Plan and usage (`workspace_ai_usage`, `plan_changes_log`), Request an upgrade (`request_upgrade`, emailed to
  support), and the staff screen /hourswise-admin (`hourswise_staff`, `staff_workspaces`, `staff_set_plan`).
- Notifications go through `NotificationService.notify`: in app (bell) and email, grouped per person and project within 15 minutes, delivery status recorded. Changes to project records go through `ChangeHistoryService`.
- Only the server writes the email queue (service role key). People's own database access can never queue or change an email, and notification links are paths inside Hourswise.
- Who may change people, clients and project teams is decided in the database: every M03 change is a security definer
  function (`send_invitation`, `remove_member`, `add_project_member`, ...) that checks the caller and answers `{ ok, reason }`;
  services turn reasons into words with `accessMessage`. A project always keeps one PM (table trigger) and a workspace one Admin.
- Sidebar per role: `requireWorkspace()` returns `isPm` and `seesPeople`; Clients, People and Reports redirect Team Members who lead no project.
- The current workspace comes from the `hw_ws` cookie, then the profile's last used workspace (`requireWorkspace()`); client only users go to `/portal`.
- The Anthropic key is server only. Never prefix secrets with `NEXT_PUBLIC_`.
- OOP lives in the server layer. React components stay functional. Use the data structure that fits (Set/Map for lookups, single joined queries, parallel independent reads); algorithms matter for planning (dependency graphs), change impact and capacity.

**Data security.** Every table has row level security. A user only sees data of companies they belong to (`is_company_member`, `is_company_admin`). New tables must enable RLS and add policies in the same migration. Schema changes go in a new file in `supabase/migrations/` and are applied to Supabase in the same order.

## Design system and locked visual style

Untitled UI React (React 19, Tailwind CSS v4, React Aria) is the skeleton. The look on top of it was chosen by Ankit (direction A "calm canvas", with direction C's greeting and start box on Home) and is **locked**: every new screen follows it.

**Brand**
- Logo: `HourswiseLogo` / `HourswiseMark` (`src/components/hourswise/logo.tsx`), exported from the Hourswise Brand Assets Figma file. Never redraw it.
- Fonts: Instrument Sans for headings (`font-display`), Figtree for everything else (`font-body`, the default).
- Colour: the brand purple scale in `src/styles/theme.css` (600 `#7F56D9`) for UI: buttons, active states, progress, links.
- Signature gradient `#8201FF` to `#DB01FF` (`hw-gradient`, `hw-gradient-text`): only for the logo, AI moments (AI actions, AI badges, the AI submit button) and at most one hero moment per page. Never for ordinary buttons or backgrounds.
- Light mode only for now. Dark mode is a later phase.

**Layout (AppShell)**
- Soft grey canvas (`bg-secondary`). The sidebar sits directly on it; every page is one white sheet (`bg-primary`, `rounded-xl`, `border-secondary`, `shadow-xs`) floating on the canvas. This canvas and sheet separation is the core of the look.
- Sidebar per role (Product Definition 6): Home, My work, Projects, Clients, People, Reports, Settings (Admin). Help is the "?" menu in the top bar next to the bell; Integrations is a Settings tab (Spec E placeholders, every tool Coming soon, `settings/integrations-tab.tsx`).
- Sidebar: 256px, collapses to a 68px icon rail with tooltips; remembered in the `hw_sidebar` cookie. Active item is a white pill with a hairline ring and a purple icon.
- Pages use `PageFrame`: a slim 56px top bar (page name left, actions, bell and Help menu right), then the page heading (`font-display`, 28px, semibold, tight tracking) and content, max width 6xl.

**Components and surfaces**
- Cards: white, `border-secondary`, `rounded-xl`, padding 20px, no heavy shadows. Depth comes from the canvas and sheet, not from stacking shadows.
- Text hierarchy: `text-primary` for titles, `text-tertiary` for supporting copy, `text-quaternary` for hints. Section titles use `font-display` `text-md` semibold.
- Empty states: `PreviewEmptyState` with a faded ghost preview of the filled page (`previews.tsx`), an icon tile, a plain title, one sentence on what will live here, and the action that fills it. Never a lone icon on a blank page. Ghost previews use shapes only, never fake names or numbers.
- Loading: skeletons (`PageLoading`), not spinners, for page content. `InlineSpinner` only inside buttons.
- Motion: content settles in with `hw-rise` (stagger 60ms between sections). Hover and press states on every interactive element. Respect reduced motion.
- Integrations and tools are shown as neutral monogram tiles, not third party logos.

**Code rules**
- Use existing components from `src/components/base` and `src/components/application` before writing new ones; restyle them where the locked look needs it.
- Dates on screen go through `src/lib/dates.ts`: a calendar day with `formatDay` (UTC, the same everywhere), a moment (a timestamp) with `<LocalTime>` (browser only, the viewer's zone); never `toLocaleString(undefined, ...)` in a component, it renders differently on the server.
- Page headings use `PageTitle`; switching between views of one page uses `SegmentedLinks`. A service with an injected clock works out today with `todayIn(zone, this.now())`. Hygiene notes and what was left for engineering: `docs/code-hygiene.md`.
- Use semantic token classes (`text-primary`, `bg-secondary`, `border-secondary`, `bg-brand-solid`), never raw hex values (the logo file is the only exception).
- Imports from `react-aria-components` are prefixed `Aria*`.
- All files are kebab-case. Icons come from `@untitledui/icons`.

## Auth

Email and password with email verification (Supabase Auth). **Sign in with Microsoft is a priority for later** (Supabase `azure` provider, behind `NEXT_PUBLIC_ENABLE_MICROSOFT_SIGN_IN`, already stubbed in `startOAuthSignIn`). Google is secondary.

## Writing style for UI copy

Plain, short, specific. Say what happened and what to do next. No dashes in user facing copy.

## Commands

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # type check and production build
npm test        # domain and shared service checks (no network)
npm run ai-check -- --steps extract,plan,ask   # real AI on the mock SOWs (needs ANTHROPIC_API_KEY; run on Ankit's Mac; prints PASS or FAIL per expected behaviour)
npm run ai-check -- --only 01 --steps extract,plan,cd   # adds every Spec C and D AI feature (scripts/ai-check/spec-cd.ts); later parts: --steps cd --features risk_scan,test_cases
```

Design review gallery (dev only, links stay inside the gallery): `/dev/shell?section=home|my-work|projects|clients|people|reports|settings|integrations|states`, add `&collapsed=1` for the collapsed sidebar. Onboarding screens: `/dev/onboarding?screen=welcome|details|duplicate|how|join-pending|join-declined|invite|invite-signup|invite-wrong|invite-expired|invite-revoked|client-invite|home-welcome|portal-welcome|portal-home|deleted-admin|deleted-member|deleted-late`. Settings tabs: `/dev/shell?section=settings&tab=company|working-time|check-ins|governance|ai|projects|plan|danger`. M03: `/dev/shell?section=people|people-empty|clients|client|team|leave` (sample data, nothing is sent). M04: `/dev/shell?section=home|home-admin|home-member|home-leadership|home-empty`. M05: `/dev/shell?section=projects|projects-drafts|projects-archived|projects-member|projects-empty|new-project|new-project-limit|setup-client|setup-details|setup-documents|setup-people|setup-review|project`. M06: `/dev/shell?section=documents|documents-summary|documents-requirements|documents-gaps|documents-empty|document`. M05 part 4: `/dev/shell?section=project|project-running|project-archived|project-settings|project-unavailable|projects-archived`. Spec C Part 1: `/dev/shell?section=risks|risks-item|risks-empty|availability|my-work`. Spec C Part 2: `/dev/shell?section=check-in|check-in-submitted|check-in-empty|check-in-link|check-in-closed|progress|progress-empty|progress-check-ins|progress-check-ins-empty|project-settings`. Spec C Part 4: `/dev/shell?section=communication|communication-empty|team-actions|team-actions-empty|team-priorities|team-gaps|team-gaps-empty|my-work|progress-check-ins`. Spec C Part 5: `/dev/shell?section=changes|changes-empty|change-new|change|change-proceeding|change-sent|change-approved|change-applied|risks-scan`. Spec C Part 3: `/dev/shell?section=team-workload|team-forecast|people-workload|people-workload-empty|variance|variance-empty|plan-list`. Spec D M13: `/dev/shell?section=comm-messages|comm-messages-empty|comm-stakeholders|comm-stakeholders-empty|comm-governance|comm-governance-member|team-actions-escalate|risks-item-team`, `/dev/onboarding?screen=digest-unsubscribe`. Spec D M15: `/dev/shell?section=project-reports|project-reports-empty|report|report-shared|reports|reports-empty|reports-templates|project-insights|project-insights-early|reports-insights`. Spec E placeholders: `/dev/shell?section=settings&tab=integrations` (or `section=integrations`). Spec D M19: `/dev/shell?section=settings&tab=plan|settings-near|new-project-limit`, `/dev/onboarding?screen=hourswise-admin`. Spec D M17: `/dev/shell?section=closure|closure-empty|closure-ready|closure-closed`, portal closure on `/dev/onboarding?screen=portal-project`. Spec D M16: `/dev/shell?section=quality|quality-tests|quality-demos|quality-empty|quality-tests-empty`, portal demos on `/dev/onboarding?screen=portal-project&tab=reports`. Spec D M14 (client portal, full screen): `/dev/onboarding?screen=portal-home|portal-empty|portal-project|portal-project-empty|portal-preview|portal-settings`, add `&tab=timeline|actions|documents|reports|changes` to a project. M07: `/dev/shell?section=plan|plan-list|plan-new|plan-draft|plan-empty|plan-member|plan-apply-now|plan-300|baselines|my-work|my-work-empty`.

Browser checks: `node scripts/e2e/m01-screens.mjs`, `m02-screens.mjs`, `m03-screens.mjs`, `m04-screens.mjs`, `m05-screens.mjs`, `m06-screens.mjs`, `m07-screens.mjs`, `m05b-screens.mjs`, `m08a-screens.mjs`, `m08b-screens.mjs`, `m08c-screens.mjs`, `m09-screens.mjs`, `m11-screens.mjs`, `m13-screens.mjs`, `m14-screens.mjs`, `m15-screens.mjs`, `m16-screens.mjs`, `m17-screens.mjs`, `m18-screens.mjs`, `m19-screens.mjs` and `close-out-screens.mjs` with the dev server on port 3100. Database checks live in `supabase/checks/` (each rolls itself back).
