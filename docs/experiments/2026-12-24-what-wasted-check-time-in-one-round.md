---
title: "Waiting inside a machine held 12.9 hours of CI"
doc_type: experiment
status: historical
area: gate
id: 2026-12-24-what-wasted-check-time-in-one-round
date: 2026-12-24
subjects:
  - Checks
  - pr:land
  - agent worktrees
method: incident
metrics:
  incidents: 12
  incident_causes_shown: 10
  incident_causes_likely: 1
  incident_causes_unknown: 1
  incidents_prevention_done: 1
  incidents_prevention_part: 7
  incidents_prevention_open: 4
  checks_runs: 192
  ci_machine_h_held_waiting: 12.9
  held_share_pct_median: 0.9
  held_share_pct_p90: 34.6
  held_wait_s_max: 834
  runs_after_joined_request_closed: 36
  ci_machine_h_after_joined_request_closed: 7.5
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
  base_commit: "79c83e98015f70d1f4df9e1416affccee5cb7404"
verdict: inconclusive
links:
  - docs/experiments/2026-12-24-why-checks-and-landings-took-so-long.md
  - docs/experiments/2026-12-24-checks-and-landings-before-the-changes.md
  - "PR #4980"
  - "PR #5023"
  - "PR #5036"
  - "PR #5043"
---

# Waiting inside a machine held 12.9 hours of CI

## Question

What wasted time while many agents worked at once, why, and what keeps it from coming back? By 24 December
there were twelve cases. In the most important one, jobs held a machine only to wait for
another job: 12.9 machine hours in 192 runs.

## Why it mattered

Every agent's work waits in the same queue, so what one wastes, all pay for.

## Method

The lead agent wrote each case down when it was met. We reworked the figures from raw data, except those
marked "lead's note". A cause is **shown**, **likely** or **unknown**, as in
[why checks took so long](2026-12-24-why-checks-and-landings-took-so-long.md). A prevention is **done**,
**part** (repaired or agreed, but nothing enforces it) or **open**.

## Results

**The most important case**

- **What.** On #5036 the speed check failed without running a test. It had waited ten minutes for a program
  that another job builds, and that job was still in the queue.
- **Why. Shown.** Test jobs start beside the job that builds their program and wait for it inside a running
  machine. When the queue is full, they take the places the builder needs.
- **Size.** From 2026-12-22 10:20 to 12-24 01:32 UTC, 192 runs held machines for 12.9 hours this way. That is
  0.9 % of a run's machine time in the median and 34.6 % at the 90th percentile. The longest of 1,252 waits
  took 834 s, and none failed. Only the last attempt of each run is counted.
- **Why it was built so. Shown.** Commit `48250def2b` names the gain: about 17 s on each run and about 60 s
  when Rust code changes. It says nothing about a full queue.
- **Prevention. Open.** Look the program up in the store first. If it is there, no builder starts. If not,
  GitHub holds the test jobs back until it is built, and they take no machine.

**The other eleven**

| What happened | Why | Prevention |
|---|---|---|
| Joined pull request #5043 was closed; its runs stayed in the queue. From 21 to 23 December, 36 such runs used 7.5 machine hours | Shown: closing does not cancel runs | Open: the landing tool cancels them |
| One change is checked on its own and again in the joined run | Shown: a merge asks for both | Part: finished branches are joined first. Open: the full set only once |
| #5023 entered the merge queue with its own checks red | Shown: a script went on whatever the wait answered | Part: the script stops. Open: the landing tool took it too |
| Local checks took 43.0 hours in four days, 25.1 of them two kinds of test that CI repeats | Likely: agent and lead ran the same list; the logs do not say who ran it | Open: a smaller local list is being built |
| The owner was told 347 machine hours; it was 202 | Shown: a rerun lists old jobs again, and jobs without a machine were counted | Done: the script counts each job once |
| A merge lost two new tests | Shown: a conflict was settled by taking one whole file | Part: tests restored. Open: a check that names dropped lines |
| A test failed because another worktree ran it too | Shown: both used one fixed name in the temporary folder | Part: repaired. Open: a check for fixed names |
| An agent deleted other agents' files | Shown: one shared folder, cleaned by a name pattern | Part: one folder per agent; not enforced |
| GitHub returned no run for the five days we tried from 5 to 18 December | Unknown | Part: we save raw data at every stage |
| 229 Mac jobs in three days never got a machine | Shown: capacity, by GitHub's own notice; our limit is excluded | Part: Mac checks left pull requests (#4980) |
| Build output filled 71 GB in one folder (lead's note) | Shown: every trial built its own copy | Open: one build folder per agent, removed at the end |

**What several share. Likely.** Something right for one worker is wrong for many: a shared folder, a fixed
name, a speed-up judged on one run.

## What we changed

Mac checks left pull requests (#4980) and the counting script is repaired. The other repairs are habits or
single fixes, so those cases can return. The lesson: judge a speed-up by what it does to the queue, not only
to its own run.

## What it does not show

- How often each case happens. Most were seen once, and only what the lead noticed is here.
- An independent reading of each cause. Where a row has no figure, the cause is the lead's own finding.
- What the fixes save. Eleven of twelve preventions are open or not enforced.
- The queue at the moment #5036 failed: about 20 jobs ran and 100 waited (lead's note).

## Sources

The lead's list of cases; GitHub's job lists, read on 2026-12-24; commit `48250def2b`; pull requests
#4980, #5023, #5036 and #5043; the data of the two posts of the same day.

Written with AI agents; not reviewed by the maintainer before it was committed.

Text CC BY 4.0; code MIT.
