# Code hygiene pass (build plan step 5, 11 December 2026)

A behaviour preserving cleanup before human testing. Nothing a person sees or does changed.
Checks after the pass: `npm test`, `npm run build` and all 21 browser checks pass.

## What changed

1. **Clocks.** Services that take an injected clock (`GovernanceService`, `CheckInService`, `DigestJobs`, `loadDigestFacts`)
   now work out "today" from that clock (`todayIn(zone, at)`). The governance escalation test had started failing on
   11 Dec because it depended on the real date.
2. **Dead code removed**, each name searched across `src`, `scripts`, `docs`, string forms included, with no reference:
   `SettingsPlaceholder`, `toRows`, `DEFAULT_STALE_SETTINGS`, `NETWORK_ERROR`, `DIGEST_AUDIENCE_LIST`, `WEEKDAY_LIST`,
   unused types (`ProjectCheckInSettings`, `DraftedQuestions`, `ProjectRole`, `AvailabilityView`, `CompanyProfileInput`),
   and three Untitled UI template files nothing imports (`hooks/use-clipboard.ts`, `utils/countries.tsx`,
   `utils/timezones.tsx`; the app uses `lib/countries.ts` and `lib/time-zones.ts`). Unused locals and imports removed.
3. **Narrower modules.** 198 exports that nothing outside their own file uses are no longer exported.
4. **One copy of shared looks.** `PageTitle` (36 page headings), `SegmentedLinks` (the Team, Communication, Progress and
   Workload view switchers), `statusChipClass` (plan progress and the daily check-in), `isRedirect` in `lib/next-redirect.ts`
   (was copied inline twice), `MAX_REMINDERS` (was a literal 2).
5. **Types.** `ChangeHistoryService.recordPatch` takes any record object, so six `as unknown as Record` casts are gone.
6. **Formatting.** Every file now follows the repo's Prettier settings.

## Checked and clean

- Backend boundary: only `src/server/adapters/**` imports `@supabase/*` or `@anthropic-ai/sdk`; no page or service imports an adapter.
- No secret behind `NEXT_PUBLIC_`; no `console.log`; no `any` outside the Untitled UI template; no TODO markers;
  file names are kebab-case; `react-aria-components` imports are `Aria*` prefixed.
- Raw hex only where needed: the Microsoft and Google sign in marks and the browser theme colour.
- Little copied logic: a 6 line duplicate scan found only small layout repeats.

## Follow ups done on 13 December 2026

- Test cases can be edited (Quality, Test plans: the pencil beside a case). The edit action no longer sends defaults, so a field
  left out stays as it was (before, an edit would have unlinked the requirement), and a refused change says so.
- Every view switcher uses `SegmentedLinks` (Quality and both Reports pages moved to it; Documents' in place tabs match its look).
  Settings keeps its underline tabs: ten areas need the wider pattern.

## Left for engineering (flagged, not changed)

| Item | Why it was left |
| --- | --- |
| 38 files over 500 lines (largest: `ports.ts` 1,653, `change-screen.tsx` 1,416, `project-setup.tsx` 1,400, `plan-service.ts` 1,219) | Splitting them is a refactor with real risk while testing is about to change them. Best done after testing settles. Suggested first cut: `ports.ts` into one file per feature behind the same import. |
| `react-hotkeys-hook` and `postcss-loader` are in package.json but nothing imports them | Removing a dependency needs `npm install` on every machine; harmless to keep until then. |
| 41 `as never` / `as unknown as` casts, mostly in Supabase adapters mapping rows | Normal at the database edge; generated Supabase types would remove most of them. |
