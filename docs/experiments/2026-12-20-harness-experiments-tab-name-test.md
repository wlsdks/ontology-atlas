---
title: "Experiments tab name: 2 of 3 labels read right"
doc_type: experiment
status: historical
area: naming
id: 2026-12-20-harness-experiments-tab-name-test
date: 2026-12-20
subjects:
  - Harness Experiments tab
  - content-designer
method: five-second-test
metrics:
  arms: 3
  runs_per_arm: 1
  passes: 2
verdict: adopted
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4752
  - decision dce9a005-4c51-4684-b541-59a1b90d9a3e (in PR 4752)
  - docs/records/changes/2026-12-20-harness-experiments-tab-f6ba9234-89ee-4b59-badc-26edf1ee324f.md
---

# Experiments tab name: 2 of 3 labels read right

## Question

Which label tells a reader with no context that a new Harness tab holds the
records of earlier experiments? Two of three labels passed, each in one run:
the Korean label glossed "Experiment records", and the English "Experiments"
with its lead sentence. The Korean label glossed "Experiments" alone was read
as a collection of beta features, the misreading the content-designer had
predicted.

## Why it mattered

The tab lists the posts in this folder so that an agent or a person reads what
an earlier test found before changing what it tested. A label read as "beta
features" sends the reader to the wrong place. The app already uses the Korean
word for "Experiments" in its Experimental badge, which is why the
content-designer flagged the bare word.

## Method

Each arm was one fresh general-purpose agent, given the labels only, with no
files and no tools, and asked for three sentences: what the screen shows and
when one would open it. The candidates came from a content-designer brief. The
Korean labels are given here by their English gloss.

- **Arm A, Korean.** The rail (Map, Harness, Wiki, Agents, Review, Git®) and
  the Harness tabs Improve, Context, Guardrails, Checks, Conflicts and the
  candidate, glossed "Experiment records".
- **Arm B, Korean.** The same lists with the candidate shortened to the word
  glossed "Experiments" alone.
- **Arm C, English.** "Experiments" with a lead sentence: what earlier tests
  found about this repository's agents and checks, as each record in the
  experiments folder states it; read one before you change what it tested. The
  reader was also asked whether Atlas runs the tests itself.

Each verdict (pass or weak) is the one the lead recorded for the reader's
answer against the tab's job.

Environment: each reader ran on a Claude Sonnet model; the lead's record
gives neither the model version nor any setting beyond the ones above. With
no files or tools, we believe the machine and the commit do not affect the
reading. Runs: one per arm, 3 in total, before PR #4752 landed on 2026-12-20.

## Results

| Arm | Label | Reading | Alternatives named | Confidence | Verdict |
|---|---|---|---|---|---|
| A | "Experiment records" (Korean) | A list recording harness experiments one by one, what changed and the resulting metrics; opened before proposing or applying a harness change in Improve | An agent session run history; a Keep or reject decision log | Medium | Pass |
| B | "Experiments" alone (Korean) | A place that records and compares results after changing the harness | A beta or experimental features collection; an A/B testbed | Medium | Weak |
| C | "Experiments" plus lead (English) | A read-only archive of past test results, opened before changing an agent setup, guardrail or check | None recorded | Medium | Pass |

Arm B's main reading was close, but its first alternative is the beta-features
misreading. Asked whether Atlas runs the tests, arm C's reader said the
wording implies it does not, which matches the tab.

No reader was more than medium in confidence.

## What we changed

PR #4752 shipped the tab as "Experiments" in English and the label glossed
"Experiment records" in Korean, with decision dce9a005 and a change record.
The verdict is adopted.

## What it does not show

- **One run per arm.** Each label was read once by one reader; there is no
  variance, and a second run could read arm B as a pass or arm A as weak.
- **One model.** Every reader was the same Sonnet model.
- **Agents, not people.** The readers were language models, not the people
  who use Atlas.
- **Labels without the screen.** No reader saw the rendered tab, its rows or
  its place in the Harness view.
- **Unequal arms.** Arm C had a lead sentence and arms A and B did not, and
  arm C was in another language, so its pass is not comparable with A's.
- **The author built what was measured.** The verdicts come from the lead,
  whose team also built the tab.
- The test measures whether a name is understood, not whether the tab is
  opened before a change.

## Sources

- The lead session's name-test transcripts, summarized in the
  lead's record of the runs for this post: every reading, alternative,
  confidence and verdict.
- The content-designer brief in the same session: the candidates and the
  predicted beta-features misreading.
- [PR #4752](https://github.com/wlsdks/ontology-atlas/pull/4752): the tab,
  decision dce9a005 and the change record.
- [Five-second name tests for three rail tabs](2026-12-19-rail-tab-names-five-second-test.md),
  the earlier test of the same method.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.
