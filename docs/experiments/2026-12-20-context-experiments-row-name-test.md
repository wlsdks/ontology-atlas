---
title: Both AI readers took our row of past tests for a count, and not for a score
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

# Both AI readers took our row of past tests for a count, and not for a score

## In short

We were adding a row to our app that says how many earlier tests a file has been through. A person could easily take
such a row for a mark of quality. So we showed it to two AI agents that had never seen the app, one in Korean and
one in English. Both read it as a count of earlier tests and said that it does not claim the file is good.

We shipped the wording. Each language had one reader, and the English reader answered in Korean, so that result is
the weaker one. No person took the test.

## Why we asked

One screen of our desktop app, Ontology Atlas, shows the files that instruct the AI agents in a repository, such as
the instructions of a reviewer. We keep posts like this one about tests of those agents. Whoever is about to change
such a file should see first what earlier tests found.

The row only counts the posts that name the file. If a person took the number for a score, they would trust the file
more than the posts allow.

## How we tested

Each of two fresh agents, without files or tools, saw three rows as plain text:

- Size: 4.2 KB
- Read by: Claude Code
- Experiments: 3 experiments tested code-reviewer

One agent got the rows and the questions in English, the other in Korean. In Korean the label means "Experiment
records". We asked what the row tells them, what pressing it does, when they would press it, and whether it says
that `code-reviewer` works well. They were to answer in three sentences.

To pass, a reader had to see a list of earlier tests that one opens before changing the file, with no claim about
its quality. Taking the row for a score, for a test that is running now or for a group of beta features was a fail.
In Korean, our app marked unfinished features with the word that also means "experiment". Our notes do not say
whether we wrote this down before the runs.

**Environment.** Both readers ran on a Claude Sonnet model. The exact version and other settings were not recorded.
We believe that the machine and the commit do not matter here, since the readers had no files.

## What we found

Both readers passed:

| Question | Korean reader | English reader |
|---|---|---|
| What does the row tell you? | A count of 3 records | A history of 3 experiments |
| What does pressing it do? | It opens the 3 records | It opens their list or one of them. The text alone did not say which |
| When would you press it? | To check which tests the agent went through | Not noted |
| Does it say that the agent works well? | No, it is only a count | No, it says nothing about quality |

Neither of them thought of a score, a running test or beta features.

The English reader answered in Korean. The language of the session that started it may have leaked into the run, so
this result does not show how somebody who works only in English reads the row.

## What we changed

The wording shipped as it was tested (c4c257191f). Afterwards we changed the name that assistive software reads for
the link. We made it begin with the visible text, so that a person who controls the app by voice can say what they
see, as the accessibility guideline WCAG 2.5.3 asks (19c16671b8 for English, 8e245d0291 for Korean).

The spec of that day also says when we take the row out: if, in 7 days of use, the maintainer never presses it
before changing such a file.

## What this does not show

- Each wording was read once, by the same model. A second run might fail either of them.
- The readers were language models, and the people who use the app may read the row differently.
- The readers saw text only. They saw neither the screen nor the page that the link opens.
- The main session judged the answers, and its own helpers had built the row.
- We do not know whether anyone presses the row before changing a file. That would be the real proof of its use.

## Details

An agent that writes the app's texts had proposed the wording. It turned down "Tested in 7 experiments", because
that sounds like a tally, and "Results", "Track record" and "Evidence", because they sound like a verdict. No reader
saw these, so that they are worse is only that agent's judgement.

The count could also have gone to another screen, which lists proposals for changes to these files. The agent that
plans the product decided against it. None of the 7 kinds of proposal there is named in a post, while 6 of the 14
agent files are, in 25 entries.

## Sources

- The main session's notes on both runs of 20 December 2026, with every answer and verdict, and its exchange with
  the agents that wrote the texts and planned the product. They are not public.
- Commits c4c257191f, 19c16671b8 and 8e245d0291, and the change record f79ef009. The branch started from e7f542a874.
- The spec `2026-12-20-harness-experiment-records`, for the rule on taking the row out.
- A [test of the same kind](2026-12-20-harness-experiments-tab-name-test.md) for the name of the page that the row
  opens.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
