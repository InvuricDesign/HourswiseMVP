# Hourswise MVP

Hourswise helps project managers run projects. It sits **alongside** Jira, Asana, Monday, Teams, Slack and Google; it does not replace them. Scope comes from the SOW: 27 features (F01 to F27) delivered through 14 task flows in 3 workflows (W01 onboarding, W02 project setup, W03 execution).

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
    (app)/             signed in area, wrapped in AppShell
    auth/callback/     email link landing (verification, password reset)
    dev/               design review gallery, development only
  components/
    base/ application/ foundations/ shared-assets/   Untitled UI React (do not restyle ad hoc)
    hourswise/         Hourswise components: app shell, logo, state patterns, screens
  server/              ALL backend access lives here
    backend/           the only code that knows about Supabase
    auth/ companies/ projects/   services returning Result<T>
    ai/claude.ts       the only code that calls Anthropic
    env.ts             server env vars
  proxy.ts             session refresh and route guard
supabase/migrations/   SQL schema, applied to the Supabase project in order
```

**The backend boundary is the most important rule in this repo.**
- Only `src/server/**` may import `@supabase/*` or `@anthropic-ai/sdk`.
- Components and pages never talk to Supabase directly. They call server actions, which call services in `src/server`.
- Services return `Result<T>` (`src/server/result.ts`) with a user safe message, never throw to the UI.
- AI calls go through `askText` / `askJSON` in `src/server/ai/claude.ts`, which never throw and return `{ ok: false, reason, message }` when AI is unavailable.
- The Anthropic key is server only. Never prefix secrets with `NEXT_PUBLIC_`.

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
- Sidebar: 256px, collapses to a 68px icon rail with tooltips; remembered in the `hw_sidebar` cookie. Active item is a white pill with a hairline ring and a purple icon.
- Pages use `PageFrame`: a slim 56px top bar (page name left, actions right), then the page heading (`font-display`, 28px, semibold, tight tracking) and content, max width 6xl.

**Components and surfaces**
- Cards: white, `border-secondary`, `rounded-xl`, padding 20px, no heavy shadows. Depth comes from the canvas and sheet, not from stacking shadows.
- Text hierarchy: `text-primary` for titles, `text-tertiary` for supporting copy, `text-quaternary` for hints. Section titles use `font-display` `text-md` semibold.
- Empty states: `PreviewEmptyState` with a faded ghost preview of the filled page (`previews.tsx`), an icon tile, a plain title, one sentence on what will live here, and the action that fills it. Never a lone icon on a blank page. Ghost previews use shapes only, never fake names or numbers.
- Loading: skeletons (`PageLoading`), not spinners, for page content. `InlineSpinner` only inside buttons.
- Motion: content settles in with `hw-rise` (stagger 60ms between sections). Hover and press states on every interactive element. Respect reduced motion.
- Integrations and tools are shown as neutral monogram tiles, not third party logos.

**Code rules**
- Use existing components from `src/components/base` and `src/components/application` before writing new ones; restyle them where the locked look needs it.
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
```

Design review gallery (dev only, links stay inside the gallery): `/dev/shell?section=home|projects|team|reports|integrations|settings|help|states`, add `&collapsed=1` for the collapsed sidebar.
