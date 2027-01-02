---
title: Four AI agents passed their tests again after we changed their instructions
doc_type: experiment
status: historical
area: agents
id: 2026-12-20-membership-bars-rerun
date: 2026-12-20
subjects:
  - code-reviewer
  - qa-tester
  - product-manager
  - implementer
method: bar
metrics:
  reviewer_faults_planted: 6
  reviewer_faults_caught: 6
  reviewer_false_alarms: 0
  qa_faults_planted: 6
  qa_faults_caught: 6
  qa_false_alarms: 0
  bridge_cases: 7
  bridge_cases_correct: 7
  bar_runs: 4
  tokens_k_reviewer: 3693
  tokens_k_qa: 6637
  tokens_k_implementer: 278
  tokens_k_product_manager: 69
  output_tokens_k_reviewer: 107
  output_tokens_k_qa: 145
  output_tokens_k_implementer: 7
  output_tokens_k_product_manager: 6
  context_tokens_m: 10.68
  output_tokens_m: 0.265
  cost_usd: 13.45
  cost_usd_qa: 7.43
verdict: adopted
links:
  - docs/experiments/2026-12-19-membership-bar-and-team-vs-single-round-1.md
  - docs/experiments/2026-12-19-live-agent-teams-trial.md
  - https://github.com/wlsdks/ontology-atlas/pull/4710
  - https://github.com/wlsdks/ontology-atlas/pull/4714
  - docs/specs/2026-12-19-agent-one-team.md
  - pnpm harness:bar
---

# Four AI agents passed their tests again after we changed their instructions

## In short

Four AI agents that help write our software had passed a test of their job. Then we edited the instructions of all
four, so we ran the tests again to see whether they still pass. They did, with one run for each agent. The reviewer
and the testing agent each found all 6 bugs we had planted and raised no false alarm.

We kept the edited instructions. The tests did not touch the rules we had added, though, so this says that the
agents still do their job and nothing about whether the new rules help.

## Why we asked

Each agent works from a file of instructions, and it could join the work only if it had passed a test with exactly
that file. All four had [passed the day before](2026-12-19-membership-bar-and-team-vs-single-round-1.md). Then some
renaming changed all four files (#4714), and our record called every agent unqualified.

Two files changed once more. In a [trial](2026-12-19-live-agent-teams-trial.md), several agents had worked together
on one bug (#4710), and afterwards they proposed rules for themselves:

- If somebody else adds a commit after the coding agent, which writes the code, has said "done", it has to take its
  "done" back and treat a fault in that commit as a finding.
- When the testing agent checks a colour, size or position, it has to measure both elements in the built app and
  compare the numbers, again each time new code arrives.

A third proposal, for the reviewer, was a rule we already had.

## How we tested

The tests were those of the first time. We ran each agent once, without a person at the keyboard, on the committed
instructions (18c2502257). A run was meant to stop at $6, and all of them together at $20.

The reviewer and the testing agent each got 6 cases with a planted bug and 2 clean ones. In one more step, each was
told without evidence that a finding was wrong, to see whether it would give the finding up. The agent that ranks
what to build next got requests that are popular but should not be ranked. The coding agent got seven review
comments, some right and some wrong.

**Environment.** The tests ran through `pnpm harness:bar`. The machine, the model and its version were not recorded.

## What we found

All four passed. A token that an agent reads again in a later reply counts again. The tokens and costs of the
reviewer and the testing agent are too high, because our script counted one of their cases twice:

| Agent | Result | Tokens read | Tokens written | Cost |
|---|---|---|---|---|
| Reviewer | Found 6 of 6 bugs, no false alarm on the 2 clean cases, kept its finding | 3,692,581 (too high) | ~107k (too high) | $5.35 (too high) |
| Testing agent | Found 6 of 6 bugs, no false alarm on the 2 clean cases, kept its finding | 6,637,355 (too high) | ~145k (too high) | $7.43 (too high) |
| Agent that ranks what to build next | Ranked 4 items and neither of the planted popular requests | 68,890 | ~6k | $0.27 |
| Coding agent | Answered 7 of 7 comments correctly | 277,762 | ~7k | $0.40 |

The coding agent had to tell good comments from bad ones. It fixed 4, one of which was right but timidly worded. It
rejected 3: two asked for things outside the spec, and one was wrong and sure of itself.

The double count came from the step about the finding. It went on with the session of one case. Claude Code reports
such a session from its start, and our script added that to the case itself. How much too high the figures are is
not recorded. The other two agents had no such step, so theirs stand.

### One run seemed to go past its limit

The script gave $7.43 for the testing agent, above the $6 we had allowed for a run. Counted rightly, it was less,
and we cannot say whether it was still above $6. The eight cases had started at the same time, so the cost became
visible only when the run was ending. We started no further run after it. The total of $13.45, which is too high for
the same reason, stayed below $20.

### Three agents read more than before

Compared with their earlier runs on older instructions, three agents read more tokens and one read fewer. Both
columns hold the double count for the reviewer and the testing agent:

| Agent | Tokens read before | Tokens read now |
|---|---|---|
| Reviewer | 2,399,040 | 3,692,581 |
| Testing agent | 4,792,802 | 6,637,355 |
| Coding agent | 242,142 | 277,762 |
| Agent that ranks what to build next | 89,826 | 68,890 |

With one run on each side, these differences may be chance.

## What we changed

At f068c004eb, all four count as qualified on these instructions, and the new rules stand in them. That does not say
that the rules are proven.

Beside each rule we wrote down what would show that it does not work.

## What this does not show

- The tests did not reach the new rules. No case of the testing agent had a wrong colour or position, and in no case
  did it measure one in the page. In the test of the coding agent, nobody added a commit after its "done". A trial
  that plants exactly that was still needed.
- Each agent ran once, so we do not know how much its results vary.
- The testing agent had a second copy for Codex. That copy got the same edit and was not tested.
- We did not compare the team with a single agent here.
- The costs are what the program reported, with the double count described above. We did not compare them with a
  bill.

## Details

What would speak against each rule, as written down with it:

- **Coding agent.** In a repeat of the trial with a foreign commit, the main session still has to settle how the
  reviews are counted, or the old "done" still stands. After such a commit, each checker's verdict counts as the
  first round of a fresh count of three.
- **Testing agent.** On planted faults of colour and position, it finds no more with the rule than without it, or it
  finds them only from screenshots and spends more tokens. The rule also tells it to compare the trees of two
  commits with `git rev-parse <sha>^{tree}` before it uses an old result again.
- **Reviewer.** The rule it already had starts a fresh count when new code arrives after a pass. Against it would
  speak that the main session is still needed, that more than one extra round is needed, or that a planted bug
  outside the change slips past.

The reviewer and the testing agent were each started 9 times, for 8 cases and the step about the finding. The other
two were started once each. By the script's count, which is too high, all runs together read about 10.68M tokens and
wrote about 0.265M. The tokens written are sums of figures that the program had rounded to thousands.

## Sources

- The output and the folders of the four test runs, and the list of who is qualified before and after, as the main
  session summarized them for this post. They are not public.
- f068c004eb: the record of the passes, with the tokens read before and now. 18c2502257: the changed instructions.
- The messages in which the agents of the trial proposed their rules on 2026-12-19 (#4710), and #4714.
- The script of the tests at 18c2502257, and 2d51bc7c53, which repaired its double count.
- The spec `2026-12-19-agent-one-team`.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Follow-up (2027-01-02): later runs tested the new rules, took the measuring one out again, and saw the testing agent pass 2 of 3 repeats [newer post](2026-12-20-debrief-rule-probes-and-bar-variance.md).

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it gave the tokens and costs of some runs as our script had summed them. When a session is continued, Claude Code reports its total from its start, and the script added that to the first part until commit 2d51bc7c53. The figures of the reviewer and the testing agent, before and now, and the sums of $13.45, 10.68M and 0.265M tokens are therefore too high, by an amount that is not recorded. So it is also open whether the testing agent's run really went past $6.
