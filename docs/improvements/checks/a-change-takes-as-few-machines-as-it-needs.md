---
title: A change takes as few CI machines as its work needs
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "estimated over 21 past runs: 17 machine minutes instead of 26 (median); measured on runs of nearly every test: 22 to 25 instead of 28 to 31, and a longer wait"
---

# A change takes as few CI machines as its work needs

## The problem

On 24 December 2026, 21 runs of `Checks` for pull requests took 477 machine minutes. Two causes were shown:

- **Start-up.** A run started up to eleven jobs. Each spent 27 to 66 s on the checkout and the
  installation before its work, and a small change had 78 s of tests.
- **The whole test suite.** 14 of the 21 ran all 2,040 test files. Vitest runs every test when a file its
  configuration is loaded from is named. Eight changes only edited a message: the planner then named
  a file that reads the messages and is part of that configuration. Four added a line to a list inside
  the configuration. Two edited the planner itself.

## What we did

- One job prepares, then says how many machines the change takes: one, and one more for each further four
  minutes of tests. A machine is prepared once and runs its checks beside each other.
- A configuration file that only reads a changed file is replaced by the tests that import it, and the
  list is a data file now (`scripts/ci/classify-change.mjs`, `scripts/ci/run-ci-lane.mjs`).
- The size of the release program is measured before a release, not on a pull request.
- Of the pushes to `main` that wait, only the newest runs. It checks everything since the last green one.

## What it saved

**Estimated.** The 21 runs come to 302 machine minutes instead of 477, the median to 17.3 instead of
26.1, a small change to 3 to 4 instead of 7 to 9. The computation assumed that checks on one machine slow
each other little.

**Measured**, `Checks` alone, on runs that planned nearly every test:

| Run | Plan | Machine minutes | Minutes from start to end |
|---|---|---|---|
| #5143, 51591720870 | old | 27.6 | 10.3 |
| `main`, 51593862601 | old | 29.1 | 7.4 |
| `main`, 51594983091 | old | 27.6 | 9.5 |
| `main`, 51599705608 | old | 30.9 | 8.2 |
| #5145, 51597790871 | new | 25.4 | 11.7 |
| `main`, 51600001192, red | new | 22.0 | 12.5 |

The runs hold different changes. 2.2 to 3.2 of the minutes saved are the program size, which is no longer
measured there. No small change has run under the new plan yet.

**The arithmetic was too kind.** In the first real run (51595855937, red) a third of the tests took 208 s
alone, 311 s beside the lint and text checks and 375 s beside the MCP checks. One test that takes
13 s without the MCP checks beside it ran past its limit of 30 s. The limit now grows with the number of
lanes that share the machine. On `main` the third beside the lint and a Rust test took 515 s.

## What we compared it with

- One machine for every change: a large one would wait 4 to 6 minutes longer.
- A machine for each kind of check, as before: small changes paid mostly for start-up.

## What it can miss, and when to go back

A program over its size limit is found at the release. After a red push to `main`, all merges since the last
green one are candidates. Go back if a check fails only because another ran beside it. The first push
run of `main` under this plan may be such a case: a test of the frame counter read the real clock, met a
delay of about 7 ms and failed. The delay is shown; that the other checks on the machine caused it is
likely. The test is being repaired (#5152). That run also shared its work badly: its three machines worked
for 11.1, 5.1 and 3.9 minutes, because the first had the lint and text checks as well.

## Where the idea came from

[Vitest's list of files that rerun every test](https://vitest.dev/config/forcereruntriggers) and
[GitHub's rule that a group keeps one waiting run](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency).

## Commits or pull requests

#5145. The estimate: runs 51548317635 to 51578637266 of `Checks`. The measured runs stand above.
