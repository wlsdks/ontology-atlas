---
title: Windows path bugs came back 4 times; local checks hid them
doc_type: experiment
status: historical
area: harness
id: 2026-12-20-cross-platform-antipattern-audit
date: 2026-12-20
subjects:
  - checks:changed
  - pr:land
  - CI workflows
method: audit
metrics:
  antipatterns_found: 7
  canonicalize_calls_production_without_wrapper: 63
  canonicalize_calls_total: 293
  same_bug_fixes: 4
  ci_reruns_measured: 13
  ci_reruns_red_again: 8
  ci_reruns_green: 3
  rerun_red_job_min_est: 33
  eol_rules_per_file: 28
  home_env_reads: 10
  copied_install_steps: 3
  windows_runner_min: 352
  windows_runs: 17
verdict: inconclusive
links:
  - docs/experiments/2026-12-20-merge-only-integration-live-use.md
  - commit 370d3f7a5e
  - commit 7f16d6e517
  - commit 7d9d62510a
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
  models: "lead: opus unrecorded; repo-inspector: opus high; web-researcher: opus high"
  ci_runner: none
  base_commit: "06010a369e2c4a7b825d2ed7577725fc0be5aa88"
---

# Windows path bugs came back 4 times; local checks hid them

## Question

Why did Windows path and shallow-clone failures reach CI during the lens
integration, and what keeps them coming back? Because every local check runs
on macOS from a full clone, and nothing forbids the call that produces the
bad paths: 63 production `canonicalize` calls skip the wrapper that strips
Windows' verbatim prefix, and the same bug class was fixed 4 times in a
month. The audit found 7 anti-patterns; most fixes are proposed, not made,
so the verdict is inconclusive.

## Why it mattered

The lead missed three platform failures until CI or research showed them:

- Windows verbatim paths (`\\?\C:\...`) handed to Git for a fix worktree
  (fixed in 370d3f7a5e).
- A test that needs a pinned commit, absent from CI's depth-1 checkout
  (fixed by fetching that commit in CI, 7f16d6e517).
- A fix-session setting, `failIfUnavailable`, that would have made every fix
  refuse to start on Windows and on Linux without the sandbox helper. Only
  the research caught it; fix commands were limited to macOS, the one
  platform where a run proved them (7d9d62510a).

## Method

A repo-inspector read the integration branch at 06010a369e and measured each
pattern with `rg`, `git log` and the CI host's run and job records (the last
200 runs per workflow). Production and test lines were split by a heuristic:
files under `tests/` or named `*tests.rs`, or lines after a file's first
`#[cfg(test)]`; counts are approximate. A web-researcher surveyed how public
open-source developer-tool projects run cross-platform CI; nothing was run on
Windows.

## Results

| # | Anti-pattern | Measured |
|---|---|---|
| 1 | Verbatim Windows paths, no single chokepoint or lint | 293 `canonicalize` calls (81 production), 63 production calls without the wrapper; same class fixed on 11-22, 11-24, 11-29 and 12-20 |
| 2 | Landing reruns failed test jobs once | 13 reruns: 8 red again on the same job (about 33 job-minutes), 3 green (flaky tests hidden), 2 cancelled |
| 3 | Tests reading the developer's real Git state | a pinned-commit test (CI now fetches the commit, duplicated in 2 workflow steps); a worktree-list test that races parallel sessions |
| 4 | Line endings set per file | 28 `eol=lf` rules; 4 of 22 commits to that file were Windows line-ending fixes |
| 5 | `HOME` read directly | 10 production reads; one runs unconditionally and errors where `HOME` is unset |
| 6 | Local and CI differences undocumented | full clone versus depth 1, and macOS-only local tests, absent from the checks guide |
| 7 | Copied CI setup | one install step copied 3 times; 17 Windows runs used 352 runner-minutes |

The rerun rule contradicts the test runner's own CI setting, which says no
retry so that a flaky test is seen. Who triggered each rerun was not
identified.

The survey found two common practices: keep native Windows tests off the
pull-request path and accept post-merge discovery, or run them on pull
requests filtered by changed paths, as Atlas does. A common lint practice
bans the standard canonicalize call in favour of a wrapper, and that ban
fires on macOS.

## What we changed

Fixed during the integration: the three failures above. Proposed, not yet
made:

1. Ban `canonicalize` in the main crate's lint list in favour of the wrapper,
   and normalize the path where every app Git command starts. The ban would
   fail on the Mac before CI. Stored grants with verbatim paths need a
   read-side normalization.
2. Rerun only cancelled or infrastructure-failed jobs; report flaky tests
   instead of rerunning them.
3. Build pinned history in a temporary folder instead of reading this
   repository's.
4. One global `eol=lf` rule instead of 28.
5. One home-folder helper.
6. State the local and CI differences in the checks guide.
7. One shared CI step for the install.

## What it does not show

- **Nothing ran on Windows.** The grant mismatch and the `HOME` failures are
  inferred from code; the grant mismatch is unreachable while fix commands
  are macOS-only.
- **The split between production and test is a heuristic.**
- **33 job-minutes is an estimate** from the red reruns' durations.
- **Whether each `HOME` caller is reachable on Windows** was not checked.

## Sources

- The anti-pattern audit and its raw data: `canonicalize` hits, rerun and
  Windows job tables, workflow run records.
- The cross-platform research notes.
- Commits 370d3f7a5e, 7f16d6e517, 7d9d62510a and 1d78eff8c7; the lead's facts
  on what was missed.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.
