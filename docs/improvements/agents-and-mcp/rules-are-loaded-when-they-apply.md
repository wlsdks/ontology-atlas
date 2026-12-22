---
title: "An agent reads a rule only when its work touches it"
doc_type: improvement
status: current
area: harness
date: 2026-07-31
result: "from 73 KB of rules at every step to 13.6 KB"
---

# An agent reads a rule only when its work touches it

## The problem

All rules for working in this repository were loaded into every session: 73 KB, read again at every
step. Most of them concern one part, such as the look of a screen, and did not matter for the work
at hand.

## What we did

A rule file now names the folders it is for and is loaded when a file there is opened. Three rules
and `AGENTS.md` are always loaded. A test holds the list of those three and, since 2026-12-11, the
sum of all four under 20,000 bytes. `docs/engineering/agent-instructions.md` says which rule loads
when.

On 2026-12-22 we narrowed three rules about what the app may read outside a folder. They loaded for
any Rust file: 64 KB, also for work on the map's layout. The largest, 33 KB, now loads only for the
code of one screen. A test fails when a rule names a Rust file its folders do not cover, or when a
part that runs Git or reads source is left out: a review found two such parts missing.

## What it saved

73 KB before and 13.6 KB after, counted in bytes (2026-07-31). The later limit of 20,000 bytes also
counts `AGENTS.md`, which the 13.6 KB do not. The effect on cost or on the quality of the work was
not measured.

Of 1,020 Rust changes in the 14 days before 2026-12-22, all would have loaded the three rules. With
the new folders 104 load the largest and 847 the other two. This is counted from Git, not from
sessions.

## What we compared it with

No comparison was recorded. Nothing was deleted from the rules for this.

## What it can miss, and when to go back

A rule that should have been loaded and was not, for example for a file that was never opened. A new
rule without a folder fails the test, so somebody has to decide.

## Where the idea came from

Claude Code's own way to tie a rule to paths ([memory](https://code.claude.com/docs/en/memory)).

## Commits or pull requests

Commits `57d099657a` and `04df6ccd04`; pull request 800; the two figures also stand in
`tests/contract/agent-instructions/rules-path-scope.contract.test.ts`.
