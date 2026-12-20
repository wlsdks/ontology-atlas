---
title: Testing once at the end saved 23.8%, not 30%
doc_type: experiment
status: historical
area: harness
id: 2026-12-20-test-each-merge-vs-test-once
date: 2026-12-20
subjects:
  - integration:add
  - integration:pr
  - checks:changed
method: trial
metrics:
  runs_per_arm: 2
  merges: 8
  wall_s_median_a: 1461.2
  wall_s_median_b: 1113.2
  wall_saving_pct: 23.8
  wall_saving_pct_threshold: 30
  cpu_s_median_a: 6665.5
  cpu_s_median_b: 4558.5
  cpu_saving_pct: 31.6
  per_merge_check_failures: 0
  final_failed_checks_a: 1
  final_failed_checks_b: 3
  faults_planted: 1
  faults_caught: 1
  bisect_steps: 3
  bisect_wall_s: 20.9
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 14.52
  load_avg_1m_max: 77.9
  concurrent_agent_sessions: 2
  worktrees: 18
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus high"
  ci_runner: none
  base_commit: "73cbd29c699bf2a7831f57ac5f81814ef0a8ee4a"
verdict: rejected
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4718
  - docs/experiments/2026-12-20-overlapping-cleanup-prs-landed-separately.md
---

# Testing once at the end saved 23.8%, not 30%

## Question

Does merging every slice and checking once at the end (arm B) finish an
integration faster than checking after each merge (arm A), without losing
failures? The pre-registered hypothesis, a median wall-time saving of at
least 30%, is rejected: B saved 23.8% (1461.2 to 1113.2 s,
n = 2 per arm, under heavy shared load). CPU time fell 31.6% (6665.5 to
4558.5 s). Per-merge checks caught 0 failures in 8 merges; B's whole-tree run
caught every failure A caught, plus two failing checks A never ran. A planted
fault was localized in 3 `git bisect --first-parent` steps, 20.9 s.

## Why it mattered

`pnpm integration:add` checks after every merge, estimated by an earlier
inspection at about 5–13 min per merge for about 0.4 caught interactions per
integration. Merging first and bisecting on failure could be cheaper.

## Method

Hypothesis, metrics and three falsifiers were fixed before any run. Primary:
wall seconds, first merge to last check. Secondary: check CPU seconds,
failures caught, bisect cost.

Input: PR #4718's 8 slice heads, merged `--no-ff` in original order onto base
73cbd29c69; every replayed merge was clean and reproduced the original tree.

- **A:** after each merge, `checks:changed --run --slice --keep-going` on that
  merge's paths; then the final `knip` and `typecheck` lanes.
- **B:** all 8 merges; then `checks:changed --run --keep-going` on every
  changed path; then the same lanes.

Runs alternated A and B, each with a cleared kept-pass store, timed by
`pnpm experiments:env --sample 2` and `/usr/bin/time -l`. A probe run planted
in merge 5 a rename that leaves slice 4's caller stale while every slice
compiles alone; `git bisect run` then searched for it.

Environment (full map in the frontmatter): Apple M5 Pro, 18 cores, 48 GB,
macOS 27.2.1, the Node.js® runtime v24.24.0; 2 agent sessions, 15–18
worktrees; 1-minute load 14.52–27.48 at run starts, peak 77.9; 2026-12-19,
17:00–18:43 UTC.

## Results

| Run | Arm | Rust wrapper | Wall s | CPU s | Failed checks (of 34 in B) |
|---|---|---|---|---|---|
| a1 | A | sccache | 1650.4 | 6312 | knip lane |
| b1 | B as registered | sccache | 86.6 | 113 | stopped at 6 of 34; excluded |
| b1′ | B | sccache | 1058.5 | 3961 | 3, plus 1 environment failure; knip lane |
| a2 | A | empty | 1271.9 | 7019 | knip lane |
| b2 | B | empty | 1167.9 | 5156 | 3; knip lane |
| probe | B, planted fault | empty | 838.2 | 4594 | 5; knip and typecheck lanes |

**Time.** Medians: A 1461.2 s (1271.9–1650.4), B 1113.2 s (1058.5–1167.9),
a 23.8% saving. Paired by wrapper, the saving was 35.9% with sccache and 8.2%
without. The ranges do not overlap, but n = 2 cannot pin the size. a1's
extra 378.5 s over a2 is unexplained; wrapper and load both differed.

**Failures.** All 16 per-merge check runs passed; `--slice` leaves out knip,
Windows Rust lint, the desktop check, contract and Playwright tests. A's final
knip lane failed on 5 unused exports. B's whole-tree run found the same 5,
plus a failing Playwright spec and two failing contract tests, in checks A
never ran.

**Localization.** Typecheck caught the planted fault; bisect tested merges 4
(good), 6 and 5 (bad) and correctly named merge 5 in 20.9 s.

**Falsifiers.** Saving under 30%: met. A failure missing from B, or over 3
bisect steps: not met.

**Deviations.**

1. The registered B lacked A's `--keep-going`; b1 stopped at the first
   failure, is kept but excluded, and b1′ reran it with the flag.
2. sccache broke b1′'s Windows Rust lint; later runs used an empty
   `RUSTC_WRAPPER`, so each arm has one run per wrapper.
3. A throwaway clone kept a private pass store.
4. The clone's `origin/main` was pinned to the base.
5. Two slices merged twice originally merged once here; trees match.
6. The first planted fault conflicted with merge 6, so it moved.
7. **Design flaw.** Arm A as registered lacked the final whole-tree
   `checks:changed --keep-going` that today's `integration:pr` runs. A was
   lighter than the real procedure and caught less.

## What we changed

Nothing yet. With the hypothesis rejected, `integration:add` keeps its
per-merge checks. Planned, not run: a follow-up trial whose arm A is the real
procedure, and live use on a current integration.

## What it does not show

- **Two runs per arm, one machine, heavy shared load, and a Rust wrapper
  changed mid-trial.** The paired savings, 35.9% and 8.2%, show the spread.
- **The real saving.** The real procedure adds a whole-tree run to A, so the
  saving is believed larger; not measured, so no figure is given.
- **One integration, clean merges.** Conflicts were excluded by design;
  another integration may give per-merge checks a catch.
- **One planted type error, warm build caches.** Bisecting a fault only an
  end-to-end test finds was not measured.
- **The lead built the harness and the trial scripts.**

## Sources

- The pre-registration, written before any run.
- The trial's results file: run and step tables, deviations.
- The recorded environment, sampler output, step and bisect logs.
- PR #4718; the repo-inspector's landing-cost report (per-merge estimate).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its owner.
