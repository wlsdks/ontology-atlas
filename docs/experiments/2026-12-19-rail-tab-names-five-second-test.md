---
title: Five-second name tests for three rail tabs
doc_type: experiment
status: historical
area: naming
id: 2026-12-19-rail-tab-names-five-second-test
date: 2026-12-19
subjects:
  - Unknowns tab
  - Recheck tab
  - Overview tab
  - content-designer
  - product-planner
method: five-second-test
metrics:
  name_sets_tested: 4
  overview_replacements_tested: 2
  shots_per_set: 1
  review_correct_readings: 3
  review_readings: 3
  open_uncertainty_lines: 144
  uncertainty_lines_in_one_state: 143
  human_question_wait_days: 15
verdict: adopted
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4692
  - docs/specs/2026-12-19-nav-names-ade.md (in PR 4692)
  - decision 25afd00f (in PR 4692)
  - decision 5b7d268c
---

# Five-second name tests for three rail tabs

## Question

Can a reader with no context tell what three rail tabs do from their names
alone: Unknowns, Recheck and Overview? And
if not, which replacement names can they read correctly?

## Why it mattered

The owner could not tell what these three tabs did. Atlas is framed as an ADE,
an IDE for AI agents, in which Map and Harness are the primary tabs, so every
other tab name has to say its job at a glance. The vault itself showed the
Unknowns tab was not working as a destination: 143 of 144 open Uncertainty
lines sat in one state, and the single question waiting for a person had waited
15 days. That met the falsifier of decision 5b7d268c, which had created the
destination.

## Method

Fresh general-purpose agents (Sonnet) with no files were shown only the rail
labels, Korean with English, and asked of each label: what does this screen do,
and when would you open it? Each was then asked which label it was least sure
of. Each name set was tested once. A later round showed the label together
with the tab's lead sentence.

Four sets were tested:

1. The current names: Unknowns / Recheck / Overview.
2. The content-designer's pick: Open questions / Review / Summary.
3. The runner-ups: Gaps / Changed / Project.
4. The product-planner's pick (the agent was called spec-writer at the time):
   Unverified / Review / Project.

Two replacements for Overview were tested separately: Domains and Structure.

This post gives each Korean label by its English gloss, the English the
readers were shown beside it.

## Results

- **Current names.** Unknowns split between "a list of gaps" and "a question
  box", and was the label the reader was least sure of. Recheck read as
  "re-verify the map against the code", which is half right; the reader
  thought it might be an approval queue. Overview read as a project dashboard,
  which is close.
- **Content-designer's pick.** Review was read correctly: "approve or reject an
  agent's changes; open it when the agent says it is done". Open questions read
  as "questions a person must answer" and missed that an agent checks the lines
  against code; it was the least-sure label. Summary read as a dashboard, no
  better than Overview.
- **Runner-ups.** Gaps came close ("gaps in the map") but could read as test
  gaps. Changed was confused with a Git diff. Project read as a repository
  picker or something Git-related, and was the least-sure label.
- **Product-planner's pick.** Unverified was ambiguous (meaning? code? tests?)
  and overlapped with Review. Review was read correctly again. Project again
  read as a repository picker.
- **Overview replacements.** Domains read as "business areas (payments, auth,
  orders)", which is correct; with its lead sentence the reader also found the
  drift-check use. Structure first read as a folder or module tree, which is
  wrong, and was corrected only by the lead sentence.

Review was read correctly in all 3 of its readings. No standalone name for the
Unknowns tab carried its mechanism, "an agent checks these lines against the
code".

## What we changed

- Recheck became Review.
- Unknowns folded into Review as a tab named Unverified. Its lead sentence
  carries the mechanism, and the Review container carries the context the name
  alone could not.
- Overview became Domains. The owner chose the fold and rejected the Korean
  word for Overview itself.

The change is PR #4692 with its spec and decision 25afd00f; at the time of
writing the pull request was still open.

## What it does not show

- Each set was shown once, to one fresh agent. This is thin evidence: one
  reading per label, no variance, and no human readers.
- The readers were language models, not the people who use Atlas.
- The test measures whether a name is understood, not whether the renamed tabs
  get used. Whether Unverified lines now move out of their one state is not
  measured here.

## Sources

- Name-test transcripts of the lead session on 2026-12-19, summarized in the
  lead's facts for this post.
- [PR #4692](https://github.com/wlsdks/ontology-atlas/pull/4692): the renames,
  the nav-names spec and decision 25afd00f.
- Decision 5b7d268c, whose falsifier the uncertainty counts met.
- The 143 of 144 lines and the 15-day wait were read from the repository's own
  vault on 2026-12-19.
