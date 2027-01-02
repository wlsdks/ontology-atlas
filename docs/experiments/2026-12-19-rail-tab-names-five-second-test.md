---
title: AI readers understood the tab name Review 3 of 3 times; no name explained another tab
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

# AI readers understood the tab name Review 3 of 3 times; no name explained another tab

## In short

The maintainer could not tell what three tabs of our app do, so we tried new names on AI agents that had never seen
it. "Review" was read correctly in all 3 of its readings. For a tab that shows a project by its business areas,
"Domains" worked too. For the third tab we tried four names, the current one among them, and none told its reader
that an agent checks the listed lines against the code.

That tab became part of Review, where a sentence said what it does. Each set of names was shown once, to one
language model, and no person took the test. Our record describes only two of the three readings of "Review".

## Why we asked

Down the left side of our desktop app, Ontology Atlas, runs a column of tabs. The maintainer could not tell what
three of them did: Unknowns, Recheck and Overview.

Unknowns had the hardest job to explain. The app holds a map of a codebase, and when an AI agent writes a page of
it, the agent also lists what it is not sure of. The tab gathered those lines, so that an agent could check them
against the code and a person could answer the questions among them. In our own map, 143 of 144 open lines were
still marked as not read, and the one question for a person had waited 15 days. When the tab was added, we had
written down that a question left unanswered for two weeks would mean the tab had failed.

## How we tested

We gave agents running on Sonnet only the list of tab names, in Korean with the English beside it, and no files. We
asked three things: what does each screen do, when would you open it, and which name are you least sure of? This
post gives the English names.

Four sets of names were tried, one reader for each. Besides the current names there were the first choice and the
second choice of an agent that writes the app's texts, and the choice of an agent that plans the product. In a later
round we showed a name together with the first sentence of its screen. Two more names for Overview were tried on
their own.

**Environment.** The exact model version and the machine were not recorded.

## What we found

### One name worked each time

Recheck was half understood. Its reader expected to check the map against the code again, and wondered whether the
tab was a queue for approvals. The new name did better. One reader of "Review" said that it is the place to approve
or reject what an agent changed, to be opened when the agent says it is done. We counted that as right. Our notes
count all 3 readings of the name as correct, but describe only two of them.

### No name said what Unknowns does

A good name would have said that an agent checks these lines against the code. None did. "Least sure of this one"
means that the reader, asked which name it was least sure of, picked this one:

| Name | What the reader took it for |
|---|---|
| Unknowns (the current name) | Either a list of gaps or a box for questions. Least sure of this one |
| Open questions | Questions that a person must answer. Least sure of this one |
| Gaps | Gaps in the map, which is close, but perhaps gaps in the tests |
| Unverified | Unclear whether meaning, code or tests; overlaps with Review |

### Domains was the clearest name for Overview

The tab shows a project by its business areas. "Project" stood in two of the four sets, so it had two readers:

| Name | What the reader took it for |
|---|---|
| Overview (the current name) | A dashboard of the project, which is close |
| Summary | A dashboard, so no better |
| Project | Both took it for something for picking a repository. One was least sure of this name |
| Structure | A tree of folders, which is wrong. Only the first sentence of the screen put it right |
| Domains | Business areas such as payments or orders, which is correct |

With the first sentence of its screen, the reader of "Domains" also found a second use, which is to see where the
map and the code have drifted apart.

## What we changed

- Recheck became Review.
- Unknowns became a tab inside Review, named Unverified. Its first sentence said what no name could.
- Overview became Domains.

The maintainer decided to fold Unknowns into Review, and turned down the Korean word for "overview". The change is
merged (#4692), with a decision record (25afd00f).

## What this does not show

One reading for each name in a set is thin evidence, and it says nothing about how much answers vary. The readers
were language models, and the people who use the app may read the names differently.

The test shows whether a name is understood. It does not show whether anyone uses the tabs more under their new
names, or whether the open lines now get checked.

## Details

"Changed" was also tried for Recheck, in the same set as "Gaps" and "Project". Its reader confused it with a
comparison of files in version control. The sets were:

| Set | Unknowns | Recheck | Overview |
|---|---|---|---|
| Current names | Unknowns | Recheck | Overview |
| First choice of the writing agent | Open questions | Review | Summary |
| Second choice of the writing agent | Gaps | Changed | Project |
| Choice of the planning agent | Unverified | Review | Project |

"Review" stands in two of these sets. We did not note which test gave its third reading.

## Sources

- The records of the tests of 19 December 2026, as the main session summarized them for this post. They are not
  public.
- [#4692](https://github.com/wlsdks/ontology-atlas/pull/4692): the new names, their spec and decision 25afd00f.
- Decision 5b7d268c: what would show that the Unknowns tab had failed.
- Our own map on 19 December 2026: the 143 of 144 lines and the 15 days.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-19, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
