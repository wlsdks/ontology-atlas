---
title: Sharing one jsdom window across test files broke 115 files and stalled for 21 min
doc_type: experiment
status: historical
area: harness
id: 2026-12-20-local-test-cpu-cost
date: 2026-12-20
subjects:
  - vitest:jsdom
  - cargo:profile.dev
method: trial
metrics:
  vitest_workers: 4
  subset_files: 332
  subset_wall_s_run_1: 22.78
  subset_wall_s_run_2: 16.41
  subset_cpu_s_run_1: 88.63
  subset_cpu_s_run_2: 73.70
  subset_environment_s_run_1: 40.92
  subset_environment_s_run_2: 30.23
  jsdom_files: 713
  jsdom_tests: 6226
  jsdom_wall_s_run_1: 151.32
  jsdom_wall_s_run_2: 141.50
  jsdom_cpu_s_run_1: 739.45
  jsdom_cpu_s_run_2: 691.15
  jsdom_environment_s_run_1: 189.16
  jsdom_environment_s_run_2: 172.52
  jsdom_import_s_run_1: 119.60
  jsdom_import_s_run_2: 113.41
  shared_run_min_before_stop: 21
  shared_failing_files_before_stop: 115
  shared_failing_tests_before_stop: 1833
  shared_tests_at_wait_ceiling: 153
  shared_failing_files_without_risk_pattern: 46
  jsdom_files_with_risk_pattern: 413
  jsdom_files_with_module_mock: 314
  rust_builds_measured: 0
verdict: rejected
links:
  - docs/experiments/2026-12-20-verification-contention-on-one-mac.md
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 11.50
  load_avg_1m_max: 14.45
  concurrent_agent_sessions: 2
  worktrees: 6
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "implementer: opus high; lead: opus unrecorded"
  ci_runner: none
  base_commit: "509786e566bf957084b38886e77e8540209ea0c9"
---

# Sharing one jsdom window across test files broke 115 files and stalled for 21 min

## Question

Can the `jsdom` Vitest project share one window and one module graph per
worker thread (`isolate: false`), as `unit-node` and `contract-node` already
do, and so cut the CPU a local test run spends setting up a DOM for every
file? A second question, whether leaving debug information out of
dependencies in the Rust dev profile saves build CPU, was not reached.

## Why it mattered

Several agent sessions run tests on one Mac at once, and its fans spin. In
the 713-file `jsdom` project, environment setup is the largest single item
in Vitest's own breakdown: 172 to 189 s of summed worker time per run,
ahead of imports (113 to 120 s). The contract projects dropped from 128 s to
82 s of CPU when they stopped isolating files, so the same switch looked
worth trying here.

## Method

Every timed run used four Vitest workers (`VITEST_MAX_WORKERS=4`) so that
both arms compete for the machine alike; wall and CPU (user plus system)
come from `/usr/bin/time -p`, the per-phase seconds from Vitest's Duration
line. The 1-minute load was read at the start of each run and ranged from
7.6 to 14.5, with other sessions working.

1. Baseline: the files under `src/shared/lib` and `src/entities` (332 files
   across every project), twice; then the whole `jsdom` project, twice, with
   a JSON report of every test's verdict.
2. Trial: `isolate: false` on the `jsdom` project only, the whole project in
   one shuffled file order (seed 1), with the plan to compare each test's
   verdict to the baseline in up to three orders and move files that fail
   only when shared to an isolated list.
3. A text scan of the 713 files for the shapes the shared-context gate
   (`vitest-shared-context.contract.test.ts`) already refuses in the shared
   node projects: a replaced module, a stubbed global, a spy, a written
   environment variable, a written global, a faked clock.

The trial was stopped after 21 minutes, at about two cores, because it was
the largest load on a Mac whose owner was already hearing the fans. No
further whole-project run was made.

## Results

| Run (4 workers) | Wall | CPU | Environment | Import |
|---|---|---|---|---|
| 332-file subset, run 1 | 22.78 s | 88.63 s | 40.92 s | 8.56 s |
| 332-file subset, run 2 | 16.41 s | 73.70 s | 30.23 s | 5.67 s |
| `jsdom` isolated, run 1 | 151.32 s | 739.45 s | 189.16 s | 119.60 s |
| `jsdom` isolated, run 2 | 141.50 s | 691.15 s | 172.52 s | 113.41 s |
| `jsdom` shared, seed 1 | stopped at 21 min | | | |

All 6,226 `jsdom` tests passed in both isolated runs. Before it was stopped,
the shared run had reported 115 failing files and 1,833 failing tests; 153
of those tests failed only after waiting out the 15 s condition ceiling that
`vitest.setup.ts` sets, which is why the run stalled rather than failed
fast.

**Why it fails.** In Vitest 4.1.12 the worker resets its module mocks and
its evaluated modules between files only when the project isolates; with
`isolate: false` a module one file replaces with `vi.mock` stays replaced
for every later file in that thread. 314 of the 713 files replace a module,
and 413 show at least one of the gate's shapes. Leakage is not confined to
them: 46 of the 115 failing files show none of those shapes and failed
because of what an earlier file left behind.

**What sharing could save at best.** If every one of the 300 files without
a gate shape shared cleanly, which this run did not show, environment setup
would still run for the other 413, so it could fall by at most about 42%,
short of the half the trial needed to be worth a second isolated list of
hundreds of files.

## What we changed

Nothing. `vitest.config.ts` keeps the `jsdom` project isolated, and
`src-tauri/Cargo.toml` is unchanged: its dev profile already keeps only line
tables (`debug = "line-tables-only"`), and the further step of dropping
debug information from dependencies was not measured, so it was not
adopted.

The next candidate, not run, is a lighter DOM implementation with files
still isolated, which leaves the module-sharing problem untouched; it needs
a new dependency and a verdict comparison of every DOM test before it can
be judged.

## What it does not show

- **Only one shared order ran, and not to the end:** the 115 failing files
  are a lower bound, not the full list, and no order was compared verdict
  by verdict.
- **The 42% ceiling is arithmetic,** from file counts, not a measurement of
  a split configuration.
- **Load varied** between 7.6 and 14.5 at run starts and was not sampled
  during runs; the two subset runs differ by 6 s wall for that reason.
- **The Rust profile question is open:** no clean build was timed.

## Sources

- The four baseline runs' timing output, Vitest Duration lines and JSON
  verdict reports, and the stopped shared run's log.
- `vitest.config.ts` (project definitions and the contract projects' 128 s
  to 82 s note) and Vitest 4.1.12's worker run loop.
- [The verification contention post](2026-12-20-verification-contention-on-one-mac.md).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
