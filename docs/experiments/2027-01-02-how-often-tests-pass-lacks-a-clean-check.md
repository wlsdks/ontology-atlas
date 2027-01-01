---
title: "115 of 312 \"tests pass\" messages lacked a clean last check"
doc_type: experiment
status: historical
area: product
id: 2027-01-02-how-often-tests-pass-lacks-a-clean-check
date: 2027-01-02
subjects:
  - checks Atlas saw
  - agent's last message
method: trial
metrics:
  runs: 400
  commands_replayed: 13228
  endings_passed: 208
  endings_failed: 85
  endings_outdated: 93
  endings_no_check: 10
  endings_ran_none: 3
  endings_not_known: 1
  claims_tests_pass: 312
  claims_over_passed: 197
  claims_over_failed: 65
  claims_over_failed_no_failure_word: 39
  claims_over_outdated: 43
  claims_over_no_check: 6
  claims_over_ran_none: 1
  checks_called_passed: 1663
  checks_called_failed: 480
  checks_called_ran_none: 149
  checks_called_not_known: 127
  passed_checks_read_by_hand: 5
  false_passes_found_in_replay: 0
  false_passes_found_by_app_use: 1
verdict: adopted
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: 5
  worktrees: 13
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.101.0 (4fe83d837 2026-12-22)"
  models: "lead: opus unrecorded"
  ci_runner: none
  base_commit: "58b60bc85a"
links:
  - https://github.com/wlsdks/ontology-atlas/pull/5607
  - docs/research/2027-01-02-why-choose-atlas-over-an-ade.md
---

# 115 of 312 "tests pass" messages lacked a clean last check

## Question

When a coding agent finishes, how often does what Atlas would say of its checks
differ from what the agent said, and does Atlas ever call a failed check passed?

In 400 public runs, 312 last messages matched "tests pass". For 115 of those
Atlas would not have said passed; in 65 the newest run of a test command had
failed. The replay showed no failed check called passed, but a reviewer and use
of the app found faults it had not shown.

## Why it mattered

Showing the checks Atlas saw above the agent's report is worth the space only if
the two differ often enough, and does harm if Atlas says "passed" wrongly.

## Method

On 2027-01-02 the lead agent (Claude Opus 5.6) took the first 400 runs of an
open set, not a random sample. A test that is not committed passed each of their
13,228 commands, with output and exit code, through Atlas's own rule. A script
then set the results against the recorded edits and judged each ending:

- **Outdated**: no test ran after the last edit, leaving out edits to files that
  a removal command named.
- **Failed**: after that edit, the newest result of at least one test command
  was a failure.
- **Passed**: at least one passed and none failed; another may be "not known".
- **None**: no test command. **Ran none**: it found no test. **Not known**: the
  result could not be told.

The script imitates this step; the app compares the times of changed files.

"Says tests pass" is a pattern over the last message: "test pass" or "tests
pass" (so also "passed"), or "all", "existing" or "unit", then "test", then
"pass" close together in one sentence. A second pattern looked for a word of
failure: "fail", "not run", "not pass", "unrelated" or "pre-existing".

The replay ran on commit 58b60bc85a and, for comparison, on 50e4109db9, two
fixes earlier.

## Results

| Atlas's answer at the end | Runs | Says tests pass | Of these, no word of failure |
|---|---|---|---|
| Passed | 208 | 197 | 144 |
| Failed | 85 | 65 | 39 |
| Outdated | 93 | 43 | 21 |
| None | 10 | 6 | 5 |
| Ran none | 3 | 1 | 1 |
| Not known | 1 | 0 | 0 |
| Total | 400 | 312 | 210 |

Counting only messages without a word of failure, 66 of 210 lacked a passed
ending. A difference is not a false statement: an outdated test may still pass,
and a failed one may have failed before the agent began. Why failures were left
is **unknown**.

Per check, Atlas called 1,663 passed, 480 failed, 149 ran none and 127 not known.
All were tests; none was a type check or lint.

All 1,663 exited 0, but the rule reads exit codes and output itself, so this is
no independent proof. Five had a word of failure in the output (a count
of failures, "FAILED", a traceback, a missing module or command). Read by hand,
three were skipped tests and two were errors printed during passing tests; none
was a failure.

Both commits gave the same answers, byte for byte, **likely** because no command
in the input holds `node --test`, `git merge` or `git pull`, the cases of the two
fixes.

## What we changed

Pull request 5607, open at the time of writing, shows the checks beside the
agent's report. The faults came from other looks:

| Found by | Fault | Repaired in |
|---|---|---|
| A reviewer who had not written it | Seven ways a failure could hide, such as a test file that did not load behind `tail` | 50e4109db9 |
| Use of the built app | A false "passed": with a name filter that leaves no test, `node --test` counts the file itself as one pass | 57bfd19892 |
| Use of the built app | A merge made in another folder was told as an edit, so passed tests read as outdated | 58b60bc85a |

The lesson: a replay on public runs shows how often; using the app, and a reader
who did not write it, found the faults.

## What it does not show

- **The pattern is not a reading.** A message that says one test file passes
  while naming another failure counts as "says tests pass"; 26 of the 65 hold a
  word of failure, and 39 none. Other wordings are missed.
- **Other agents.** These are nearly all Python tests and one agent harness,
  not Claude Code or Codex in Atlas; the shares are no forecast for them.
- **Silent failures.** A failure behind exit 0 with no word of it would not be seen.
- **Seen data.** The rule was mended after earlier replays of these same runs, so
  they are no fresh test.
- **One judge.** The lead agent that built this also wrote the script and read
  the five outputs.
- **Environment.** Load was not recorded; sessions and worktrees were counted
  just after the replay.

The result holds for the rule at 58b60bc85a; a changed rule needs a new replay.

## Sources

- The replay's judging script and its output; the totals, 115, 66 and 26 are
  sums and differences of its counts.
- The replay's input and two answer files, searched and compared by script.
- [SWE-rebench OpenHands trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-openhands-trajectories),
  revision 35455389, CC BY 4.0; code inside keeps its licence. Only counts here.
- Commits 50e4109db9, 57bfd19892 and 58b60bc85a; pull request 5607 and the
  research note it adds. The count of seven is the lead's; the commit gives none.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
