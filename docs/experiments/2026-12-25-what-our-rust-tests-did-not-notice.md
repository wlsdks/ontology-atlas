---
title: Random input found 3 bugs our Rust tests missed; mutation testing found 3 test gaps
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

# Random input found 3 bugs our Rust tests missed; mutation testing found 3 test gaps

## In short

This repository holds 5,491 Rust test functions, and we wanted to know whether two known techniques still find
something they miss. They did, but different things. Random input found 3 bugs in the product. Of 393 small bugs
that we planted in the code, none led us to a bug in the product, but they showed 3 gaps in the tests, which now
have tests.

We keep both. The random tests stay in the test suite, and a new command plants bugs in changed lines on demand
and blocks nothing. Random input is no proof either: an independent review found 2 more bugs in the same code.
Each run was done once, on one busy machine.

## Why we asked

Ontology Atlas is a desktop app in which people and AI agents keep one map of a codebase. Some of its code hides
secrets, for example in the commands of an agent that it shows on screen. Other code writes a person's notes. A
test can run such a line and still not notice when the line is wrong.

We had to decide which of the two techniques to keep, and whether it may block a merge.

## How we tested

Random input (property tests, with `proptest`) joins random pieces into a text and checks a promise. One promise is
that an access token inside the text is never shown. We tried this on four crates, which are Rust packages:
`secret-text` hides secrets, `terminal-host` runs the terminals, `agent-protocol` reads the messages of agents, and
`mcp-server` answers their requests.

Mutation testing (with `cargo-mutants` 27.1.0) plants bugs. The tool breaks one small thing in the code and runs the
tests. If they all pass, they missed the bug. We ran it on part of `secret-text` and on `wire-shape`, which defines
the data that passes between the app's page and its Rust code. We also ran it on the lines that two past changes had
touched, and on the fix of a bug in hiding secrets (#5306), there through the new command `pnpm rust:faults`. A run on
a third past change did not start (see "Details").

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1, Rust 1.100.1, and agents on
`claude-opus-5-6`. Each run was done once, with other work beside it, and we did not sample the load.

## What we found

### Random input found three bugs

Two of them were in hiding secrets (#5306). A GitHub token was shown where it stood in the place of a user's name,
in a web address or after `curl -u`:

| Case | Text |
|---|---|
| The command | `curl -u <token>:x-oauth-basic https://host` |
| What was shown | `curl -u <token>:•••• https://host` |
| What should have been shown | `curl -u ••••:•••• https://host` |

The third was in the terminal (#5309). A program can ask its terminal a question by printing a control sequence, and
the terminal types the answer. Before Atlas draws the past output of a terminal again, it takes those questions out,
so that none is answered twice. Here one question stood inside the start of another sequence. `ESC` is the escape
character, with which such a sequence begins:

| Case | Text |
|---|---|
| The past output | `ESC [ 6`, then a whole question, then `n` |
| What was left | `ESC [ 6 n`, which is a new question |
| What should have been left | `n` |

An existing test had recorded the old result as the expected one. In `agent-protocol` and `mcp-server`, random input
found nothing.

We counted how often the code that hides secrets let the token through:

| Version | Random texts | Token shown |
|---|---|---|
| Before the fix | about 30 million | 1,045 times |
| After the first fix | 36 million | 0 times |

After a second fix we ran the code from before both fixes and the code with both on the same 15.3 million texts. In
none of them did the newer code show the token more often than the older code. No random text crashed this code.

The second fix was needed because random input had missed two bugs. An independent review of the first fix found
them: a token joined to its option without a space, and a crafted line of 200 KB that took 6.6 s. A random test
finds only what its pieces can form, and ours had the pieces for neither. The second fix repaired both. It was not
reviewed again.

### Planted bugs found three gaps in the tests

We first ran only the tests of the crate that held the planted bug. They missed 128 of 393. A planted bug counts as
out of time when the tests did not end within the tool's limit, and some did not compile, so no test could run:

| Planted | Caught | Missed | Ran out of time | Did not compile |
|---|---|---|---|---|
| 393 | 227 | 128 | 16 | 22 |

That makes a crate look worse than it is, because other crates test it too. We tried 84 bugs in `secret-text`
again, the 83 missed and one more, with the tests of the crates that use it. Those caught 53, ran out of time on 6
and missed 25. For the fix in #5306, the same step took the missed bugs from 14 to 11.

We did not judge all the bugs that were still missed. Among those we did judge, three gaps were real:

- macOS reads the joined letters `ff`, `fl` and `ffl` in a file name as separate letters. The rule that knows a
  private file by its name must too. No test noticed when one of the three was taken out.
- A password can itself be a token. With the check for that case taken out, the program crashes.
- A short word that only starts like a token must stay readable.

## What we changed

The three bugs are fixed, and the random tests stay in the four crates (#5306, #5309). The three gaps have tests
(218d5b1527, a7a5d55598).

The command `pnpm rust:faults` plants bugs in the changed lines of five crates that hide secrets or write notes. The
security review runs it on demand, and it took 1 to 13 minutes a crate. It blocks no merge, because a missed bug may
change nothing a person can notice. We remove it if the next ten security reviews that run it bring no test anyone
keeps.

## What this does not show

- The code may still hold such bugs. The terminal test used our own reader as its judge, so it cannot see that
  reader's mistakes. Its review used the real terminal library and found older gaps, listed in #5309. And
  #5306 lists one rare form of a token that was still shown. Both have been repaired since, in #5322 and in commit
  6cb46e9265.
- We cannot say how often a planted bug finds a real gap, since we did not judge every missed one.
- The app's own tests were not run. They might catch some of the missed bugs.
- The times are from one run each on a busy machine. The random runs were not timed.
- The 393 are not all different bugs. They add up six runs, two of them on `secret-text`.
- The agents that built the command also measured it.

## Details

Each run of planted bugs, judged by the tests of the crate itself. Of the crates not named so far, `vault-edit`
works out the new text of a changed note, `agent-undo` keeps copies so that a person can take back what an agent
wrote, and `confined-files` opens and writes files inside the chosen folder only.

| Code | Planted | Caught | Missed | Ran out of time | Did not compile | Time |
|---|---|---|---|---|---|---|
| `secret-text`, 168 of 670 possible | 168 | 74 | 83 | 7 | 4 | not noted |
| `wire-shape` | 82 | 44 | 26 | 0 | 12 | not noted |
| 28f3071c29, `vault-edit` | 34 | 33 | 0 | 0 | 1 | 75 s |
| 35176e91bb, `agent-undo` | 38 | 34 | 2 | 0 | 2 | 484 s |
| 35176e91bb, `confined-files` | 12 | 9 | 3 | 0 | 0 | 89 s |
| #5306, `secret-text` | 59 | 33 | 14 | 9 | 3 | 803 s, with the second try |

The three missed in `confined-files` are the gap with the joined letters. The other two gaps are among the 11 still
missed in #5306.

The third past change, c695a9ee02, did not start. One of its tests starts Cargo itself and met the job server of
the tool. The command now turns that server off.

The branch of the command starts at commit 1d22ca6ef59f9ba3818067a7ddb898b079fe7b58. We did not note the commit of the
runs on `secret-text` and `wire-shape`.

We did not try a run in CI or random input guided by coverage. We tried Miri, which looks for undefined behaviour,
on one file only (`words.rs` in `vault-index`), and it passed.

## Sources

- The runs of 25 December 2026, for every count and time that no pull request holds. Their logs are not public.
- #5306 and #5309: the three bugs, the reviews, the 6.6 s and the 15.3 million texts.
- 218d5b1527 and a7a5d55598: the new tests. d000784543: the command.
- The test functions are the lines with `#[test]` at d000784543.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

The maintainer did not review the first version before it was committed.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
