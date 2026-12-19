---
title: Does stale Markdown mislead agents?
doc_type: experiment
status: historical
area: docs
id: 2026-12-19-stale-markdown-audit
date: 2026-12-19
subjects:
  - decisions:find
  - specs
  - decision records
  - authority docs
  - agent briefs and skills
method: audit
metrics:
  window_days: 8
  transcripts: 232
  always_loaded_bytes: 19743
  decisions_find_runs: 210
  records_grep_runs: 193
  decision_records: 461
  overturned_unmarked_est: 79
  specs: 94
  specs_draft: 85
  specs_cited_as_shipped_est: 35
  dead_paths_in_specs: 424
  missing_commands_in_specs: 22
  dead_paths_in_authority_docs: 2
  harm_cases_observed: 1
  mid_task_doc_fixes: 5
  records_warning_after_fix: 175
  records_total_after_fix: 1088
  specs_marked_historical: 54
  specs_marked_superseded: 2
  specs_left_draft: 27
verdict: fixed
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4690
  - decision 5b7d268c
---

# Does stale Markdown mislead agents?

## Question

Agents read a lot of the repository's own Markdown: rules, briefs, specs,
decision records. How much of what they read is stale, and does the staleness
actually lead them wrong?

## Why it mattered

The repository keeps its history (decision records are immutable) and many
plans as specs. If agents act on overturned decisions or on specs that never
shipped, every later task inherits the error. Deleting history would lose the
reasons behind decisions, so the question was where to mark staleness instead.

## Method

An audit of agent session transcripts over 8 days, 2026-12-11 to 2026-12-19:
232 transcripts. The window was 8 days because transcript retention was 7
days; retention has since been raised to 30. For each class of file the audit
counted how often agents touched it and how much output it produced, then
checked that class for staleness.

## Results

**What agents read** (touches / approximate output):

| Class | Touches | Output |
|---|---|---|
| Rules and `AGENTS.md` | 668 | ~886 KB |
| Agent briefs and skills | 72 | ~155 KB |
| Authority docs | 1,718 | ~3.4 MB |
| Specs | 1,232 | ~3.5 MB |
| Records | 464 | ~447 KB |
| Vault | 78 | ~179 KB |

Among authority docs, the design system had 294 touches and the architecture
document 262. One spec, the harness self-improvement spec, alone had 271
touches and about 1 MB. `decisions:find` ran 210 times and a grep over the
records folder 193 times. The always-loaded instruction set was 19,743 bytes.

**Staleness found:**

- Of 461 decision records, about 79 had been overturned by a later record with
  no marker on the older one. `decisions:find` warned only for numbered ledger
  entries; records with UUID names got no warning at all.
- Of 94 specs, 85 said `draft`, and about 35 of those were cited as shipped.
  Across specs there were 424 dead file paths and 22 missing `pnpm` commands.
- Authority docs held 2 real dead paths. Agent briefs and skills held none.

**Observed harm:** one case was caught. The product-planner (then named
spec-writer) found the "fold into Documents" clause of decision 5b7d268c,
which a later record had superseded. Five times, agents fixed stale document
lines in the middle of a task. Any silent influence, where an agent followed a
stale line and nobody noticed, cannot be measured from transcripts.

## What we changed

PR #4690, merged:

- `decisions:find` now derives "overturned, narrowed or superseded by `<id>`
  (date)" from later records' Prior field. After the change, 175 of 1,088
  records carry such a warning.
- A copy bug that would have hidden every one of those warnings was found and
  fixed in the same pull request.
- 56 specs were marked with evidence: 54 `historical` and 2 `superseded`. 27
  stayed `draft`.
- The 2 dead paths in authority docs were fixed.
- Records stay immutable; nothing was deleted.

## What it does not show

- One 8-day window, limited by the old 7-day retention. A longer window may
  show other patterns.
- "About 79" overturned records and "about 35" specs cited as shipped are
  estimates from the audit, not exact counts.
- The audit counted 461 decision records; after the fix the finder reported
  1,088 records. The two counts come from different steps, and this post does
  not reconcile them.
- Only one case of harm was observed. The audit cannot show how often stale
  text silently changed an agent's work, so it does not prove that staleness
  is costly, only that it was common and cheap to mark.

## Sources

- Agent session transcripts from 2026-12-11 to 2026-12-19 (232 files),
  summarized in the lead's facts for this post.
- [PR #4690](https://github.com/wlsdks/ontology-atlas/pull/4690): the
  `decisions:find` warning, the copy-bug fix and the spec status marks.
- Decision 5b7d268c, the superseded clause in the one observed case.
