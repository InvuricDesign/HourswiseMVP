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

## Design system

Untitled UI React (React 19, Tailwind CSS v4, React Aria). Tokens live in `src/styles/theme.css` and match the Figma file "Untitled UI v7.0" (brand purple 600 `#7F56D9`, Inter). To rebrand, change the `--color-brand-*` scale there only.

- Use existing components from `src/components/base` and `src/components/application` before writing new ones.
- Use semantic token classes (`text-primary`, `bg-secondary`, `border-secondary`, `bg-brand-solid`), never raw hex values.
- Imports from `react-aria-components` are prefixed `Aria*` (`import { Button as AriaButton } ...`).
- All files are kebab-case (`app-shell.tsx`, `service.ts`).
- Icons come from `@untitledui/icons`.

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

Design review gallery (dev only): `/dev/shell?section=home|projects|team|reports|integrations|settings|help|states`
