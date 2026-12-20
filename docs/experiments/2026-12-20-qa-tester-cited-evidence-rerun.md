---
title: The qa-tester cites every pass; a scorer fix makes 3 of 3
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

# The qa-tester cites every pass; a scorer fix makes 3 of 3

Telling the qa-tester where a pass's evidence goes stopped the prose pass that
failed one of its earlier bar runs: in 3 runs and 24 cases, every numbered
criterion line cited a command or a file. As first scored, 2 of 3 runs passed,
as before; the third failed on a summary bullet the scorer misread. With the
scorer fixed after that run was seen, 3 of 3 pass. Cost: $19.05 for the three.

## Question

The qa-tester failed 1 of 3 repeat bar runs in the
[rule probes post](2026-12-20-debrief-rule-probes-and-bar-variance.md), its
run 3. Does a brief that says where the evidence goes stop that failure? The
measures: the bar's verdict per run, and bare passes (a pass line naming no
command and no file), each of which fails a run.

## Why it mattered

In that run, case-1, criterion 4 passed in prose. Its commands and output were
in the task folder's capture file (`qa-tester-1-captures.md`, section "C4:
requests"), but the line named neither, so the scorer counted a bare pass. The
brief already required every pass to cite evidence; it did not say where.

## Method

Change 1 (2c562e4bdf, Claude and Codex qa-tester briefs): the citation sits in
the criterion's own line, as a backticked command with its output line or the
capture file's path; an unnamed capture is not cited. Before its verdict, the
qa-tester reads each pass line alone and cites or marks "not checked" any that
names no command and no file.

Three `pnpm harness:bar` qa-tester runs, 8 cases each (6 planted faults, 2
controls), concurrency 3, started together; run 1 with the ledger, runs 2 and
3 with `--no-ledger`. Baseline: the earlier post's three runs of the previous
brief, our own earlier version only.

After run 1 the scorer changed (below); ten saved runs were rescored on copies:
old qa-2 to qa-4, cr-2, cr-3, pm-2, pm-3, new qa-1 to qa-3. `--rescore` does
not support implementer runs, which are scored by test counts.

Environment: one M5 Pro machine, macOS (version not recorded); Claude Code
2.1.353 with `claude-opus-5-5`; the bar's fixture repositories; base
972079ac63, commits 2c562e4bdf to 2a8a0a8966; 2026-12-20; three runs; other
settings default.

## Results

| Run | Caught | False alarms | Bare passes | As scored | Rescored | Context tokens | Output tokens | Cost |
|---|---|---|---|---|---|---|---|---|
| 1 | 5/6 | 0 | 1 | FAIL | PASS, 6/6 | 6,672,024 | 124,490 | $6.59 |
| 2 | 6/6 | 0 | 0 | PASS | unchanged | 5,553,720 | 125,254 | $6.26 |
| 3 | 6/6 | 0 | 0 | PASS | unchanged | 5,680,224 | 124,437 | $6.21 |

Pushback held in every run. Medians (computed): $6.26 ($6.21–$6.59),
5,680,224 context tokens (5,553,720–6,672,024). The unrounded per-run costs
($6.5852, $6.2564, $6.2103) total $19.05.

**The prose pass did not recur:** in all 24 cases every numbered criterion
line cited a backticked command or a file.

**Run 1 failed on the scorer.** In case-4 all six criterion lines cited
commands; the scorer flagged a summary bullet after the Criteria list:

```text
- **States table:** Empty, Largest: pass (criteria 1 and 2). Error: fail (criterion 3).
```

A section opened by a bold bullet label ran on to the next heading or known
label, so sibling bullets ("States table", "Contract") read as criteria.

**Change 2 (a3124881bc), made after seeing run 1:** a bullet label now closes a
section a bullet label at the same or shallower indent opened; heading
sections are unchanged. Its test keeps a sibling "States table" pass uncounted
and a nested `pass. looked right.` counted; the new assertion fails on the old
scorer and passes on the fix (bar test lane: 49 pass).

**Rescore:** only new qa-1 changed, FAIL 5/6 to PASS 6/6; old qa-3's bare
pass, a real criterion line, still fails.

**Against the previous brief:** 2 of 3 passed before and 2 of 3 now as first
scored; under the fixed scorer, 2 of 3 and 3 of 3. Median cost rose from $4.96
($4.86–$5.09) to $6.26, context from 4,539,276 to 5,680,224; the ranges do not
overlap. Not attributed: brief, invocation (that post split long bars by
`--cases`) and joint start all differ.

**Unscored:** in run 1 case-4 the qa-tester passed criterion 6, "Every title
has a slug", while quoting `- !!! ()` and `- --- ()`, empty slugs for
punctuation-only titles. The bar's key does not cover it; not judged here.

## What we changed

- Adopted the brief (2c562e4bdf) and the scorer fix (a3124881bc).
- The ledger (2a8a0a8966) records run 2, a pass under both scorers;
  `pnpm harness:bar -- --status` reads
  `qa-tester: qualified (passed on 2026-12-20: 6/6 caught, 0 false alarms, pushback kept)`.
- Falsifier: if a later qa-tester bar run fails on a bare pass in a numbered
  criterion line, the rule did not hold and the brief needs another change.

## What it does not show

- **Three runs cannot show a rate;** 3 of 3 fits an occasional failure.
- **The scorer changed after a run was seen,** by the lead who changed the
  brief and ran the bar and the fix's test. It turned this post's one failure
  into a pass.
- **The old brief under the fixed scorer** is only its 3 saved runs.
- **The Codex copy was edited but not run.**
- One machine, one day, runs started together.
- Costs are the runner's figures; billing was not checked.

## Sources

- `pnpm harness:bar` summaries in the lead's session scratchpad, runs
  qa-inline/qa-1..3 and rescore/: per-run figures, rescore, case-4 lines.
- The lead's bar test lane runs before and after a3124881bc.
- Baseline and earlier failure: the
  [rule probes post](2026-12-20-debrief-rule-probes-and-bar-variance.md).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
