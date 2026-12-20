---
title: A choke point for sandbox escapes grew the code 25%
doc_type: experiment
status: historical
area: product
id: 2026-12-20-sandbox-choke-point-and-class-table
date: 2026-12-20
subjects:
  - fix-sandbox
  - implementer
  - code-reviewer
method: trial
metrics:
  tests_before: 21
  tests_after: 20
  review_repros: 10
  review_repros_blocked_before: 9
  review_repros_blocked_after: 9
  review_repros_blocked_round_5_fix: 10
  planted_cases_stopped_before: 33
  planted_cases_missed_before: 2
  planted_cases_hung_before: 1
  planted_cases_stopped_after: 36
  class_table_rows: 9
  class_table_operations: 4
  class_table_cases: 36
  test_wall_s_before: 1.8
  test_wall_s_after: 1.83
  linux_tests_before: 3
  linux_tests_after: 4
  end_check_ms_median_before_low: 125
  end_check_ms_median_before_high: 133
  end_check_ms_median_after_low: 103
  end_check_ms_median_after_high: 106
  lines_before: 2000
  lines_after: 2502
  lines_after_round_5_fix: 2496
  lines_threshold: 2000
  review_rounds_before: 4
  review_rounds_total: 11
  native_sandbox_probe_cases: 13
  native_sandbox_probe_escapes: 0
  staging_race_leaks: 3
  staging_race_trials: 150
  other_classes_found: 2
  removal_lines_added: 731
  removal_lines_deleted: 5487
  review_same_class_findings_after: 1
  review_new_class_findings_after: 1
  review_findings_confirmed_fixed: 3
  mutants_killed: 13
  mutants: 13
  rows_not_proven_red: 1
verdict: rejected
links:
  - docs/experiments/2026-12-20-merge-only-integration-live-use.md
  - commit 9ed5ddcaa5 (baseline)
  - commit 11e634823e (after)
  - commit 44c525a4cd (round-5 fix)
  - decision 5f378ace
  - decision 4b41d75f
  - commit afa089fa95 (removal)
  - https://github.com/wlsdks/ontology-atlas/pull/4772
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
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus unrecorded; implementer: opus high"
  ci_runner: none
  base_commit: "9ed5ddcaa5df9fe712c29de391cb7c90d8a1149b"
---

# A choke point for sandbox escapes grew the code 25%

## Question

Does one choke point and a class table guard the fix sandbox better than
per-escape tests, without being slower or bigger? By the pre-registered rule,
no, twice: the crate grew from 2,000 to 2,502 lines (+502, about 25%), and
the next security review found 1 more same-class escape, meeting the
falsifier. Coverage did not regress, the table found 2 baseline gaps, and the
end-of-command check got faster. In the end Atlas's own sandbox was removed
(net −4,756 lines) for the agent's native one.

## Why it mattered

Four review rounds found one escape class in the fix sandbox: Atlas's code
outside it following what an agent's command planted, such as a link out.
Each got its own guard and test.

## Method

A pre-registration, written before any after-number, fixed eight metrics,
thresholds, a verdict rule and a falsifier.

- **Before:** commit 9ed5ddcaa5, escapes guarded case by case.
- **After:** commit 11e634823e. (1) One choke point for outside file
  operations on sandbox-writable folders: no link followed; any error refuses
  and marks the fix untrusted. (2) A class table: 9 planted leftovers × 4
  host operations, 36 cases.

Repros and planted cases ran against builds of each commit; lines were
counted from Git® history. Environment in the frontmatter; load and timing
run counts not reported.

## Results

| Metric (pre-registered threshold) | Before | After | Result |
|---|---|---|---|
| Review repros r1–r4 blocked (all) | 9 of 9 | 9 of 9 | pass |
| Planted cases stopped (all, after) | 33 of 36 | 36 of 36 | pass |
| Lines, total (≤ 2,000) | 2,000 | 2,502 | **fail** |
| Test wall time, macOS (≤ max(+10%, +1 s)) | 1.80 s | 1.83 s | pass |
| End-of-command check median, 1,000-file commit (≤ max(+10%, +20 ms)) | 125–133 ms | 103–106 ms | pass |
| Escape-class tests on Linux CI (> 0) | 0 | no CI log | unmeasured |
| Same-class findings, next review (0) | 4 rounds before | 1 | **fail** |

On the baseline, a hard link let a read and a write reach an outside file
(low impact: the sandbox cannot hard-link a file it cannot write), and a fifo
write hung. Round 5's race, a tenth repro, escaped both versions; round 5
also found a new class, approve-always skipping the check.

## What the line-count criterion missed

The 2,000-line cap was a proxy the tech-writer made of the lead's "subtract
as much as you add"; the owner's aim is meaning. Read that way, added pieces
protected something (removing each turned a test red: 7 of 7 module guards, 2
of 2 contract checks, 4 of 4 UI and permission guards), removed pieces
protected nothing, and time was not worse. The verdict stands on the
same-class finding alone.

## What we changed

Nothing is adopted by this rule. The round-5 fix made any link untrusted and
dropped approve-always in fix sessions (decision 5f378ace).

## What happened next

Rounds 6 and 7 found the same class again (a timed link-folder move; a rename
swap turning a Git log file into a link), and a design review found a new
class: a command launched an app bundle it built, which wrote outside and
reached the network. Asked whether Atlas needs its own sandbox, the owner
removed it (decision 4b41d75f); commit afa089fa95: 78 files, +731/−5,487.
Fix commands now run in the agent's native sandbox, fix folder only, network
off.

The same reviewer ran rounds 8–11 on that design: a regression from the
removal (round 8), two same-class holes (round 10: a reused path a leftover
job could swap for a link; a staging race leaking 3 of 150 tries), and a
case-insensitive bypass of a settings-path exclusion (round 11). One rule
fixed all: Atlas never reuses a path a conversation could write, and never
follows a link in one. The final verdict: ship.

A real-run probe with claude-agent-acp 0.118.1 and Claude Code 2.1.347 under
Atlas's exact settings gave 13 of 13 expected results, 0 escapes; its first
run also caught a read deny on `.git` that broke `git status` in the fix.
Codex's approval layer was not run, so Codex fixes ask per command.

Next time: ask first whether Atlas should own the mechanism, then
pre-register meaning, not a size cap: each added guard red when removed, each
removed piece protecting nothing, time not worse.

## What it does not show

- **The planted cases come from the after arm's own table,** so they favour
  it; the review repros are the fairer test, and there the arms tie.
- **Thin timing, by the author; no Linux CI run.**
- **The native sandbox's residual risks** are listed in PR #4772, not here.

## Sources

- The pre-registration, written before any after-number.
- The repro and planted-case results file (builds of three commits).
- Review verdicts of rounds 5–11, the design review, the probe, and the
  owner's feedback and decision, relayed by the lead.
- The implementer's reports: timings, mutation checks.
- Git history at 9ed5ddcaa5, 11e634823e, 44c525a4cd and afa089fa95; PR #4772.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.
