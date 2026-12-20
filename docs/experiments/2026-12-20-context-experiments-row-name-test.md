---
title: "Context's Experiments row: 2 of 2 readings right"
doc_type: experiment
status: historical
area: naming
id: 2026-12-20-context-experiments-row-name-test
date: 2026-12-20
subjects:
  - Harness Context Experiments row
  - content-designer
method: five-second-test
metrics:
  arms: 2
  runs_per_arm: 1
  passes: 2
  fails: 0
verdict: adopted
links:
  - docs/specs/2026-12-20-harness-experiment-records.md (Revisions; Later 1)
  - docs/records/changes/2026-12-20-context-links-to-experiments-f79ef009-3d82-46ab-8723-f009c4401551.md
  - commit c4c257191f (the row), 19c16671b8 and 8e245d0291 (its accessible names)
---

# Context's Experiments row: 2 of 2 readings right

## Question

Harness › Context's inspector gains a row for an agent file that experiment
records name as a subject. Does its wording read as a list of earlier records
about that agent, or as a score or verdict? Both arms passed, one run each:
the Korean and the English-prompt reader each took the row for a count of
earlier test records and said it makes no claim that the agent works well.
The English arm is weaker: its reader answered in Korean.

## Why it mattered

The row exists so that a person or agent reads what earlier tests found
before editing an agent's brief. A row read as a score would invite trust the
records do not give; the row only counts records naming the file.

The product-planner chose this form over showing experiment records beside
Improve's proposals: no record subject names any of Improve's 7 kinds, while
6 of the 14 agent files are exact subjects, in 25 entries.

## Method

The candidates came from a content-designer brief. It recommended the label
"Experiments" and the link "{n} experiments tested {subject}"; in Korean, the
label glossed "Experiment records" and a link that counts the records whose
test subject is the file's name. It rejected "Tested in 7 experiments" as
reading like a tally, and "Results", "Track record" and "Evidence" as
implying a verdict. Those rejected labels were not put to readers.

Each arm was one fresh general-purpose agent with no tools and no files,
asked for three sentences. Each saw the row "Experiments: 3 experiments
tested code-reviewer" beside the rows "Size: 4.2 KB" and "Read by: Claude
Code". One arm ran in English; the other in Korean with the Korean strings.

Each reader was asked what the row tells them, what pressing it does, when
they would press it, and whether it says code-reviewer works well.

- **Pass:** a list of earlier test records about code-reviewer, opened before
  editing it, and no quality claim.
- **Fail:** a score, a test running now, or a collection of beta features.

The lead recorded each verdict against these criteria; the record does not
say whether they were written before the runs.

Environment: each reader ran on a Claude Sonnet model; the lead's record
gives no model version and no other settings. The post predates the
`environment` frontmatter requirement. With no files or tools, we believe the
machine and commit do not affect the reading. The branch forked from commit
e7f542a874. Runs: one per arm, 2 in total, on 2026-12-20, before the row
shipped.

## Results

| Arm | What the row tells | What pressing does | When pressed | Says it works well? | Verdict |
|---|---|---|---|---|---|
| Korean | A count of 3 records | Opens the 3 records | To check which tests the agent went through | No; a count only | Pass |
| English prompt | A history of 3 experiments | Goes to their list or detail; the reader could not be sure which from the text alone | Not separately recorded | No; nothing about quality | Pass |

No reader read a score, a test running now or beta features.

The English-prompt reader answered in Korean. The session language may have
leaked into the run, so this arm does not show how a reader who works only
in English reads the row.

## What we changed

The wording was adopted as recommended and shipped on this branch in commit
c4c257191f, with a change record (f79ef009). After the product-planner's
review of the result, the accessible names were changed to begin with the
visible text, so a voice user can say what they see (WCAG 2.5.3, Label in
Name): commits 19c16671b8 (English) and 8e245d0291 (Korean). The spec's
Later 1 records the build and its falsifier.

## What it does not show

- **One run per arm, one model.** Each wording was read once by the same
  Sonnet model; there is no variance, and a second run could fail either arm.
- **Agents, not people.** The readers were language models, not the people
  who use Atlas.
- **Labels without the screen.** No reader saw the rendered inspector or the
  tab the link opens.
- **The English arm answered in Korean.** Its pass is weaker evidence for
  English than the Korean arm's is for Korean.
- **The author built what was measured.** The verdicts came from the lead
  whose team built the row.
- The rejected labels were never tested; that they read worse rests on the
  content-designer's judgement.
- It measures understanding, not whether anyone presses the row before
  editing a brief, the spec's falsifier.

## Sources

- The lead's record of the name-test runs for this post: every reading and
  verdict.
- The content-designer brief in the same session: the candidates and the
  rejected labels with their reasons.
- The product-planner's choice in the same session: the 7 Improve kinds, and
  the 6 of 14 agent files that are subjects in 25 entries.
- Commits c4c257191f, 19c16671b8 and 8e245d0291 on this branch, and change
  record f79ef009.
- [Experiments tab name: 2 of 3 labels read right](2026-12-20-harness-experiments-tab-name-test.md),
  the earlier test of the same method on the tab this row opens.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
