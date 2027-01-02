---
title: Test jobs that waited inside a running machine held 12.9 hours of CI in 192 runs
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

# Test jobs that waited inside a running machine held 12.9 hours of CI in 192 runs

## In short

Many AI agents work on our repository at once, and their changes all wait for the same CI machines. We collected the
cases in which time was wasted, to learn why each happened and what keeps it from coming back. By 24 December 2026
there were twelve. In the most important one, test jobs took a machine only to wait inside it for another job. Over
192 runs, such waiting held machines for 12.9 hours.

Only one of the twelve has a prevention that is done. The others are open, or were repaired once without anything to
enforce it. The list holds what one agent noticed, so it does not show how often such waste happens.

## Why we asked

When one agent wastes machine time, all the others wait longer. On pull request #5036 a speed check failed without
having run a single test. It had waited ten minutes for a program that another job builds, and that job was itself
still waiting for a machine.

## How we tested

The main session, the agent that hands out the work, wrote down each case when it met it. We then worked out the
figures again from the raw data, which is GitHub's for CI and the output of our own runs for the local checks. Where
we could not, the text says "from the notes".

We name a cause without a qualifier where the record separates it from others. "Probably" means that others are not
ruled out. A prevention is done, partly done (repaired or agreed, but nothing enforces it) or open.

**Environment.** CI ran on GitHub-hosted Linux, Windows and macOS machines. The local checks ran on a Mac with an
Apple M5 Pro (18 cores, 64 GB) and macOS 27.3. The load was not recorded.

## What we found

### Jobs held a machine in order to wait

The test jobs start beside the job that builds the program they need, and they wait for it inside a running machine.
When the queue is full, the waiting jobs take the very places that the builder needs.

From 22 December 10:20 to 24 December 01:32 UTC, 192 runs held machines for 12.9 hours in this way. It is spread
unevenly. In the median run it was 0.9% of the machine time, and at the 90th percentile 34.6%. The longest of 1,252
waits took 834 s, and none of those waits failed. The failed wait on #5036 is not among them, because that pull
request was opened after this period had ended. We counted only the last attempt of each run.

The commit that introduced this, 48250def2b, says why it was built so. It names the gain: about 17 s on each run, and
about 60 s when Rust code changes. It says nothing about a full queue.

What would prevent it is not built yet. CI should first look whether the program has already been built and stored. If
so, no builder needs to start. If not, let GitHub hold the test jobs back until it is built, so that they take no
machine.

### The other eleven cases

Six of them concern CI and the way a change reaches `main`:

| What happened | Why | Prevention |
|---|---|---|
| #5043, a pull request that joined waiting ones for one test run, was closed, and its runs stayed in the queue. From 21 to 23 December, 36 such runs used 7.5 machine hours | Closing does not cancel runs | Open: the landing tool should cancel them |
| A change is checked on its own and again in the joined run | A merge asks for both | Partly done: finished branches are joined first. Open: the full set of checks only once |
| #5023 entered the queue for merging while its own checks were red | A script went on, whatever the wait had answered | Partly done: the script stops. Open: the landing tool had accepted it too |
| The maintainer was told that CI had used 347 machine hours, and it was 202 | A rerun lists old jobs again, and jobs without a machine were counted | Done: the script counts each job once |
| GitHub returned no run for the five days we tried between 5 and 18 December | We do not know | Partly done: we save the raw data at every stage |
| 229 jobs for a Mac never got a machine in three days | GitHub had no capacity, by its own notice. Our own limit is ruled out | Partly done: Mac checks left pull requests (#4980) |

The other five happened on our own computer:

| What happened | Why | Prevention |
|---|---|---|
| Local checks took 43.0 hours in four days, 25.1 of them in two kinds of test that CI repeats | Probably the agent and the main session ran the same list. The logs do not say who ran it | Open: a smaller local list is being built |
| A merge lost two new tests | A conflict was settled by taking one whole file | Partly done: the tests are back. Open: a check that names dropped lines |
| A test failed because another working folder ran it at the same moment | Both used one fixed name in the temporary folder | Partly done: repaired. Open: a check for fixed names |
| An agent deleted the files of other agents | They shared a folder, and it was cleaned by a name pattern | Partly done: one folder for each agent, not enforced |
| Build output filled 71 GB in one folder (from the notes) | Every trial built its own copy | Open: one build folder for each agent, removed at the end |

Several of them probably share a cause. Something that is right for one worker is wrong for many, such as a shared
folder, a fixed name, or a speed-up that was judged on one run.

## What we changed

Mac checks left pull requests (#4980), and the script that counts machine hours is repaired. The other repairs are
habits or single fixes, so those cases can return. The lesson we take is to judge a speed-up by what it does to the
queue, and not only to its own run.

## What this does not show

- We do not know how often each case happens. Most were seen once, and only what the main session noticed is here.
- Nobody checked each cause independently. Where a row has no figure, the cause is the main session's own finding.
- We do not know what the repairs save. Eleven of the twelve preventions are open or not enforced.
- We did not measure the queue at the moment #5036 failed. The notes say that about 20 jobs ran and 100 waited.

## Sources

- The main session's list of cases, which is not public.
- GitHub's lists of jobs, read on 24 December 2026.
- Commit 48250def2b, and pull requests #4980, #5023, #5036 and #5043.
- The data of two posts of the same day, [before the changes](2026-12-24-checks-and-landings-before-the-changes.md)
  and [why checks took so long](2026-12-24-why-checks-and-landings-took-so-long.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

The maintainer did not review the first version before it was committed.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
