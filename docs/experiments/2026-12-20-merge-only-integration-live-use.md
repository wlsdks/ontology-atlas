---
title: One full check after 26 merges found 3 defects that the parts' own checks had missed
doc_type: experiment
status: historical
area: harness
id: 2026-12-20-merge-only-integration-live-use
date: 2026-12-20
subjects:
  - integration:add
  - integration:pr
  - checks:changed
method: trial
metrics:
  merges: 26
  slice_branches: 10
  merge_s_median: 2
  merge_s_max: 5
  merge_s_total: 51
  merge_conflicts: 1
  per_merge_checks: 0
  whole_tree_runs: 6
  whole_tree_wall_s: 905.92
  whole_tree_steps: 37
  whole_tree_failed_steps: 4
  whole_tree_wall_s_run_2: 1009.83
  whole_tree_steps_run_2: 39
  whole_tree_failed_steps_run_2: 0
  whole_tree_wall_s_run_3: 811.93
  whole_tree_failed_steps_run_3: 2
  whole_tree_wall_s_run_4: 911.2
  whole_tree_failed_steps_run_4: 2
  whole_tree_wall_s_run_5: 767.99
  whole_tree_failed_steps_run_5: 1
  whole_tree_wall_s_run_6: 2487.16
  whole_tree_failed_steps_run_6: 0
  whole_tree_real_defects: 3
  whole_tree_false_failures: 1
  unused_exports_found: 18
  windows_compile_errors: 26
  failed_tests_missed_by_slice_check: 14
verdict: inconclusive
links:
  - docs/experiments/2026-12-20-test-each-merge-vs-test-once.md
  - docs/specs/2026-12-19-weeds-lens.md
  - https://github.com/wlsdks/ontology-atlas/pull/4772
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 17.69
  load_avg_1m_max: 28.25
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus unrecorded; slices: opus unrecorded"
  ci_runner: none
  base_commit: "ee806f0571e78a33e6587d8f1a77887631640e1e"
---

# One full check after 26 merges found 3 defects that the parts' own checks had missed

## In short

Several AI agents built one large feature in parallel, and we joined their branches without the checks that we
usually ran after each merge. We wanted to know whether that stays cheap without letting failures slip through. The
26 merges took a median of 2 s each and 51 s in all. The first full check at the end then failed in 4 steps. Three
were real defects, which no agent's own check had shown, and one was a false alarm.

We call the result undecided. We had set no mark beforehand, did not run the feature the other way for comparison,
and the pull request had not landed when this was first written.

## Why we asked

Checking the joined code after each merge costs minutes every time. In a
[trial](2026-12-20-test-each-merge-vs-test-once.md) that was still running when these merges began, checking once at
the end saved 23.8% of the time. That was below the 30% we had asked for, so our rule stayed as it was. We also
wanted to see the cheaper way on real work.

The real work was a view that counts workarounds in a codebase and marks the worst places on a map (#4772). It was
built as parallel parts.

## How we tested

The main session, the agent that hands out the work, merged each branch with `git merge --no-ff` as it came back. It
wrote down the time, the branch, the seconds, the conflicts and the load of the machine. Between merges it ran none
of the usual checks, only single ones that it had a reason for. Each agent had checked its own branch before handing
it over.

The full check, `pnpm integration:pr`, ran at the end. It went on after a failed step, so one run showed all
failures. Because `main` kept moving, it had to run again and again. This post covers the first six runs.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1 and the Node.js® runtime v24.24.0. The
load over one minute had a median of about 14.7 at the merges (3.35 to 28.25). How many other sessions and working
folders were active was not recorded.

## What we found

### Merging cost under a minute

The log holds 26 merges of 10 branches, made on 2026-12-19 between 17:33 and 19:48 UTC. A branch that had gained new
commits was merged again. Nine branches belonged to the feature and one cleaned up timers. A merge took 0 to 5 s.
One of them had a conflict, in an import line, and both sides were kept.

### The first full check found what the parts could not show

The first full check had 37 steps. Of these 4 failed, and 3 of the failures were real:

- 18 exports were used by nobody.
- The app did not compile for Windows, with 26 errors.
- Two tests in a real browser failed, although each of the parts involved had passed alone.

The browser tests are the clearest case of parts that break each other. In one, two changes together hid a row of
the ranked list. In the other, the timer cleanup made the map's camera overshoot for 20 to 25 frames. An agent that
repairs bugs found both causes in 22 minutes, and each repair has a test that fails when the repair is taken out.

The fourth step was a false alarm: a server that the test needs was being rebuilt at that moment.

### Later failures mostly came with a newer `main`

The table gives the failed steps of all steps in a run. Their number differs, because the check picked its steps by
what had changed:

| Run | Wall time | Failed steps | Cause |
|---|---|---|---|
| 1 | 905.92 s | 4 of 37 | The three defects and the false alarm above |
| 2 | 1009.83 s | 0 of 39 | |
| 3 | 811.93 s | 2 of 39 | The rules our agents load came to 20,003 bytes, over our limit of 20,000, once the feature met `main`. A browser test failed on a helper that was unreliable on `main` too (it failed 6 of 25 times there, on its own) |
| 4 | 911.20 s | 2 of 36 | A new test on `main` found a path missing from the Windows check. One part's files were not formatted |
| 5 | 767.99 s | 1 of 36 | An export used only by tests, which had come from `main` about 1 h earlier |
| 6 | 2,487.16 s | 0 of 36 | |

Apart from the unformatted files, every failure in runs 3 to 5 involved `main`.

Run 6 was by far the slowest. A newer `main` had changed the input of every step, so none could be skipped, and
other sessions were loading the Mac, which we did not measure. The cause was not settled.

### One failure showed before the end

The timer cleanup had also broken a unit test of the loop that runs animation frames, in all 14 of its cases. This
was seen before the first full check; what showed it was not recorded. That branch's own check had not shown it,
because the check stopped at the first failing step and had stopped earlier.

## What we changed

The real failures were repaired on the joined branch, which became the draft pull request #4772. We did not change
our rule for merging.

A reviewer had proposed one more check of a single line. We wrote a test for it, and the test still passed with the
line taken out, since an existing check covered the case. We dropped both.

## What this does not show

- We do not know what checks after each merge would have caught. Our usual check for a part left out the search for
  unused exports, the Windows check and the browser tests. We believe it would have missed all three defects, and
  did not measure it.
- The total cost is unknown. The single checks, each branch's own check, the repairs and the conflict were not
  timed.
- The main session believed that only a full check could show the broken frame loop. That is not so, since the
  branch's own check would have reached it too, had it gone on after its first failure.
- This is one feature on one busy machine. The same agent built the procedure, used it and judged the failures.

## Details

In run 4, a rule file also conflicted with `main`. It was resolved by what each side meant and came to 19,999 bytes.

After run 6 the push failed because the network connection was reset. A further run, on a still newer `main`, ran 16
steps and skipped 60 that had passed before.

The first merge, which brought in the shared definitions, is not in the log. The branch's history therefore holds 27
merges on top of ee806f0571.

## Sources

- The log of the 26 merges; we computed the median and the sum from it. It is not public.
- The results file of the full checks 1 to 6, and the main session's notes on the conflict, the frame loop, runs 3
  to 6 and the dropped check. They are not public either.
- #4772: the merges, the conflicts and the causes of the failures.
- The [trial](2026-12-20-test-each-merge-vs-test-once.md) of the same day, with its times.
- The [post on full checks on one Mac](2026-12-20-verification-contention-on-one-mac.md), for the other sessions
  during run 6.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its owner.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it gave a newer `main` as the one cause of the slow run 6. Another post of that day also names load from other sessions, which nobody measured. The cause was not settled.
