# Hourswise MVP Specification

Signed off by Ankit on 7 December 2026. These files are the source of truth for building the Hourswise MVP. They replace the Statement of Work of 20 November 2026, which is kept in `SOW/Superseded` for history only.

## Files

| File | Covers | Status |
| --- | --- | --- |
| 00 Product Definition.md | Goal, problems, personas, roles and access, scope, 19 modules, feature catalogue, data objects, shared systems (AI rulebook, notifications, stale data, limits), experience principles, non functional, architecture, glossary, changes | Signed off |
| 01 Spec A Onboarding Workspace People Home.md | M01 to M04 | Signed off |
| 02 Spec B Projects Documents Planning.md | M05 to M07 | Signed off |
| 03 Spec C Execution.md | M08 to M12 | Signed off |
| 04 Spec D Clients Reporting Closure Plans.md | M13 to M17, M19 | Signed off |
| 05 Spec E Integrations.md | M18 | First version; each integration is detailed further before it is built |
| deferred-acceptance.md | Acceptance criteria verified when a later module ships | Living list |

## How to read them

- Story ID M07.05.S2 = module 7, feature 5, story 2. Feature IDs match section 5 of the Product Definition.
- Every story has: story, how it works, rules, AI behaviour (where there is AI), edge cases, acceptance criteria (given, when, then), and tests.
- "Change from build" marks where the spec differs from what is already built.
- Decisions are listed at the end of each module, all confirmed.

## Build order

Spec A, then B, C, D. Spec E (integrations) last.

## Keeping in sync

The editable originals are Claude Docs (links in the Project's "Hourswise Spec Set Index"). When a spec changes, the matching file here is updated in the same step, and the change is logged in the Product Definition, section 13.
