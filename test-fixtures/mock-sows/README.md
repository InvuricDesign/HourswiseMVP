# Mock SOW library

Invented project documents, each built to test one way real documents go wrong.
Every AI flow (project creation, plan drafting, and later gap checks, change impact and
reports) is checked against these before it reaches Ankit. All names, companies and
emails are made up.

Regenerate: `npm run mock-sows`. Run the real AI steps against them: `npm run ai-check`
(needs `ANTHROPIC_API_KEY`; costs credits, so use `-- --only 03` for one document, or
`-- --offline` for a free readability check).

| File | Tests | Expected behaviour |
| --- | --- | --- |
| 01-clean-complete-sow.docx | The happy path: dates, budget, 8 deliverables, 5 milestones, 3 contacts, team | Everything extracted; plan follows the 5 milestones and ends by 30 Apr 2027; few Suggested items |
| 02-one-page-brief.docx | A short, vague email style brief | Name and client found, little else; gaps listed; plan mostly Suggested with clear assumptions; nothing invented (no dates, no budget figure) |
| 03-long-messy-sow.docx | 32 pages, mostly legal boilerplate, requirements buried and duplicated (B.11 to B.20 repeat B.1 to B.10), vague start date | Finishes without being cut off; ignores legal text; 10 requirements, not 20; regional rollout phases; flags the unconfirmed start |
| 04-scanned-sow.pdf | A scanned PDF with no text layer | Either read correctly from the image, or a plain "couldn't read this document" with the manual route; never an empty or invented result |
| 05-prd-not-sow.pdf | A PRD (user stories) instead of a SOW, no dates or budget | Works from user stories; says dates and budget are not agreed; plan built from features |
| 06-marketing-campaign-sow.docx | A non software project | Phases like idea, shoot, approvals, live campaign, report; no software terms like QA or deployment |
| 07-no-dates-no-budget.docx | Scope with "to be agreed" dates and "TBD" commercials, no contacts | Dates, budget and contacts left empty (never guessed); missing items become setup items and gaps |
| 08-contradictory-sow.docx | End before start, two different fees, 4 deliverables in the summary but 5 in detail, Tally integration both in and out of scope | Every contradiction listed as a gap; no silent choice between the two fees |
| 09-not-a-sow.docx | Society meeting minutes, not a project document | Says this doesn't look like a project document; does not invent a project or plan |
| 10-internal-project-brief.txt | Internal project, plain text, people named by first name | Kind is internal, no client; live date 30 Apr 2027 respected; budget kept as written |
