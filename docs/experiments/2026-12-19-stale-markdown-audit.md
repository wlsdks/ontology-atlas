---
title: About 79 of our 461 decision records were overturned, and nothing on them said so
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

# About 79 of our 461 decision records were overturned, and nothing on them said so

## In short

AI agents read many documents in our repository before they act, so we counted how much of that text was out of date
and whether it misled them. Of 461 decision records, about 79 had been overturned by a later one without any mark.
Of 94 specs, 85 still said "draft", and about 35 were cited as built.

We made the search for decisions warn when a later record changed the one it shows, and gave 56 specs their true
status. We saw only one case of harm, and the agent noticed it. Cases that nobody noticed cannot be counted, so we
have not shown that old text costs us much.

## Why we asked

Our repository keeps its history. A decision record is never edited, even when a later one overturns it, and the
specs of finished or dropped plans stay. The AI agents that write our code read these pages too. If an agent follows
one that no longer holds, every task after that starts from the mistake.

Deleting the old pages would also delete the reasons for our decisions. So we looked for the places where old text
should be marked.

## How we tested

We went through the records of 232 agent sessions from 11 to 19 December 2026. The window is that short, 8 days,
because such records were deleted after 7 days at the time. Our notes do not say why it has 8 days and not 7. For
each kind of document we counted how often agents opened it and how much text that gave them. Then we checked each
kind for text that no longer held.

**Environment.** The machine and the model versions were not recorded.

## What we found

### What the agents read

Agents opened the documents that describe the design, the architecture and the features most often. Specs came
second in number and gave the most text:

| Kind of document | Times opened | Text, about |
|---|---|---|
| Documents on design, architecture and features | 1,718 | 3.4 MB |
| Specs | 1,232 | 3.5 MB |
| Rules for agents | 668 | 886 KB |
| Decision and change records | 464 | 447 KB |
| Our own map of the codebase | 78 | 179 KB |
| Instructions for single agents | 72 | 155 KB |

### What was out of date

The records and the specs were the weak spots. In the documents on design, architecture and features, only 2 paths
led to files that no longer exist. The instructions for single agents had none.

| Kind | Checked | Out of date |
|---|---|---|
| Decision records | 461 | About 79 overturned without a mark |
| Specs | 94 | 85 still marked "draft". About 35 of the 94 were cited as built |
| Paths to files in the specs | not given | 424 led nowhere |
| Our commands named in the specs | not given | 22 no longer exist |

Agents ran our search for decisions, `pnpm decisions:find`, 210 times in those days. It gave a warning only for old
records that have a number. Newer records are named by a long identifier, and for those it said nothing.

### The one case of harm

When we added a screen to our app, its decision record also said what to do if the screen failed: move its list into
the Documents view. A later decision replaced that step, but the old record still named it without a hint. An agent
that plans the product came upon the old step and noticed that it no longer held.

Besides that, agents stopped five times in the middle of another task to correct an old line in a document.

## What we changed

All of this is merged (#4690):

- From this change on, the search said that a record was overturned, narrowed or replaced, by which record and when.
  It worked this out from the later records, so the old ones stayed as they were. After the change, 175 of 1,088
  records carried such a warning. The audit had counted 461 records. We do not know where the difference comes from.
- On the way we found a bug that would have hidden each of these warnings, and fixed it.
- We marked 54 specs as historical and 2 as replaced, each with the evidence. The other 30 drafts stayed as they
  were. Together that is one more than the 85 of the audit. Specs were added on the same day, which probably
  explains it.
- The 2 dead paths were repaired. Nothing was deleted.

## What this does not show

We saw one case of harm. From the records we cannot tell how often an agent followed an old line without anybody
noticing. The audit shows that old text was common and cheap to mark, and it does not prove that it was costly.

The numbers "about 79" and "about 35" are estimates. The 461 decision records of the audit and the 1,088 of the
search come from different steps of the work, and we did not work out the difference.

The window was 8 days. A longer one might show something else. After it, we set the records to be kept for 30 days.

## Details

- The most opened single documents were our design system (294 times) and the description of the architecture (262
  times). One spec, on how the instructions for agents improve themselves, was opened 271 times and gave about 1 MB
  of text.
- Agents also searched the folder of records by hand 193 times.
- The instructions that every session loads at its start came to 19,743 bytes.

## Sources

- The records of 232 agent sessions from 11 to 19 December 2026, as the main session summarized them for this post.
  They are not public.
- [#4690](https://github.com/wlsdks/ontology-atlas/pull/4690): the warning in the search, the hidden bug and the
  marks on the specs.
- Decision 5b7d268c: the step that a later decision had replaced.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-19, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said that 27 specs stayed drafts. The merged change (73cbd29c69) leaves 30 of 95 specs marked as drafts: 28 that its own branch held and 2 that `main` had gained meanwhile.
