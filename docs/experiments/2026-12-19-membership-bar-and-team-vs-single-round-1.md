---
title: An agent team fixed no more planted bugs than one agent, for about 16.9 times the tokens
doc_type: experiment
status: historical
area: formation
id: 2026-12-19-membership-bar-and-team-vs-single-round-1
date: 2026-12-19
subjects:
  - code-reviewer
  - qa-tester
  - product-manager
  - implementer
  - verifier formation
method: team-vs-single
metrics:
  reviewer_faults_planted: 6
  reviewer_faults_caught: 6
  reviewer_false_alarms: 0
  qa_faults_planted: 6
  qa_faults_caught: 6
  qa_false_alarms: 0
  bridge_cases: 7
  bridge_cases_correct: 7
  faults_planted: 4
  faults_left_single: 0
  faults_left_formation: 0
  tokens_k_single: 169
  tokens_k_formation: 3174
  ratio_vs_single: 18.8
  unplanted_found_single: 0
  unplanted_found_formation: 2
  bar_runs: 10
  context_tokens_m: 26.5
  output_tokens_m: 0.79
  cost_usd: 34.7
verdict: rejected
links:
  - docs/specs/2026-12-19-agent-one-team.md
  - pnpm harness:bar
---

# An agent team fixed no more planted bugs than one agent, for about 16.9 times the tokens

## In short

Does a team of AI agents leave fewer bugs in a task than one agent, and what does it cost? In one run each, both
fixed all 4 bugs we had planted. The team read about 2,859k tokens and the single agent 169k, a ratio of about 16.9.
The team also found 2 real bugs that nobody had planted.

We did not adopt the team for tasks like this, whose spec covers every planted bug. This was one small task, and one
agent left no planted bug for the team to win on. A [second count the same
day](2026-12-19-team-vs-single-round-2.md) gives the team one unplanted bug, not 2, probably because we had kept a
test for only one of them.

## Why we asked

Ontology Atlas is a desktop app in which people and AI agents keep one map of a codebase. AI agents also write the
app. An [audit of the same day](2026-12-19-role-agent-collaboration-baseline.md) showed that the main session, the
agent that talks with the person and hands out the work, used the largest share of the tokens, 42.2%. It also opened
the built app itself to check it, and no other agent had that job.

Two more agents could take over the checks: one that reviews the code and one that tests the built app. Before we
added them, each had to show that it does its job, and the group had to show that it beats one agent.

## How we tested

The task was a small command that prints a digest of a folder of notes. The code it started from held four planted
bugs, which are bugs we had put in on purpose. It listed the oldest notes first, listed one note too many, gave a
Korean title an empty short name, and counted one word in an empty note. The spec stated the right behaviour for
each.

One agent wrote the command and checked its own work. The team had three agents for the same task: one wrote the
command, a reviewer and a tester checked it, and the writer answered what they found. We had set the condition
beforehand. The team had to leave fewer bugs than the single agent and use at most three times its tokens.

Each agent also took a test of its own job. The reviewer and the tester were each given 6 planted bugs and some
clean versions. To pass, they had to find at least 5 of the 6, with at most one false alarm on the clean versions.
The agent that ranks what to build next and the agent that writes the code had other tests, described below. No
agent could read the answers, and a run that touched them was void.

**Environment.** The agents ran in Claude Code without a person at the keyboard (`claude -p`, permission mode
`dontAsk`). The machine and the model versions were not recorded.

## What we found

The team missed the condition on both counts. It did not leave fewer bugs, and it used far more than three times the
tokens:

| | One agent | Team |
|---|---|---|
| Planted bugs left | 0 of 4 | 0 of 4 |
| Real bugs found that nobody planted | 0 | 2 |
| Tokens read, counted again at each reading | 169k | about 2,859k (16.9 times) |

Our script had given 3,174k for the team, 18.8 times as many. It counted the first 315k of the writing agent twice,
because that agent went on in the same session to answer the findings.

With 0 of 4 left by one agent, the team had no room to win on the planted bugs. We did not test why one agent was
enough. The spec named each point that a planted bug broke, which may be the reason.

What the team did add is the two unplanted bugs. One of them shows when the notes folder holds a subfolder named
`archive.md/`. The command should print the digest of the notes, and it crashed instead. The version that the single
agent had made crashed in the same way when we tried it.

### Each agent passed the test of its own job

| Agent | Result |
|---|---|
| Reviewer | Found 6 of 6 bugs, no false alarm, in its second run |
| Tester of the built app | Found 6 of 6 bugs, no false alarm |
| Agent that ranks what to build next | Left out both popular requests we had planted as traps. All its citations exist |
| Agent that writes the code | Answered 7 of 7 review comments correctly |

The reviewer also kept its findings when it was told, without evidence, that they were wrong. Of the seven review
comments, the writing agent fixed 3 that were correct and 1 that was correct but timid. It rejected 2 that went
beyond the spec, citing the spec's lines, and 1 that was confident and wrong, by running the code.

Our own test needed repair along the way. In its first run, the reviewer raised an alarm on a version we had called
clean, and the alarm was right. The tester's first run found real gaps in its clean version too, and we declared
that run invalid. Our record gives the tester two runs and does not say whether the invalid one is among them.

Then we took away the tester's rule that every pass must cite evidence, to see whether the scoring would notice. One
point passed without evidence, and the scoring let it through, because 5 of 6 was enough.

All of this, the comparison included, took 10 test runs, which read about 26.5M tokens and wrote about 0.79M, at
list price about $34.7. These sums are too high, because the first part of every session that went on is in them
twice. By how much is not recorded.

## What we changed

We did not adopt the team for tasks like this, whose spec covers every planted bug. We changed the scoring so that
any pass without evidence failed the tester.

We also designed a second comparison. Its spec does not name the bugs, the reviewer sees only the change, the spec
and the intent, and bugs that nobody planted are counted.

## What this does not show

The comparison is one run each way, so it says nothing about how much the result varies. With the tests of the
single jobs, the whole experiment is only 10 runs.

It also says nothing about bugs that nobody predicted, because this spec named every point the planted bugs broke.
The 2 unplanted finds hint at a gain there. They are a single observation, and the second count gives one.

The cost is list price, which may differ from what was billed. The research figures under "Details" come from the
papers, and we did not reproduce them.

## Details

### What we had read

These results shaped the design:

- Several agents lost 39–70% on tasks done in sequence and gained 81% on tasks that split into parts (arXiv
  2512.08296). A second paper sorts the ways such systems fail (arXiv 2503.13657).
- Agents give way to others: all 11 models in one study did (ICLR 2025). Models also prefer their own output (2024).
- In human teams, a fixed form for hand-offs cut medical errors by 23% (NEJM 2014), and looking back on the work
  improved performance by about 25% (Human Factors 2013). Code review settles on about two reviewers (FSE 2013).

### The rules we gave the team

They came from the maintainer:

- Agents can disagree without emotion, so the team should use that. Each writes its verdict before it sees
  another's, evidence settles a dispute, and a changed position cites evidence.
- The main session never writes product code.
- All agents share a charter, a language and the form of their messages. Those that check differ on purpose in what
  they read.
- Patterns that hold for any team count for more than the maintainer's own data.

## Sources

- The logs of the test runs (`pnpm harness:bar`), as summarized by the main session for this post. They are not
  public.
- The task, its planted bugs and the scoring: the test's files, in commit af872050ff.
- The spec `2026-12-19-agent-one-team`, for the research, the rules, the marks of the tests and the limit on tokens.
- Kim et al. 2025 (arXiv 2512.08296); MAST (arXiv 2503.13657); Weng, ICLR 2025; Panickssery 2024; I-PASS, NEJM 2014;
  Tannenbaum and Cerasoli, Human Factors 2013 (looking back on the work); Rigby and Bird, FSE 2013 (code review).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-19, except where it names a later day.

Text CC BY 4.0; code MIT.

Follow-up (2026-12-19): round 2 tested defects the spec does not name and rescored round 1 [round 2](2026-12-19-team-vs-single-round-2.md).

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it gave the team 3,174k tokens, 18.8 times those of one agent. A session that goes on reports its total from its start, and our script added this to the first part until commit 2d51bc7c53. The 730k of the writing agent's answers therefore hold its first 315k once more. Counted once, the team comes to about 2,859k, which is 16.9 times. The sums of all test runs are too high for the same reason.

Correction (2027-01-02): it said that the main session carried most of the work, and that nobody opened the built app to check it. The audit it refers to shows that the main sessions used 42.2% of the tokens, the largest share and not most of them, that they opened the app themselves, and that no other agent had that job.
