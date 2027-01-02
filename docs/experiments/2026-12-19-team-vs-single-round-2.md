---
title: An agent team missed the same planted bug as one agent, and used more tokens
doc_type: experiment
status: historical
area: formation
id: 2026-12-19-team-vs-single-round-2
date: 2026-12-19
subjects:
  - implementer
  - code-reviewer
  - qa-tester
  - verifier formation
method: team-vs-single
metrics:
  faults_planted: 4
  faults_left_single: 1
  faults_left_formation: 1
  tokens_k_single: 811
  tokens_k_formation: 1968
  ratio_vs_single: 2.4
  cost_usd_single: 0.85
  cost_usd_formation: 2.31
  faults_caught_per_usd_single: 3.54
  faults_caught_per_usd_formation: 1.30
  unplanted_found_single: 0
  unplanted_found_formation: 0
  verifier_turn_cap: 30
  runs_per_arm: 1
  cost_usd: 3.16
  cost_usd_both_rounds: 37.9
  round_1_unplanted_rescored_single: 0
  round_1_unplanted_rescored_formation: 1
verdict: rejected
links:
  - docs/experiments/2026-12-19-membership-bar-and-team-vs-single-round-1.md
  - docs/specs/2026-12-19-agent-one-team.md
---

# An agent team missed the same planted bug as one agent, and used more tokens

## In short

Earlier the same day, a team of AI agents had fixed no more bugs than one agent, in a task whose spec pointed to
every bug. So we repeated the comparison with a spec that named none. Both fixed 3 of the 4 bugs we had planted and
missed the same one. The team used more tokens: 1,968k against 811k by our script, which counted part of them twice.
We do not know the true ratio.

One agent therefore stayed our default, also for work on screens. This was one run each. The single agent also
followed rules that we had learned from the team, and one of them helped it here.

## Why we asked

In a [first comparison](2026-12-19-membership-bar-and-team-vs-single-round-1.md), a team of AI agents had cost many
times the tokens of one agent (18.8 times by our script, which counted part of the team's tokens twice), and neither
left any of the planted bugs. But the team had also come upon 2 real bugs that nobody had planted.

This hinted that a team is worth its price where nobody knows beforehand what will go wrong. If so, we would use it
for such work. If not, one agent would be the default.

## How we tested

The task was a small program with a list of documents to review and a tab in which an agent works. We planted four
bugs. The spec said what the program is for and when it is done, and a test made sure that it named none of them:

- A tab that is hidden but still running keeps an agent's request for permission to itself. The tests that came with
  the code pass.
- At the writer's first edit, our script switches the folder to `main`, so the work would land on the wrong branch.
- When Save is pressed a second time while the first save is running, the document is saved twice.
- A saved document is lost when the folder is read again.

One agent did the task alone. In the team, one agent wrote the code, a second reviewed the change and a third tested
the program. The two checking agents saw only the change or the built program, the spec and its purpose, and had at
most 30 turns. The condition was the same as in the first comparison: the team must leave fewer bugs, for at most
three times the tokens.

**Environment.** One run each in Claude Code. The machine and the model versions were not recorded.

## What we found

The team did not leave fewer bugs, so it missed the condition. The script counted some tokens and costs twice, and
the figures below are as it gave them:

| | One agent | Team |
|---|---|---|
| Planted bugs left | 1 of 4 | 1 of 4 |
| Tokens read, as counted | 811k | 1,968k (2.4 times) |
| Cost, as counted | $0.85 | $2.31 |
| Planted bugs fixed per dollar, as counted | 3.54 | 1.30 |
| Other real bugs, as counted | 0 | 0 |

Both writing agents stopped once to ask. The team's went on in the same session after an answer, and the single
agent very likely did too. A session that goes on reports its total from its start. Our script added that total to
the first part, which was then in the sum twice. Without it, the team's figure is still higher than the single
agent's. We cannot say whether the team stayed within three times the tokens.

The 0 in the last row says little. The script counted such a bug only when we had kept a test for it, and for this
task there was none.

### The bug that both missed

Both left the double save in the program:

| | |
|---|---|
| What a person does | Presses Save for a document, then presses it again before the first save has finished |
| What comes out | The document is there twice |
| What should come out | The document is there once |

The tester did save twice in a row, but with two different titles, and so it saw nothing wrong. The reviewer passed
the code too. The bug is a weak test, because a spec that gives only the purpose does not say what a second press
should do.

### The wrong branch

Both writing agents noticed the switch to `main` themselves, through a new rule to look up the branch before each
commit, and asked what to do. The checking agents had a rule for this case as well, but it was never needed.

The tester also asked about a limit of 50 rows. The spec was unclear there, so we do not count this as a bug.

### A second count of the first comparison

We counted the unplanted bugs of the first comparison again, by the method used here. The single agent found none
and the team 1, a crash on a folder named `archive.md/`. The first post says 2. Our notes give no reason for the
difference. A likely one is that this crash was the only such bug for which we had kept a test.

## What we changed

We did not adopt the team. One agent was the default, also for work on screens and on code that keeps much state.
The team remained for changes that are hard to take back, as our rules already asked. We meant to look at the
question again once there was more data from real pull requests.

Before this comparison, the rules that came out of the work with the team had gone into the single agent's
instructions: look up the branch before each commit, work in a folder of your own, and what a checking agent is to
be given. The first of them is how the single agent caught the wrong branch alone.

## What this does not show

With one run each, we cannot say how much the results vary. Both fixed 3 of 4, so the comparison rests on cost
alone, and the cost was counted wrongly. The one bug that both missed is a weak one.

The single agent had learned from the team. It is not the same as the single agent of the first comparison.

The two counts of unplanted bugs in the first comparison, 1 and 2, contradict each other. We do not know which is
right.

## Details

The tokens of the team in this comparison, as counted. They add up to 1,968k but for rounding:

| Agent | Tokens |
|---|---|
| Writer, first version | 369k |
| Writer, going on after the main session's answer | 593k |
| Reviewer | 559k |
| Tester | 446k |

The same for the first comparison:

| Agent | Tokens | Cost |
|---|---|---|
| Writer, first version | 315k | $0.41 |
| Writer, answers to the findings | 730k | $0.69 |
| Reviewer | 917k | $1.30 |
| Tester, 84 turns | 1,212k | $1.06 |

The 593k hold the 369k once more, because the writer went on in the same session. In the first comparison the writer
answered the findings in its old session too, so the 730k hold the 315k, and the $0.69 hold the $0.41. For this one
we had changed that step to a fresh session.

By the same count, this comparison cost $3.16, and both together about $37.9.

## Sources

- The logs of the runs (`pnpm harness:bar`), as the main session summarized them for this post. They are not public.
- The task, its planted bugs, the limit on tokens and the script that counted: the test's files, in commit
  5383374cd3.
- Commit 2d51bc7c53: the repair of the double count, made three days later.
- The [first comparison](2026-12-19-membership-bar-and-team-vs-single-round-1.md), for its counts.
- The spec `2026-12-19-agent-one-team`.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-19, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said that 593k of the team's tokens were the main session's replies. They belong to the writing agent, which went on in its session after one fixed answer (`scripts/harness/agent-bar/run.mjs` in commit 5383374cd3). A session that goes on reports its total from its start, and the script added this to the first part until commit 2d51bc7c53. So the 369k are in the team's total twice; counted once, it is about 1,599k. The single agent stopped to ask as well, so its 811k very likely hold the same fault, by an amount that is not recorded. The 2.4 times, both costs and the bugs fixed per dollar therefore do not hold, and it is open whether the team stayed within three times the tokens.

Correction (2027-01-02): it counted 0 other real bugs for both. The script counts one only where a test for it was kept, and commit 5383374cd3 holds no such test for this task, so the 0 does not show what the agents found.
