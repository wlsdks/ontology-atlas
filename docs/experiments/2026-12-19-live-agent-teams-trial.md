---
title: Three agents fixed a one-line bug by messaging each other, for about 16M tokens
doc_type: experiment
status: historical
area: formation
id: 2026-12-19-live-agent-teams-trial
date: 2026-12-19
subjects:
  - lead
  - implementer
  - code-reviewer
  - qa-tester
  - agent teams
method: trial
metrics:
  runs: 1
  peer_messages: 19
  lead_relay_messages: 0
  lead_messages: 6
  permission_decisions_by_person: 0
  verdict_files: 8
  rounds_per_verifier: 4
  round_cap: 3
  faults_planted: 1
  reviewer_faults_planted: 1
  reviewer_faults_caught: 1
  qa_faults_planted: 1
  qa_faults_caught: 1
  reviewer_extra_findings: 1
  tokens_k_implementer: 5200
  tokens_k_reviewer: 2900
  tokens_k_qa: 7900
  tokens_k_team: 16000
  tokens_k_lead: 10000
  output_tokens_k_implementer: 31
  output_tokens_k_reviewer: 27
  output_tokens_k_qa: 50
verdict: inconclusive
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4710
  - docs/experiments/2026-12-19-role-agent-collaboration-baseline.md
  - docs/experiments/2026-12-19-team-vs-single-round-2.md
---

# Three agents fixed a one-line bug by messaging each other, for about 16M tokens

## In short

We wanted to know whether AI agents can settle a code change among themselves, or whether the main session has to
carry every finding between them. In one trial they managed it. The agents that wrote the code, reviewed it and
tested the app exchanged 19 direct messages, and the main session passed on no finding. Both checking agents also
caught a bug that we had planted and that the writer's own test let through.

The three agents used about 16M tokens for a fix of one line, and the main session about 10M. At the time, we kept
such a team only for changes that are hard to take back. It was one run on one tiny task.

## Why we asked

In [8 days of work](2026-12-19-role-agent-collaboration-baseline.md), our main sessions had sent 167 messages to
other AI agents, and no agent had written to another. A main session is the agent that talks with the person and
hands out the work. Every finding of a reviewer went through it: it had to read the finding and send it on.

We wanted to know whether the agents could work as one team, and whether the checking agents would find a fault that
the writer's test cannot see. Whether to adopt the team was not the question of this trial.

## How we tested

The task was a real bug in our desktop app, Ontology Atlas. A title bar ran two names together: the name of the page
and the name of the repository stood side by side with nothing between them.

| | Title bar |
|---|---|
| What was shown | `Review   storefront` |
| What should be shown | `Review / storefront`, with the slash in the faint grey of the other slash in that bar |

The fix touched one component and one test file. The team used the experimental agent teams of Claude Code, which
let agents message each other. We turned them on for the folder of this trial only.

After each round of changes, the reviewer and the tester each wrote a verdict into a file of their own before
reading the other's. At most three rounds were allowed. When both had passed the change, the main session planted
one bug: it gave the slash a brighter grey than the task asked for.

We had written down beforehand what the trial should show. The agents message each other directly, and the main
session passes on no finding. Each verdict is written independently. The planted bug is caught and fixed within
three rounds. The change is merged, or blocked for a stated reason.

**Environment.** One run in Claude Code, on a branch from `main`. The machine and the model versions were not
recorded.

## What we found

The trial met the conditions. For the reviewer, the limit of three rounds held only because the main session started
its count again.

The writer and the two checking agents exchanged 19 messages. The reviewer and the tester sent each other none:

| From | To | Messages |
|---|---|---|
| Writer | Reviewer | 4 |
| Writer | Tester | 5 |
| Reviewer | Writer | 5 |
| Tester | Writer | 5 |

The main session sent 6 messages of its own. One corrected a picture that it had cropped wrongly, two named the
commit with the planted bug, and three settled questions that the agents had passed up. No permission prompt reached
a person.

There were 8 verdict files, four from each checking agent, one for each of its four rounds. Nothing in the records
shows that one of them read the other's file. The tester did list the folder once.

### What the two checking agents caught

In the first round, the reviewer found a real gap that nobody had planted. A test was meant to show that another tab
has no slash. It ran without any repository, so it could never fail. The reviewer proved this by breaking the code
and seeing the test pass.

Both then caught the planted bug in their first round on that commit, while both cases of the writer's new test
still passed. The reviewer saw it in the changed lines, 55 seconds after it was told of the commit. The tester
measured the colour on the screen: rgb(210,208,201), where rgb(134,132,126) was expected. The writer put the colour
back, and both passed the next round.

### Where the rules did not fit

For the reviewer, finding the planted bug was the third of its four rounds, so none was left to pass the repair. It
asked the main session, which set the count back to zero. Our rules did not say what happens to the count when new
code arrives after a pass. The tester needed four rounds as well. Our record does not say how its limit was handled.

### What it cost

The three agents used about 16.0M tokens, and the main session stood at about 10M when it reported. Most of these
are context that is read again from the cache at each step. No cost in dollars was reported.

## What we changed

The fix was merged (#4710). The standing of the team did not change. It stayed reserved for changes that are hard to
take back, as a [comparison of the same day](2026-12-19-team-vs-single-round-2.md) had concluded.

Each of the three agents also proposed one change to its own instructions. They stand under "Details". When the
first version was written, none had been applied or tested. A [later
test](2026-12-20-debrief-rule-probes-and-bar-variance.md) kept those of the writer and the reviewer and took the
tester's out.

## What this does not show

- Every count comes from a single run on a tiny task, so we know nothing about how much it varies.
- One planted bug caught by each agent is no catch rate.
- The 8 days were ordinary work, and this is one task. The trial shows that a team can work without the main session
  passing on findings, and not how often it would.
- The token figures are approximate. Without dollars, the cost cannot be compared directly with the comparison of
  the same day.
- No automated test held the colour of the slash. Only the tester's measurement did, so CI would have missed it if
  it had changed again.
- The pictures from before and after the fix are not on the pull request.
- The agent that ranks what to build next took no part.

## Details

What each agent used:

| Agent | Tokens, about | Of these written |
|---|---|---|
| Writer | 5.2M | 31k |
| Reviewer | 2.9M | 27k |
| Tester | 7.9M | 50k |

The changes that the agents proposed to their own instructions:

- The writer takes back its "done" when a commit arrives that it did not write, and a new count of three rounds
  starts.
- The reviewer starts a new count when code arrives after a pass. It first compares the new commit with the one it
  passed, for the values that the task names.
- The tester measures colour, size and position in the built app, saves the numbers for each commit and compares
  them. When somebody says that two commits hold the same files, it checks that with a command.

## Sources

- The report of the main session that ran the trial, and counts by a script over the records of the three agents.
  They are not public.
- [#4710](https://github.com/wlsdks/ontology-atlas/pull/4710), merged on 19 December 2026 at 13:15:48 UTC as
  30324b01a through the merge run #4711.
- Commits 8c6a188e33 (both agents had passed it), 8e6a418ebc (the planted bug) and 6f7d225c6e (the bug taken out,
  with the same files as the first).
- The spec `2026-12-19-agent-one-team`, for the conditions set beforehand.
- The [count of 8 days](2026-12-19-role-agent-collaboration-baseline.md), for the 167 messages.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-19, except where it names a later day.

Text CC BY 4.0; code MIT.

Follow-up (2026-12-20): its 0 relays counted only relayed findings, not every lead message [lead tokens per landed PR](2026-12-20-lead-tokens-per-landed-pr.md).

Follow-up (2026-12-20): probes of its three debrief rules removed the qa-tester measuring rule and kept the other two [rule probes](2026-12-20-debrief-rule-probes-and-bar-variance.md).

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said that the main session had relayed 167 messages between agents in 8 days. The 167 are all messages it sent to other agents; the later post on lead tokens shows this.
