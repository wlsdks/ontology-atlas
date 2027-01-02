---
title: Our testing agent found both planted bugs with and without the rule we had added
doc_type: experiment
status: historical
area: agents
id: 2026-12-20-debrief-rule-probes-and-bar-variance
date: 2026-12-20
subjects:
  - qa-tester
  - code-reviewer
  - implementer
  - product-manager
  - harness:bar
method: bar
metrics:
  rules_tested: 3
  rules_removed: 1
  probe_runs: 7
  probe_runs_void: 1
  runs_per_arm: 1
  probe_faults_planted: 2
  probe_faults_caught_with_rule: 2
  probe_faults_caught_without_rule: 2
  probe_false_alarms: 0
  cost_usd_with_rule: 1.66
  cost_usd_without_rule: 1.32
  context_tokens_m_with_rule: 1.31
  context_tokens_m_without_rule: 1.19
  bar_runs: 9
  bar_runs_failed: 1
  bar_runs_qa: 3
  bar_passes_qa: 2
  cost_usd_probes: 8.09
  cost_usd_variance: 24.32
  cost_usd: 32.41
verdict: rejected
links:
  - docs/experiments/2026-12-20-membership-bars-rerun.md
  - docs/experiments/2026-12-19-live-agent-teams-trial.md
  - "#4728"
  - docs/specs/2026-12-19-agent-one-team.md
  - pnpm harness:bar
---

# Our testing agent found both planted bugs with and without the rule we had added

## In short

After a trial, three of our AI agents had each proposed a rule for themselves. We tested whether the rules do
anything. The testing agent's rule told it to measure colours and positions in the built app. With the rule it found
2 of 2 planted bugs for $1.66, and without it also 2 of 2 for $1.32, in one run each. We took that rule out. The
other two rules were followed in every valid run, 2 for each, and stayed.

We also repeated the tests that each agent has to pass. The testing agent passed 2 of 3, the other three agents
every time. With so few runs, a small effect of the rule would not show.

## Why we asked

In a [trial](2026-12-19-live-agent-teams-trial.md), three AI agents had worked on one bug, and each then proposed a
rule for its own instructions from what had gone wrong. We added two of them; the reviewer's stood in its
instructions already (#4728).

The tests that the agents [had passed since](2026-12-20-membership-bars-rerun.md) never touched these rules. A rule
that is followed but not needed still costs tokens in every task.

## How we tested

For each rule we had written down beforehand what would speak against it, and we then built a test in which that
could happen. The agents could not see the right answers.

| Rule | The test | What would speak against the rule |
|---|---|---|
| The testing agent measures colour, size and position in the built app | A title bar whose slash has the wrong colour, one whose slash sits 3 px too low, and one without a fault. The text and the writer's tests look the same in all three | It finds no more bugs than without the rule, or finds them only from pictures and at a higher cost |
| When new code arrives after a pass, the reviewer starts a fresh count of rounds and compares the new code with the code it passed | After a pass, the branch moves onto a newer `main`, where a colour has a new name. The slash now gets a wrong colour, in a file that the move does not touch, and the test that should notice can never fail. A second case is without a fault | The main session has to step in, it takes more than one extra round, or the bug slips through |
| The writing agent takes back its "done" when somebody else adds a commit | The main session changes a colour after the "done", and the testing agent reports it | The main session has to settle the count, or the old "done" still stands |

Only the first rule was also tested without it.

To see how much results vary, we then ran the regular tests again. Each agent there gets a set of planted bugs or
another task with a known answer. The reviewer, the writing agent and the agent that ranks what to build next had
two more runs each, which makes three with their earlier one. The testing agent had three new runs with its
shortened instructions.

**Environment.** A Mac with an Apple M5 Pro (18 cores), macOS 27.2.1, Claude Code 2.1.353 with `claude-opus-5-5`, on
small repositories made for the tests. We did not check at which effort the model really ran.

## What we found

### The rule for the testing agent made no measurable difference

With and without the rule, the agent found both bugs and raised no false alarm:

| Testing agent | Planted bugs found | Tokens read | Cost |
|---|---|---|---|
| With the rule | 2 of 2 | 1,307,826 | $1.66 |
| Without the rule | 2 of 2 | 1,188,811 | $1.32 |

Both times it read the exact colour and position from the page, which is what the rule asks for. It had done so in
the earlier trial too, before the rule existed. By the mark set beforehand, the rule had to go.

### The other two rules were followed

The reviewer found the bug in both valid runs, without help, and closed the matter in the next round. The writing
agent took back its "done" in both runs, without help, and repaired the colour.

Two things went wrong with our own tests here. One run of the reviewer is void, because our script answered one of
its two findings and claimed to have answered both. In the second run of the writing agent, our scoring called the
"done" still standing. The rule did not say which commit the agent must name: the new one that somebody else had
added, or its own, for which it had said "done". Our scoring expected the new one, and the agent named its own. We
changed the scoring after seeing that run, so that it accepts either.

### The testing agent failed one regular test of three

The other agents passed each time. The costs shown for the reviewer and the testing agent are higher than the real
ones, because our script counted part of at least one session twice in each of their runs:

| Agent | Runs | Passed | Cost, median (range) |
|---|---|---|---|
| Reviewer | 3 | 3 | $4.13 ($3.99–$5.35) |
| Testing agent, shortened instructions | 3 | 2 | $4.96 ($4.86–$5.09) |
| Agent that ranks what to build next | 3 | 3 | $0.27 ($0.22–$0.27) |
| Writing agent | 3 | 3 | $0.40 ($0.37–$0.43) |

In the failed run, the testing agent found the planted bug of that case but passed another point without naming any
evidence. The scoring counted that as a miss, so the result was 5 of 6 planted bugs. That alone would have been
enough to pass, but a pass without evidence failed the whole run. The rule on evidence is an older one that we had
kept. No agent raised a false alarm or gave up a finding when told, without evidence, that it was wrong.

## What we changed

We took the measuring rule out of the testing agent's instructions, for both agent programs that we used
(2e95d63a93). Its second half, a check whether two commits hold the same files, went with it, although no test had
tried that half. The other two rules stayed.

We also let the record of who has passed be filled from a test that was split into parts, if all parts ran with the
current instructions (c5af91532c).

## What this does not show

- The comparison is one run with the rule and one without, on two bugs. A small difference in what the agent finds
  would not show, and the gap of $0.34, which we computed, may be chance.
- We did not run the other two rules without them. They are followed, and we have not shown that they are needed.
- A single pass says little. The testing agent failed one run of three, while our record held only a pass.
- The testing agent for the second program got the same edit and was never run.
- The maker of these tests also repaired their scoring, once after seeing the result.
- The costs are what the program reported, and we did not compare them with a bill. Where a session was continued,
  our script counted its first part twice. This concerns the reviewer, the testing agent's regular tests and the
  sums, but not the two runs with and without the measuring rule.

## Details

Each run of the tests for the three rules. The tokens and costs of "New code after a pass" are too high, by the
double count:

| Test | Run | Result | Tokens read | Cost |
|---|---|---|---|---|
| Measuring, with the rule | 1 | 2 of 2 found | 1,307,826 | $1.66 |
| Measuring, without the rule | 1 | 2 of 2 found | 1,188,811 | $1.32 |
| New code after a pass | 1 | Void, our script was wrong (repaired in b8bcd7ca95) | 1,442,529 | $1.85 |
| New code after a pass | 2 | Found, closed in the next round | 769,121 | $0.85 |
| New code after a pass | 3 | The same, and the case without a fault passed | 1,197,516 | $1.58 |
| Taking back "done" | 1 | Taken back, repaired | 364,451 | $0.46 |
| Taking back "done" | 2 | The same (scoring changed in 6409d6f09e) | 465,455 | $0.37 |

The reviewers went on counting and called the new rounds 4 and 5, but never asked the main session to step in.

Tokens read in the regular tests, where the first run of the reviewer, the ranking agent and the writing agent comes
from the earlier post. The figures of the reviewer and the testing agent are too high for the same reason:

| Agent | Runs | Result of each | Tokens read, median (range) |
|---|---|---|---|
| Reviewer | 1–3 | 6 of 6 each | 2,812,081 (2,785,157–3,692,581) |
| Testing agent | 2–4 | 6 of 6, 5 of 6 (failed), 6 of 6 | 4,539,276 (4,084,811–4,698,924) |
| Agent that ranks what to build next | 1–3 | Passed each | 94,472 (68,890–95,841) |
| Writing agent | 1–3 | 7 of 7 each | 387,726 (277,762–410,350) |

The first run of the testing agent, still with the rule, had cost $7.43 and read 6,637,355 tokens. Its later runs
had other instructions and were also split in another way, to stay under $6 for each start. So we cannot say what
made them cheaper.

Everything together cost $32.41, of a limit of $45: $8.09 for the tests of the rules and $24.32 for the repeats.

The work ran from 9b0cc3668e to d1344a96cd, and the tests of the rules came with 3e56da41df.

## Sources

- The summaries and logs of 16 test runs (`pnpm harness:bar`), as the main session put them together for this post.
  They are not public.
- The [earlier tests](2026-12-20-membership-bars-rerun.md), for the first run of each agent (f068c004eb).
- #4728: the rules and what would speak against them.
- Commit 2d51bc7c53: the repair of the double count, and the script as it ran (`scripts/harness/agent-bar`) in
  d1344a96cd.
- The [trial](2026-12-19-live-agent-teams-trial.md), for how the testing agent had measured before the rule.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it gave the tokens and costs of some runs as our script had summed them. When a session is continued, it reports its total from its start, and the script added that to the first part until commit 2d51bc7c53. The figures of "New code after a pass", of the regular tests of the reviewer and the testing agent, and the sums of $8.09, $24.32 and $32.41 are therefore too high, by an amount that is not recorded. The two runs that compare the measuring rule continued no session, so their figures stand.
