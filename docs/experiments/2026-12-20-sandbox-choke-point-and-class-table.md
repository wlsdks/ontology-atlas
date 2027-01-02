---
title: One guarded path for our sandbox still let an escape through and grew the code by 25%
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

# One guarded path for our sandbox still let an escape through and grew the code by 25%

## In short

Reviews kept finding the same kind of escape from a sandbox we had built for AI agents. We asked whether one guarded
place for all risky file access works better than a guard for each escape, without more code or slower checks. By
our rules, it does not. The code grew from 2,000 to 2,502 lines, and the next review found one more such escape. The
limit on size was later judged poor, so the verdict rests on the escape.

The new version did stop all 36 attacks that we planted, where the old one stopped 33, but they came from its own
test table. In the end, on 20 December 2026, we removed our sandbox and used the agent's own instead.

## Why we asked

Ontology Atlas is a desktop app in which people and AI agents keep one map of a codebase. An agent could also repair
a piece of code from there. It worked in a folder of its own, and its commands ran in a sandbox that we had built.

The commands were locked in. Our app was not, and it read and wrote in that folder from outside. Suppose a command
leaves a link there that points to a file elsewhere on the disk. If the app follows the link, it changes a file that
the command could never have reached. Four rounds of security review had each found another form of this. Every time
we added a guard and a test for that one form.

## How we tested

We compared two versions of the sandbox:

- **Before** (9ed5ddcaa5): each escape has its own guard.
- **After** (11e634823e): every file access from outside goes through one place. It follows no link, and any error
  stops the work and marks the folder as not to be trusted. A table tests it with 9 things a command could leave
  behind, each against 4 kinds of access, which makes 36 cases.

Before we took any figure of the new version, we wrote down eight measures, their limits and the rule for the
verdict. One sign alone was to reject the change: another escape of the same kind in the next review.

We ran the escapes from the reviews and the 36 planted cases against builds of both versions.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1 and Rust 1.100.0. The load and the
number of timed runs were not recorded.

## What we found

The new version missed two of its limits. It was 502 lines too long, about 25%, and the next review found another
escape. The table shows seven of the eight measures, and our record does not name the eighth:

| Measure (limit) | Before | After | Limit met |
|---|---|---|---|
| Escapes found in the first four reviews, now blocked (all) | 9 of 9 | 9 of 9 | Yes |
| Planted cases stopped (all) | 33 of 36 | 36 of 36 | Yes |
| Lines of code with tests (at most 2,000) | 2,000 | 2,502 | **No** |
| Time of the tests on macOS (at most 10% or 1 s more) | 1.80 s | 1.83 s | Yes |
| Check after each command, on a commit of 1,000 files, median (at most 10% or 20 ms more) | 125–133 ms | 103–106 ms | Yes |
| Tests of this kind of escape that ran on Linux in CI (more than 0) | 0 | No CI run to read | Not measured |
| Escapes of the same kind in the next review (0) | Found in each of 4 reviews | 1 | **No** |

### What the table of cases found

It showed two gaps in the old version, which make up the three cases it failed. The hard link counts twice, for
reading and for writing:

| A command left | Old version | New version |
|---|---|---|
| A hard link, a second name for a file outside | Reading and writing reached the outside file | Reading is refused, writing stays in the folder |
| A pipe in place of a file | Writing waited for ever | Writing replaces it inside the folder |

The first did little harm, because the sandbox did not let a command make a hard link to a file it cannot write.

### What the next review found

The fifth review broke both versions with a race. A job that a command had left running put its link back after the
app had removed it and before the person's own tools followed it. The review also found a second kind of escape.
When a person answered "always allow", later commands skipped our check.

## What we changed

By our rule, the new version was rejected as it stood. We did not go back to the old one and repaired it instead.
After the fifth review, any link was a reason not to trust the folder, and "always allow" was removed from these
sessions (decision 5f378ace). That version blocked all 10 known escapes, at 2,496 lines.

It did not last either. Reviews six and seven found the same kind again: a folder replaced by a link at the right
moment, and a log file of Git® exchanged for a link. A review of the design found another way out, in which a
command built an app, started it, and the app wrote outside and reached the network.

We then asked whether we need a sandbox of our own at all. The maintainer decided that we do not (decision
4b41d75f), and we removed it. That change touched 78 files, with 731 lines added and 5,487 deleted, 4,756 fewer in
all. From then on, commands ran in the sandbox of the agent program, which let them write only in the folder of the
repair and kept the network off.

## What this does not show

- The 36 planted cases come from the new version's own table. The escapes from the reviews are the fairer test, and
  there the two versions are equal.
- The agent that wrote the code also took the times, and how often it ran them is not recorded.
- Nothing ran on Linux in CI.
- One row of the table was never shown to fail when its guard is taken out. We have no record of which row. Our
  figures also count 3 findings as confirmed and repaired, without saying which.
- The sandbox of the agent program left risks too. They are listed in #4772.

## Details

### Was the limit on size a good one?

We no longer think so. The agent that writes these posts had made it from a remark by the main session, which hands
out the work: take away as much as you add. What the maintainer wants is that each piece has a purpose. Judged by
that, the new version does well. Taking out any added guard made a test fail: 7 of 7 in the new module, 2 of 2
checks on the source text, and 4 of 4 in the screens and permissions. What we had removed protected nothing, and the
time was no worse. So the verdict rests on the escape in the next review alone.

Next time we will first ask whether the mechanism should be ours. Then we will fix as limits that each added guard
fails a test when removed, that each removed piece protected nothing, and that the time is no worse.

### The reviews after we removed our sandbox

The same reviewer went on for rounds 8 to 11. Round 8 found a fault that the removal had caused. Round 10 found two
escapes of the old kind in our remaining code. One was a path we used again, which a job left behind could exchange
for a link. The other was a race, which let something out in 3 of 150 tries. In round 11, a settings path spelled
with other capital letters got past our list.

One rule repaired them all: the app was never to use a path again that a conversation could write to, and never to
follow a link in one. The reviewer's last verdict was to ship it.

### Trying the agent program's sandbox

With exactly the settings our app used, 13 of 13 attempts ended as expected and none escaped (claude-agent-acp
0.118.1 and Claude Code 2.1.347). The first try had also shown that we blocked too much: `git status` did not work,
because `.git` could not be read. We did not run the part of Codex that asks for permission, so there each command
asked the person.

### The tests

The old version had 21 tests and the new one 20. Of these, 3 and then 4 can run on Linux. The added one is the table
of cases. None of the first 3 tests this kind of escape, which is why the table above says 0.

## Sources

- The measures, limits and rules, written before any figure of the new version. They are not public.
- The results of the known escapes and the planted cases on builds of three commits, and the coding agent's report
  of the times and of the guards taken out. They are not public.
- The verdicts of reviews 5 to 11, the design review, and the tries with the agent program's sandbox, as the main
  session passed them on. #4772 sums them up.
- Commits 9ed5ddcaa5, 11e634823e, 44c525a4cd and afa089fa95, for the lines, the tests and the table. Decisions
  5f378ace and 4b41d75f.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.

Reworded (2027-01-02): the first version is in the repository's history.
