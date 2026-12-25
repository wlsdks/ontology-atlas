---
title: "Random input found 3 defects, planted faults none"
doc_type: experiment
status: historical
area: gate
id: 2026-12-25-what-our-rust-tests-did-not-notice
date: 2026-12-25
subjects:
  - property tests
  - mutation testing
  - rust:faults
method: trial
metrics:
  random_tested_crates: 4
  random_found_defects: 3
  random_missed_defects_found_by_reviewer: 2
  random_texts_m_before_fix_est: 30
  random_texts_showing_token_before_fix: 1045
  random_texts_m_after_first_fix: 36
  random_texts_showing_token_after_first_fix: 0
  random_texts_m_compared_after_second_fix: 15.3
  faults_planted: 393
  faults_not_compiling: 22
  faults_caught: 227
  faults_timed_out: 16
  faults_missed_by_own_tests: 128
  planted_faults_revealing_product_defects: 0
  planted_faults_gaps_given_tests: 3
  secret_text_faults_missed_by_own_tests: 83
  secret_text_faults_missed_with_user_tests: 25
  changed_lines_faults_missed_with_user_tests: 11
  changed_lines_wall_s: 803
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
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: claude-opus-5-6 unrecorded; code-reviewer: claude-opus-5-6 high"
  ci_runner: none
  base_commit: "1d22ca6ef59f9ba3818067a7ddb898b079fe7b58"
verdict: adopted
links:
  - https://github.com/wlsdks/ontology-atlas/pull/5306
  - https://github.com/wlsdks/ontology-atlas/pull/5309
---

# Random input found 3 defects, planted faults none

## Question

This repository holds 5,491 Rust test functions. Do two known techniques, random input and planted faults,
still find something they miss?

Yes, but different things. Random input found three defects in the product. 393 planted faults found no
defect; they showed three gaps in the tests, which now have tests.

## Why it mattered

Some of this code hides secrets or writes a person's notes. A test can run a line and still not notice when
it is wrong. We had to decide which technique to keep, and whether it may block a merge.

## Method

**Random input** (property tests, crate `proptest`): a test joins random pieces into a text and checks a
promise, for example that a planted token is never shown. We tried four crates: `secret-text`, which masks
secrets, `terminal-host`, `agent-protocol` and `mcp-server`.

**Planted faults** (mutation testing, `cargo-mutants` 27.1.0): the tool breaks one small thing in the code
and runs the tests. If they pass, the fault was missed. We ran it on part of `secret-text`, on
`wire-shape`, on three past changes of `main` (only the lines each touched), and through the new command
`pnpm rust:faults` on #5306.

**Environment**: the busy 18-core Mac in the frontmatter, load not sampled, one run each. `base_commit` is
where the command's branch starts; the commit of the two crate runs was not noted.

## Results

### Random input

| Masking code | Random texts | Planted token shown |
|---|---|---|
| Before the fix | about 30 million | 1,045 times |
| After the first fix | 36 million | 0 |
| After the second fix, compared with the old code | 15.3 million | in none more often than before |

No text crashed it. The defects:

- **Masking, two places**: a GitHub token was shown where a user's name stands in an address, and after
  `curl -u` (#5306).
- **Terminal, one**: taking a question out of a terminal's kept output could make a new question from the
  pieces beside it (#5309). An existing test had recorded the old behaviour as expected.
- **`agent-protocol` and `mcp-server`**: none found.

An independent review then found two masking faults the random test had missed: a token joined to its option,
and a crafted 200 KB line that took 6.6 s. Its word list held the pieces for neither: a random test finds
only what its pieces can form.

### Planted faults

Tests of the crate itself only ("late": out of time):

| Code | Faults | Caught | Missed | Late | Not compiled | Time |
|---|---|---|---|---|---|---|
| `secret-text`, 168 of 670 | 168 | 74 | 83 | 7 | 4 | not noted |
| `wire-shape` | 82 | 44 | 26 | 0 | 12 | not noted |
| 28f3071c29, `vault-edit` | 34 | 33 | 0 | 0 | 1 | 75 s |
| 35176e91bb, `agent-undo` | 38 | 34 | 2 | 0 | 2 | 484 s |
| 35176e91bb, `confined-files` | 12 | 9 | 3 | 0 | 0 | 89 s |
| #5306, `secret-text` | 59 | 33 | 14 | 9 | 3 | 803 s, with the second round |

The third past change, c695a9ee02, did not start: a test that itself starts Cargo met the tool's job server,
which the command now turns off.

**A crate judged by its own tests looks worse than it is.** We ran 84 faults of `secret-text` again, the 83
missed and one more, with the tests of the crates that use it: 53 were caught, 6 ran out of time, 25 were
missed. On #5306 the same step took 14 down to 11.

**What the missed ones were worth.** The three in `confined-files` were one gap: three joined letters in the
rule that knows a private file by its name. Of the 11, two were gaps: a password that is itself a token,
where the fault crashes the program, and a short word that only starts like a token. The other missed faults
were not all judged.

## What we changed

- The random tests stay in the four crates, and the defects are fixed (#5306, #5309).
- The three gaps have tests (218d5b1527, a7a5d55598).
- `pnpm rust:faults` tries the changed lines of five crates that hide secrets or write notes. The security
  review runs it on demand. It blocks nothing: a missed fault may change nothing a person can notice, and a
  crate took 1 to 13 minutes.

The command goes if the next ten security reviews that run it bring no test anyone keeps.

## What it does not show

- **That the code is free of such defects.** The terminal test used our own reader as its judge, so it cannot
  see where that reader is wrong. The review used the real terminal library and found older gaps, still open
  and listed in #5309. #5306 lists one rare form still shown.
- **How often a planted fault finds a real gap.** Not every missed fault was judged.
- **What the app's own tests would catch.** They were not run.
- **A steady cost.** One run each, one busy machine; the random runs were not timed.
- **393 distinct faults.** They add up six runs, two of them on `secret-text`.
- **A neutral eye.** The agents that built the command measured it.

Not tried: a run in CI, fuzzing guided by coverage, and Miri beyond one file (`words.rs` in `vault-index`,
which passed).

## Sources

This session's runs, 25 December 2026, 18-core Mac, other sessions working beside it: every count and time no
pull request holds. #5306 and #5309: the defects, reviews, 6.6 s and 15.3 million texts. 218d5b1527,
a7a5d55598, d000784543: the tests and the command. Test functions: `#[test]` lines at d000784543.

Written with AI agents; not reviewed by the maintainer before it was committed.

Text CC BY 4.0; code MIT.
