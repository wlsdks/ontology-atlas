---
title: AI readers understood two of our three tab labels; one word alone hinted at beta features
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

# AI readers understood two of our three tab labels; one word alone hinted at beta features

## In short

Our app was to get a tab that lists earlier experiments, and its name had to say so. We tried three labels on AI
agents that had never seen the app, one agent for each. In Korean, "Experiments" alone left room for a wrong guess,
a collection of beta features. "Experiment records" did not, and in English "Experiments" passed together with a
sentence that explains it.

The tab shipped with those two labels. Each was read once, by a language model that was only fairly sure of its
answer. A second run could turn out differently.

## Why we asked

We write up each test of our AI agents in a post like this one, and our desktop app, Ontology Atlas, was to list
those posts in a new tab. Whoever wants to change an agent or a check can then read first what an earlier test
found. The tab belongs to a screen called Harness, which shows the files and checks that guide the agents in a
repository.

The name could send people to the wrong place. In Korean, the app already marked unfinished features with the same
word that means "experiments". The agent that writes the app's texts therefore warned that "Experiments" alone would
be read as a list of beta features.

## How we tested

Each of three fresh agents, without files or tools, saw the labels of our app as text. In three sentences, each had
to say what the screen shows and when one would open it.

- The first saw our main tabs (Map, Harness, Wiki, Agents, Review, Git®) and the tabs of the Harness screen
  (Improve, Context, Guardrails, Checks, Conflicts) in Korean. The new tab was called "Experiment records".
- The second saw the same lists with the new tab called "Experiments".
- The third saw "Experiments" in English, with the sentence that stands at the top of the tab. It says that the tab
  holds what earlier tests found about this repository's agents and checks, and that one should read a record before
  changing what it tested. We also asked this reader whether the app runs the tests itself.

The main session judged each answer against what the tab is for. This post gives the Korean labels in English.

**Environment.** All readers ran on a Claude Sonnet model. The exact version and other settings were not recorded.
We believe that the machine and the commit do not matter here, since the readers had no files.

## What we found

Two labels passed, and the bare Korean word was judged weak:

| Label | What the reader took the tab for | What else it might be | Judged |
|---|---|---|---|
| "Experiment records", Korean | A list of experiments one by one, with what changed and the numbers that came out | A history of agent sessions, or a log of decisions to keep or reject | Pass |
| "Experiments", Korean | A place that records and compares results after a change | A collection of beta features, or a place for A/B tests | Weak |
| "Experiments" with its sentence, English | An archive of earlier results that one can only read | Nothing noted | Pass |

The reader of the weak label came close with its first answer. Its next guess was the one we had been warned about.

The first reader would open the tab before proposing or making a change to the files that guide agents. The third
would open it before changing an agent's setup or a check. It also said that the sentence implies that the app does
not run the tests, which is right. No reader was more than fairly sure.

## What we changed

The tab shipped as "Experiments" in English, with its sentence, and as "Experiment records" in Korean (#4752). A
decision record, dce9a005, stands beside it.

## What this does not show

- Each label was read once, by the same model. Another run might call the weak label good or a good one weak.
- The readers were language models, and the people who use the app may read the labels differently.
- The third reader had a sentence to go by and the first two had none, and its language was another. Its result
  cannot be compared with theirs.
- Nobody saw the tab on a screen, with its rows and its place beside the others.
- The main session judged the answers, and its own helpers had built the tab.
- We do not know whether anyone opens the tab before changing something.

## Sources

- The main session's notes on the 3 runs, with every reading, guess and verdict, and the proposal of the agent that
  writes the app's texts. They are not public.
- [#4752](https://github.com/wlsdks/ontology-atlas/pull/4752): the tab, decision dce9a005 and the change record. It
  was merged on 20 December 2026, after the runs.
- An [earlier test of the same kind](2026-12-19-rail-tab-names-five-second-test.md), for three other tabs.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said at its start that the bare Korean label was read as a collection of beta features. By its own table, the reader named that only as another possibility, after a first answer that was close.
