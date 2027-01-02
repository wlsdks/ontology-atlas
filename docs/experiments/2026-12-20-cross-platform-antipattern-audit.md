---
title: One kind of Windows path bug took at least 5 fixes in a month; our Mac checks hid it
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

# One kind of Windows path bug took at least 5 fixes in a month; our Mac checks hid it

## In short

We develop our app on a Mac, and it also runs on Windows. When three faults for other systems got past our local
checks, we searched the code for habits that let them through. We found seven. The first concerns file paths: the
same kind of bug had been fixed at least 5 times in a month, and 63 calls in the product's code could still cause
it.

The three faults are fixed. For the seven habits we wrote proposals, and all but one were built later the same day.
Nothing in this audit ran on Windows, so some of the effects are read from the code only.

## Why we asked

While we joined several branches for a new feature of our desktop app, three faults got past the main session, the
AI agent that leads the work:

- On Windows, the system can spell a path as `\\?\C:\...` in place of `C:\...`. Our code handed that spelling to
  `git worktree add`, which cannot use it. The Windows tests in CI found this.
- One test needed a certain old commit. It is there in a full copy of the repository. CI fetched only the newest
  commit, so the test failed there.
- An agent that repairs code was told not to start without its sandbox. The sandbox does not run on Windows, and on
  Linux it needs a helper program. Repairs would have refused to start on Windows, and on Linux where that program
  is missing. No test showed this, only reading about the sandbox did.

All our local checks ran on macOS and in a full copy of the repository. We wanted to know what else they hid.

## How we tested

One agent read the code at commit 06010a369e. It counted each habit with a text search, with the history in Git®,
and with the CI's own records of the last 200 runs of each workflow. A second agent read how public open-source
projects for developers test on several systems.

To tell the product's code from tests, we used a simple rule: a file under `tests/` or ending in `tests.rs` is a
test, and so is all that follows the first `#[cfg(test)]` in a file. The counts are therefore approximate.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1, Rust 1.100.0. All agents ran on Opus.
The load of the machine and the exact model version were not recorded.

## What we found

Seven habits let such faults through or hide them. The counts are those of the audit:

| Habit | What we counted |
|---|---|
| Asking the system for a path and keeping its Windows spelling | 293 calls of `canonicalize`, 81 of them in the product. 63 of those did not use our function that removes the prefix |
| Running a failed CI job again before a merge | 13 such reruns, and 8 failed again |
| Tests that read the developer's own repository | One needed an old commit, which CI fetched in 2 places. Another listed the working folders, and failed when a parallel session changed them |
| Setting the line ending file by file | 28 rules in `.gitattributes`. 4 of the 22 commits to that file repaired line endings on Windows |
| Reading the home folder straight from `HOME` | 10 places in the product. One always ran, and failed where `HOME` was not set |
| Not writing down how CI differs from a Mac | Our guide to the checks did not mention the full copy or the tests that run on macOS only |
| Copying steps in CI | One installation step stood there 3 times, each time in the workflow for Windows. 17 runs on Windows took 352 minutes of machine time |

### The path bug that kept coming back

The audit counted fixes of bugs from the `\\?\` spelling on four days: 22, 24 and 29 November and 20 December. The
history holds at least one more, of 17 December, which our count had missed (cf40833791). That makes at least 5.
Some of them repaired a test and not the product.

Every local check ran on a Mac, where this spelling does not exist, and no rule forbade the call. We take that for
the reason why the bugs came back. It comes from reading the checks and the code.

There is a common practice against this, which our second agent found. A project forbids the system's own call and
allows only its wrapper.

### Running red jobs again

Our merge command ran a failed test job once more. Of the 13 reruns we found, 8 failed again in the same job, which
cost about 33 minutes of machine time. Another 3 passed, so a test that fails at random was hidden. 2 were
cancelled.

The program that runs our Rust tests is set to never repeat a test in CI, so that such tests are noticed. The merge
command worked against that. We could not tell who or what had started each rerun.

## What we changed

The three faults are fixed. Git got the plain spelling of the path (370d3f7a5e). CI fetched the commit that the test
needed (7f16d6e517). From 7d9d62510a on, the repairing agent was held to its sandbox only on macOS, the one system
where a run had shown that the sandbox works. Elsewhere it started without the sandbox and asked before each
command.

For each of the seven habits we wrote a proposal; they stand under "Details". The first is to forbid `canonicalize`
in the app's main package. A Mac can check such a rule, so the mistake would show before CI. None of them was built
when the first version of this post was written. Later the same day #4813 built all but one, the proposal on running
failed CI jobs again.

## What this does not show

- Nothing ran on Windows. We concluded two things from reading alone: that a permission saved for a folder under one
  spelling of its path would not match the other spelling, and that the code fails without `HOME`.
- We did not check whether each of the places that read `HOME` can be reached on Windows.
- The split into product and tests is a simple rule and can be wrong for single files. Some counts may be too low:
  #4813 later found more places that read `HOME`, and more copies of the installation step.
- The 33 minutes are an estimate from the length of the reruns that failed.

## Details

The proposals, one for each habit in the order of the table:

1. Forbid `canonicalize` in the app's main package, and clean the path in the one place where the app starts Git.
   Permissions for folders that were saved with the old spelling must still be understood.
2. Repeat only jobs that were cancelled or failed for a fault of the CI itself, and report tests that fail at
   random.
3. Let tests build the history they need in a temporary folder.
4. Have one rule for line endings.
5. Have one function for the home folder.
6. Write down how CI differs from a Mac.
7. Have one shared step for the installation.

For tests on Windows, the projects we read about follow one of two common practices. Some run them only after a
merge and accept that they learn of faults late. Others run them before a merge when certain files changed, as we
did at the time.

## Sources

- The notes of the audit with its raw lists: the calls, the reruns, the Windows jobs and the records of the CI. They
  are not public.
- The notes on how other projects test on several systems. They are not public either.
- Commits 370d3f7a5e, 7f16d6e517, 7d9d62510a and 1d78eff8c7 (the commands of a repair on macOS only, taken out again
  by afa089fa95), and the main session's list of what it had missed.
- #4813: what was built afterwards.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said that commit 7d9d62510a limited the commands of a repair to macOS, and that saved permissions could therefore not fail on Windows yet. That commit limits only the sandbox to macOS; elsewhere a repair starts without it and asks before each command. An earlier limit on the commands (1d78eff8c7) was already gone when the audit ran (afa089fa95).

Correction (2027-01-02): its first title said that the bug came back 4 times, where its text counts 4 fixes, of 22, 24 and 29 November and 20 December. The history holds at least one more fix of the same kind, of 17 December (cf40833791). That makes at least 5.
