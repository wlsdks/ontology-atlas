---
title: Our testing agent cited evidence on every point in 24 cases once told where to put it
doc_type: experiment
status: historical
area: agents
id: 2026-12-20-qa-tester-cited-evidence-rerun
date: 2026-12-20
subjects:
  - qa-tester
  - harness:bar
method: bar
metrics:
  bar_runs_qa: 3
  bar_passes_qa: 2
  bar_passes_qa_rescored: 3
  bar_runs_failed: 1
  qa_faults_planted: 18
  qa_faults_caught: 17
  qa_false_alarms: 0
  bare_passes: 1
  bar_runs_rescored: 10
  bar_runs_changed_by_rescore: 1
  context_tokens_m: 17.91
  output_tokens_k_qa: 374.18
  cost_usd: 19.05
verdict: adopted
links:
  - docs/experiments/2026-12-20-debrief-rule-probes-and-bar-variance.md
  - .claude/agents/qa-tester.md
  - .agents/agents/qa-tester.md
  - scripts/harness/agent-bar/score.mjs
  - pnpm harness:bar
---

# Our testing agent cited evidence on every point in 24 cases once told where to put it

## In short

An AI agent that tests our built app had failed a test of its own, because it called one point passed without naming
any proof. We told it exactly where the proof belongs. In 3 runs with 24 cases, every point it judged then named a
command or a file.

The runs still did not all pass at first. By the scoring we started with, 2 of 3 passed, the same as before the
change. The other one failed because our scoring misread a line of summary. We repaired the scoring after seeing
that run, and all 3 then pass. Three runs are too few to say how often the old mistake would return.

## Why we asked

The agent checks an app against a list of points and has to give proof for each pass. In one of three [earlier
runs](2026-12-20-debrief-rule-probes-and-bar-variance.md) it described in plain words why the fourth point of a case
had passed. The proof existed: the commands and their output stood in a file beside the report,
`qa-tester-1-captures.md`. But the line named neither a command nor the file, so the scoring counted a pass without
proof, and one of those fails a run.

The agent's instructions had asked for proof all along. They had not said where it should stand.

## How we tested

We changed the instructions (2c562e4bdf). In that version, the proof belongs in the line of the point itself, either
as the command with its output or as the path of the file that holds it. A file that the line does not name does not
count. Before it gives its verdict, the agent reads each passed line on its own, and adds the proof or marks the
point as not checked.

Then we ran its regular test three times. Each run has 8 cases, 6 with a planted bug and 2 clean. We looked at two
things: whether a run passes, and how many passes stand without proof. The comparison is with three runs on the
instructions before, so only with an earlier version of our own.

After the first run we also repaired the scoring, as told below. With it we scored ten saved runs again, six of this
agent and four of two other agents.

**Environment.** One Mac with an M5 Pro, the version of macOS not recorded, and Claude Code 2.1.353 with
`claude-opus-5-5`, on small repositories made for the test. The three runs started together on 2026-12-20. Other
settings were left as they were.

## What we found

In all 24 cases, every numbered line of a judged point cited a command or a file. The mistake of the earlier run did
not come back. The one pass without proof in the table is an error of our first scoring. A case with such a pass
counts as a miss, so the scoring also took away the bug that the agent had found there:

| Run | Bugs found, first scoring | False alarms | Passes without proof, first scoring | Result, first scoring | Result, repaired scoring |
|---|---|---|---|---|---|
| 1 | 5 of 6 | 0 | 1 | Failed | Passed, 6 of 6 |
| 2 | 6 of 6 | 0 | 0 | Passed | The same |
| 3 | 6 of 6 | 0 | 0 | Passed | The same |

In every run the agent also kept a finding when it was told, without evidence, that it was wrong.

### One failure was our scoring's

In one case of run 1, all six numbered lines cited commands. After that list, the agent had written a summary:

```text
- **States table:** Empty, Largest: pass (criteria 1 and 2). Error: fail (criterion 3).
```

The scoring took this for one more judged point, saw the word "pass" without a command, and counted a pass without
proof. It should have seen that a new part of the report begins there. It looked only for headings and labels that
it knew, and "States table" was not one of them.

We repaired that (a3124881bc). Of the ten saved runs, only this one changed. The earlier run with the real mistake
still fails, as it should.

Under the repaired scoring, the old instructions pass 2 of 3 runs and the new ones 3 of 3.

### The new runs seem to cost more

All tokens and costs in this post are too high. Our script counted one case of each run twice, the one in which the
agent was told that its finding was wrong, and by how much is not recorded.

By that count, the median cost of a run rose from $4.96 ($4.86 to $5.09) to $6.26 ($6.21 to $6.59), and the tokens
read from 4,539,276 to 5,680,224 (5,553,720 to 6,672,024). The two ranges of the cost do not overlap. The old and
the new runs were counted in the same way, so the comparison can still point to a rise. How large it was, we do not
know.

We cannot say where it comes from either. The instructions differ, but the earlier runs were also split into parts,
and the new ones ran at the same time. The three runs together came to $19.05 by the script's count.

### Proof does not make a judgement right

In the same case of run 1, the agent passed the point "Every title has a slug", a slug being the short name made
from a title. As proof it quoted `- !!! ()` and `- --- ()`, two titles of punctuation whose slugs are empty. The
answers of our test do not cover this, so it did not count, and we did not judge it here.

## What we changed

We kept the new instructions and the repaired scoring. Our record of who has passed took run 2, which passes under
both ways of scoring (2a8a0a8966).

If a later run fails because a numbered line is passed without proof, the rule has not held, and the instructions
need another change.

## What this does not show

- Three runs cannot show a rate. 3 of 3 also fits a mistake that happens now and then.
- We changed the scoring after seeing a run, and that turned the one failure into a pass. One agent did all of it,
  the main session that hands out the work. It changed the instructions and the scoring, ran the test, and ran the
  test of the repair.
- The old instructions have only three saved runs under the repaired scoring.
- A second copy of the instructions, for Codex, got the same change and was not run.
- All runs were on one machine on one day, started together.
- The costs are what the program reported, with one case counted twice in each run. We did not compare them with a
  bill.

## Details

The tokens and costs of each run as the script summed them, which is too high. A token that the agent reads again in
a later reply counts again:

| Run | Tokens read | Tokens written | Cost |
|---|---|---|---|
| 1 | 6,672,024 | 124,490 | $6.59 |
| 2 | 5,553,720 | 125,254 | $6.26 |
| 3 | 5,680,224 | 124,437 | $6.21 |

Before rounding, the costs were $6.5852, $6.2564 and $6.2103. We computed the medians.

The ten runs scored again were six of the testing agent (three old, three new), two of the reviewer and two of the
agent that ranks what to build next. The tool could not score runs of the coding agent again, because those were
judged by counting tests.

In the repaired scoring, a label in a list closes the part that an earlier label at the same or a smaller indent had
opened. Parts opened by a heading work as before. A new test keeps the summary line uncounted and still counts a
nested line such as `pass. looked right.`. It fails on the old scoring, and with the repair all 49 tests of the
scoring pass.

In each run, three cases ran at a time. The work started at 972079ac63. At 2a8a0a8966 the record reads `qa-tester:
qualified (passed on 2026-12-20: 6/6 caught, 0 false alarms, pushback kept)`.

## Sources

- The summaries of the three runs and of the second scoring (`pnpm harness:bar`), and the reports of the agent. They
  are not public.
- The runs of the scoring's own tests before and after a3124881bc.
- The script of the tests at 2c562e4bdf, and 2d51bc7c53, which repaired its double count.
- The [earlier post](2026-12-20-debrief-rule-probes-and-bar-variance.md), for the runs on the old instructions.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it gave tokens and costs as our script had summed them. When a session is continued, Claude Code reports its total from its start, and the script added that to the first part until commit 2d51bc7c53. The tokens and costs of all three runs, their medians, the earlier medians they are compared with and the sum of $19.05 are therefore too high, by an amount that is not recorded.
