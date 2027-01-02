---
title: "In 115 of 312 runs where the agent said tests pass, its last tests did not show it"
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

# In 115 of 312 runs where the agent said tests pass, its last tests did not show it

## In short

A coding agent ends its work with a message such as "all tests pass". Our app can show beside it what it saw of the
tests. We counted how often the two differ. In 400 public runs, 312 last messages matched a pattern for "tests
pass". For 115 of those, the app would not have said "passed". In 65 of the 115, the newest run of a test command
had failed.

A difference is not yet a false statement, since an older test may still hold. We built the display. The replay
showed no failed test that our rule called passed, but a reviewer and use of the app found faults it had not shown.

## Why we asked

Our desktop app, Ontology Atlas, runs coding agents for a person. We wanted it to show, above an agent's own report,
which tests, type checks and lints it saw the agent run.

That is worth the space only if the two differ often enough. It does harm if the app says "passed" where a test
failed.

## How we tested

We took the first 400 runs of an open data set of agent runs, SWE-rebench OpenHands trajectories (link under
"Sources"). They are not a random sample. Each run holds the agent's commands with their output and exit code,
13,228 in all. We passed every command through the app's own rule, which decides whether a check passed, failed or
cannot be told. A script then compared the results with the recorded edits and judged the end of each run:

- **Passed:** after the last edit, at least one test command passed and none failed. The result of another may not
  be known.
- **Failed:** after the last edit, the newest result of at least one test command was a failure.
- **Outdated:** no test ran after the last edit. Edits to files that a removal command named do not count.
- **No test:** there was no test command.
- **Found none:** the test command found no test.
- **Not known:** the result could not be told.

A pattern decided whether the last message says that tests pass. It looks for "test pass" or "tests pass", which
also finds "passed". It also looks for "all", "existing" or "unit", then "test", then "pass" close together in one
sentence. A second pattern looked for a word of failure: "fail", "not run", "not pass", "unrelated" or
"pre-existing".

The script only imitates the step that finds outdated tests. The app itself compares the times of changed files.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1 and Rust 1.101.0, on 2027-01-02. The
main session ran Claude Opus 5.6. We replayed the rule as of commit `58b60bc85a` and, for comparison, `50e4109db9`,
which is two repairs earlier. The load was not recorded. There were 5 sessions of agents and 13 working copies of
our repository, counted just after the replay.

## What we found

Of the 312 runs that say tests pass, 197 end with passed tests by our rule. The other 115 are in the rows below the
first:

| End of the run, by our rule | Runs | Message says tests pass | Of these, without a word of failure |
|---|---|---|---|
| Passed | 208 | 197 | 144 |
| Failed | 85 | 65 | 39 |
| Outdated | 93 | 43 | 21 |
| No test | 10 | 6 | 5 |
| Found none | 3 | 1 | 1 |
| Not known | 1 | 0 | 0 |
| All | 400 | 312 | 210 |

Some of these messages name a failure as well. If we count only those without any word of failure, 66 of 210 did not
end with passed tests.

An outdated test may still pass, and a failed one may have failed before the agent began. We do not know why the
failures were left.

### The replay showed no failed test called passed

The rule called 1,663 checks passed, and all of them had exit code 0. That is no independent proof, because the rule
itself reads the exit code and the output. So we looked for a word of failure in the output of these checks. Five
had one. We read them by hand: three had skipped tests, two had printed errors while their tests passed, and none
had failed.

The replay did not show what other looks found:

| Found by | Fault in the rule | Repaired in |
|---|---|---|
| A reviewer who had not written it | Seven ways in which a failure could hide, such as a test file that did not load while the command ended in `tail` | `50e4109db9` |
| Use of the built app | "Passed" although no test had run | `57bfd19892` |
| Use of the built app | A merge in another folder counted as an edit, so passed tests read as outdated | `58b60bc85a` |

Here is the second of them:

| | |
|---|---|
| The command | `node --test --test-name-pattern=<name>`, with a name that no test of the file has |
| What it printed | `✔ test/cart.test.js` and `pass 1`, because it counts the file itself as one pass |
| What the app said | Passed |
| What it should have said | No test ran |

## What we changed

The app now shows the checks beside the agent's report (#5607, still open when the first version of this post was
written). The faults above are repaired.

The replay on public runs told us how often the two differ. The faults came from using the app and from a reader who
had not written the rule.

## What this does not show

- A pattern does not read. A message that says one test file passes and names a failure elsewhere still counts as
  "tests pass". Of the 65 over failed tests, 26 hold a word of failure and 39 none. Other wordings are missed.
- Nearly all of these runs are Python tests and come from one agent program. It is not Claude Code or Codex in our
  app, so the shares are no forecast for them.
- A failure with exit code 0 and no word about it would not be seen.
- We had mended the rule after earlier replays of these same runs, so they are no fresh test.
- The main session built the rule, wrote the script and read the five outputs.

The result holds for the rule at `58b60bc85a`. A changed rule needs a new replay.

## Details

By single check, the rule called 1,663 passed, 480 failed and 149 without any test found. For 127 the result was not
known. All were tests, and none was a type check or a lint.

Both versions of the rule gave the same answers, byte for byte. That is probably because no command in these runs
holds `node --test`, `git merge` or `git pull`, which are the cases of the two repairs between them.

The replay used a test that is not committed.

The five outputs held a count of failures, "FAILED", a traceback, or a missing module or command.

## Sources

- The script that judged the replay, and its output. The totals, 115, 66 and 26 are sums and differences of its
  counts.
- The input of the replay and the two files of answers, searched and compared by script.
- [SWE-rebench OpenHands trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-openhands-trajectories),
  revision 35455389, CC BY 4.0. Code inside keeps its own licence. Only counts are given here.
- Commits `50e4109db9`, `57bfd19892` and `58b60bc85a`, and #5607 with the research note it adds. The example of the
  false "passed" follows the test in `57bfd19892`. The count of seven comes from the main session; the commit gives
  none.

The script, its output, the two files of answers and the record of the main session are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2027-01-02, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
