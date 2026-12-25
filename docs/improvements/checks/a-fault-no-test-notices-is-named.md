---
title: "A fault in changed Rust that no test notices is named"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "3 gaps in the tests found on 25 December and closed; 1 to 13 minutes a crate; no defect in the product found"
---

# A fault in changed Rust that no test notices is named

## The problem

A test can run a line and still not notice when it is wrong. In the code that hides secrets and writes
notes, that is where a later mistake gets through. Shown: with any of three letters taken out of the
rule that knows a private file by its name, every test passed.

## What we did

`pnpm rust:faults` breaks the changed lines of five crates, one small fault at a time, and runs the tests. A
fault that the crate's own tests miss is tried again with the tests of the crates that use it. What is left
is named. The command is `scripts/quality/rust-faults.mjs`; the security review runs it
(`.claude/agents/code-reviewer.md`).

## What it saved

No time; it costs some. On 2026-12-25, on a busy 18-core Mac, one run each: 75 to 484 s a crate on two past
changes, and 13 min 23 s on #5306. There 56 faults could be judged and 11 were left, of which two were real
gaps. A past change showed the third. All three have tests now.

## What we compared it with

- A step that blocks: refused, since a fault left over may change nothing a person can notice.
- The crate's own tests alone: in `secret-text` they missed 83 faults. Of these and one
  more, 25 were left with the tests of its users.
- Tests with random input: they found three real defects, planted faults none. We keep both.

## What it can miss, and when to go back

It does not run the app's own tests, so a named fault may be one they notice. Not every fault left over was
judged. It sees no defect that is already in the code. If the next ten security reviews that run it bring no
test anyone keeps, take it out.

## Where the idea came from

[cargo-mutants](https://github.com/sourcefrog/cargo-mutants) (MIT), and
[a paper on planted faults in changed lines](https://arxiv.org/abs/2102.11378).

## Commits or pull requests

Commits `d000784543`, `a7a5d55598` and `218d5b1527`; #5306. The figures are in
[the experiment](../../experiments/2026-12-25-what-our-rust-tests-did-not-notice.md).
