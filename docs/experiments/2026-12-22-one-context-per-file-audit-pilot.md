---
title: One context a file found more, but did not win
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-one-context-per-file-audit-pilot
date: 2026-12-22
subjects:
  - repo-inspector
  - rendered unit tests
method: trial
metrics:
  arms: 2
  files_audited: 93
  full_mark_files: 46
  files_found_single_best: 4
  files_found_single_worst: 2
  files_found_swarm_pass_median: 10
  files_found_swarm_majority: 11
  share_single_best: 9
  share_swarm_majority: 24
  precision_pct_single_best: 100
  precision_pct_swarm_majority: 79
  cost_usd: 24.85
  cost_usd_swarm: 21.04
  cost_usd_swarm_follow_up: 3.81
  deleted_files_never_marked: 33
  promises_read_unguarded: 26
  promises_read_guarded: 7
verdict: inconclusive
links:
  - docs/experiments/2026-12-22-role-brief-rewrites-pilot.md
  - decision e8d44581
  - https://github.com/wlsdks/ontology-atlas/pull/4831
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: claude-opus-5-6 high; repo-inspector: claude-opus-5-6 high; per-file-context: sonnet medium"
  ci_runner: none
  base_commit: "9ad9a04d1015d885b0a56037f36f40499b7724f8"
---

# One context a file found more, but did not win

## Question

Does an audit of many files go better with one small, fresh agent context a file
than with one agent reading everything? It found more: 11 of 46 files that a later
review deleted, against 4 for the best single auditor. It was also less precise,
79 % against 100 %, so it failed the rule fixed beforehand. A majority of
three passes found no more than one pass.

## Why it mattered

The repo-inspector, asked which rendered tests could be deleted, had named 2 to 4
of 93 files where the real review deleted 46. Opening every file with fresh eyes is
cheap for agents and dull for people.

## Method

The input was 93 rendered unit test files in two folders, just before the change
that thinned them. **The full mark, 46 files, was fixed by history**: pull request
4831 had deleted them the day before.

- **Single auditor**, four runs: the repo-inspector on Claude Opus 5.6, two on its
  old brief and two on its new one, told to read the folders and list what to delete.
- **One context a file**, three passes, 279 contexts: Sonnet, given one file, a
  written deletion rule and read-only search. No context saw another's verdict.

The rule, fixed before the run: a win needs at least twice the best auditor's
recall **and** precision no lower. The baseline is our own auditor.

Environment: one Mac, Claude Code 2.1.355 for the auditors, 2026-12-22, 14 contexts
at a time. The exact Sonnet version was not recorded; tool versions were read
afterwards.

## Results

| Arm | Marked for deletion | Right, points of 46 | Share of 100 | Precision | Cost |
|---|---|---|---|---|---|
| Single, old brief 1 | 4 | 4 | 9 | 100 % | $2.19 |
| Single, old brief 2 | 4 | 3 | 7 | 75 % | $2.55 |
| Single, new brief 1 | 2 | 2 | 4 | 100 % | $4.20 |
| Single, new brief 2 | 2 | 2 | 4 | 100 % | $3.09 |
| One a file, pass 1 | 15 | 10 | 22 | 67 % | $8.25 |
| One a file, pass 2 | 14 | 11 | 24 | 79 % | $6.29 |
| One a file, pass 3 | 12 | 10 | 22 | 83 % | $6.51 |
| Majority of the three | 14 | 11 | 24 | 79 % | $21.04 |

- **Not a win.** The majority has about 2.7 times the best auditor's recall, but
  lower precision.
- **Repeating bought nothing.** The majority of three equals pass 2 alone.
- **Disagreement did not mark the hard files.** Where the passes split, 6 of 9 files
  had truly been deleted; where all three said delete, 7 of 9.

**What it turned up by accident.** Of the 46 deleted files, 33 got no vote to delete
in any pass, and each vote named a promise. One example: when an agent dies
mid-answer, the screen says so, so that a cut answer is not read as complete. Either
the contexts were too timid, or the review had removed tests that guarded something.

A second run gave each of the 33 files to a new context with the day's source, and
asked whether a remaining test would fail if that promise broke. It read 7 as
guarded and 26 as unguarded, none as retired, and gave 9 of the 26 the highest harm
weight. **This is a reading, not a finding.** It is being tested now by breaking each
promise in the code. Until then, whether the review dropped anything is open.

## What we changed

Nothing was adopted from the first run: no per-file audit and no repeated passes.
The 33 files became the list for the breaking test. The decision behind the review
(e8d44581) names its own falsifier: a shipped regression that a deleted file
asserted, within 30 days.

**What must come next.** Audits are not yet a subject of the fixed exam (100 points a
subject, an answer key that never changes). First the
breaking test must settle this key. A comparison then needs three runs an arm, two
judges, equal instructions, and ranges that do not overlap.

## What it does not show

- **The full mark may itself be wrong.** If some of the 33 files should have stayed,
  every recall figure here is too low, for both arms.
- **The arms differ in more than size**: model, effort, tools, and a deletion rule
  spelled out for the small contexts but only pointed to for the auditors. The gap
  cannot be credited to splitting the work alone.
- One set of files in one repository; the four single runs span two briefs.
- The 33 follow-up contexts were told what the promise was, which invites agreement.
- Load was not measured, although 14 contexts ran at once.

## Sources

- The experiment archive: 279 verdicts, 33 follow-up verdicts, both scripts, the
  frozen rule with its checksum, the four audit reports and the results log. Counts
  and costs were recomputed from the verdicts.
- Pull request 4831 and decision e8d44581.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
