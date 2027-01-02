---
title: The slowest tenth of our Rust check runs waited 47.2 of 71.5 minutes for a Mac
doc_type: experiment
status: historical
area: gate
id: 2026-12-24-why-checks-and-landings-took-so-long
date: 2026-12-24
subjects:
  - Windows x64 Beta Check
  - pr:land
  - checks:changed
method: audit
metrics:
  window_days: 2.9
  pr_rust_runs_green: 68
  pr_rust_runs_lost_macos: 32
  pr_rust_run_green_min_median: 21.1
  pr_rust_run_green_min_p90: 57.7
  pr_rust_run_without_macos_min_median: 11.4
  pr_rust_run_without_macos_min_p90: 14.5
  slow_rust_runs: 7
  slow_rust_runs_lost_macos: 7
  slow_rust_run_wait_macos_min_mean: 47.2
  ci_jobs_never_started_macos: 229
  ci_jobs_never_started_capacity_notice: 224
  macos_jobs_running_while_waiting_max: 4
  jobs_running_max: 20
  hours_at_job_limit: 0.3
  ci_machine_h_joined_runs: 94.8
  ci_machine_h_own_runs: 82.7
  joined_requests_closed_unmerged: 38
  runs_after_joined_request_closed: 36
  ci_machine_h_after_joined_request_closed: 7.5
  windows_part_s_median: 521
  windows_part_compile_s_median: 211
  windows_part_test_s_median: 130
  slow_landings: 5
  slow_landing_min_mean: 137.2
  slow_landing_wait_train_min_mean: 103.6
  trains: 75
  trains_lost_macos: 43
  train_min_median_lost_macos: 51.0
  train_min_median_no_loss: 13.0
  pr_heads_failed: 42
  pr_heads_failed_steady: 17
  pr_heads_failed_outside_change: 9
  pr_heads_failed_unsteady: 5
  pr_heads_failed_unknown: 11
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: none
  ci_runner: "GitHub-hosted ubuntu-latest, windows-2022, macos-15"
  base_commit: "c46e75eebb05909e8354db927f70138d67b37d70"
verdict: inconclusive
links:
  - docs/experiments/2026-12-24-checks-and-landings-before-the-changes.md
  - "PR #4980"
  - "PR #4988"
  - "PR #5009"
  - https://docs.github.com/en/actions/reference/limits
---

# The slowest tenth of our Rust check runs waited 47.2 of 71.5 minutes for a Mac

## In short

One in ten of our Rust check runs took 57.7 minutes or more, and we wanted to know why. We went through 68 green runs,
moment by moment. In the slowest tenth, which is seven runs, 47.2 of 71.5 minutes on average went into waiting for a
Mac. Most of the jobs that got no Mac carry a notice from GitHub that it had no capacity. In a typical run, the checks
themselves take the time.

Mac checks have left pull requests since. All of this comes from about three days in December 2026, and the jobs that
got no Mac fall on two of them.

## Why we asked

The [figures before the changes](2026-12-24-checks-and-landings-before-the-changes.md) say how long our checks and
landings took, but not why. The Rust code that we check is that of Ontology Atlas, a desktop app, and it is checked on
Linux, Windows and macOS. A change helps only if it acts on the cause.

## How we tested

We used the same jobs and the same period as in that post, from 21 December 00:00 to 23 December 20:48 UTC. Every
moment of the 68 green Rust runs got one label: which jobs were running, or what the run was waiting for. We also read
GitHub's message on every Mac job that never started, and the logs of all 74 failed jobs.

To describe a typical run, we took the eight runs nearest the median. Where the data could not separate a cause from
others, the text says "probably".

**Environment.** CI ran on GitHub-hosted Linux, Windows and macOS machines. The local checks ran on a Mac with an
Apple M5 Pro (18 cores, 64 GB) and macOS 27.3. The load was not recorded.

## What we found

### The slowest runs waited for a Mac that did not come

Nearly the whole difference between a typical run and a slow one stands in the third row:

| Mean minutes in which | Typical run (8 runs) | Slowest tenth (7 runs) |
|---|---|---|
| Linux or Windows jobs ran | 12.3 | 10.5 |
| only Mac jobs ran | 7.4 | 12.3 |
| the run only waited, for a Mac | 0.6 | 47.2 |
| the run waited for something else, or for a rerun to begin | 0.6 | 1.4 |
| Whole run | 20.8 | 71.5 |

The data shows that the Macs were the cause. All seven slow runs lost at least one Mac job, which means that the job
was cancelled without ever getting a machine. So did 32 of the 68. Without their Mac jobs, the same 68 runs would have
ended after 11.4 minutes in the median and not 21.1. At the 90th percentile it is 14.5 and not 57.7.

No Mac came because GitHub had no capacity, by its own notice. Of 229 Mac jobs that never started, 224 carry its
notice about capacity. Our own limit is ruled out: the free plan allows five Mac jobs at once, and at most four of
ours ran while these waited. We do not know what lay behind the missing capacity.

### The limit of 20 jobs did not slow this period

GitHub also limits the free plan to 20 jobs at once. We never ran more, and we stood at 20 for only 0.3 of 68.8 hours.
On a fuller day the limit can matter.

### The slowest landings waited for shared test runs

Before changes reach `main`, a shared run tests several pull requests together. Those runs used 94.8 machine hours,
and the pull requests' own runs 82.7. When a shared pull request was closed without a merge, its runs went on. There
were 36 of them, and they used 7.5 machine hours.

The command that brings a pull request to `main` waits for such a shared run. Ten landings around the median spent
10.1 of 11.6 minutes waiting for CI or for a shared run. The five slowest took 137.2 minutes on average, 103.6 of them
waiting for shared runs. For 65% of their time, no shared run had anything left but Mac jobs.

Shared runs that lost a Mac took 51.0 minutes (median of 43), and the others 13.0 (median of 32). During the longest
landing, of 257.6 minutes, nine shared runs were active, and all nine lost a Mac.

### On Windows, compiling takes longer than testing

One part of the Windows checks takes 521 s, the median of 198. Compiling takes 211 s of that and running the tests
130. Fetching the stored build takes 45 and a helper program 34, and the rest is setup.

### Why 42 commits turned red

A lost machine was never the reason, because such a job ends as cancelled and not as failed. The logs show this:

| What the logs show | Commits | How sure |
|---|---|---|
| A steady fault: it failed again on this or another commit of the branch, or a compiler or a list check named the code | 17 | It was not chance. The change probably caused it |
| A check that judged something outside the change: a version list kept by others, or a wrong rule about dates | 9 | Certain. Both rules are repaired (#4988) |
| An unsteady test, or a file missing in the run | 5 | Certain for two, which passed when run again (#5009). Probable for three |
| It failed once, and there is nothing to compare it with | 11 | We do not know |

## What we changed

Mac checks left pull requests (#4980). That acts on the largest cause we could show. The run on `main`, once an hour,
still waits for a Mac.

## What this does not show

- Other weeks may differ. The lost Macs fall on 22 and 23 December, and 21 December had none.
- We do not know which shared run a landing was waiting for. We counted every one that was active during it.
- We do not know which plan the account has, and the limits above are those of the free plan.
- We did not work out everything again ourselves. The number of selected tests and the seconds on Windows come from
  the tables of somebody in the role of an engineer, and we did not record whether that was a person or an AI agent.
- The figures under "Details" for checks on our own computer are not complete for every branch. Of 250 outputs, 145
  name one.

## Details

Checks on our own computer took 43.0 hours. We found three causes, and only for the first does the data rule out
others:

| Cause | What we saw | How sure |
|---|---|---|
| Too many tests selected | A step with unit tests ran 303 test files in the median, and 7 of them import the changed files directly. Replayed, that is 35.7 hours of test time against 3.4 | Certain for the test time |
| Repeats | Two commands, the tests of all Rust packages and their lint, ran 117 and 139 times and took 13.6 hours. Of the 56 branches that the outputs name, 32 were checked more than once | Probable. We do not know who ran them, or how often nothing relevant had changed |
| Load | The tests of all Rust packages took 336 s alone and 392 s beside four or more other runs | Probable. The ranges overlap |

## Sources

- The raw data of the post with the figures before the changes, which is not public.
- GitHub's lists of jobs, its notices and logs, and its page on the limits of Actions, read on 24 December 2026.
- Pull requests #4980, #4988 and #5009.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

The maintainer did not review the first version before it was committed.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
