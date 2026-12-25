---
title: "The programs our tests start are compiled together, once"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "compiling them for a Rust change: 245 s of processor time instead of about 580, partly calculated, on one Mac"
---

# The programs our tests start are compiled together, once

## The problem

A pull request that changes Rust needs three programs for its tests: the MCP server, the same server
with a fixed clock for comparing answers, and `site-data`, which lays out the map. They share 22 Rust
packages. GitHub compiled each program apart, the last on another machine, as carefully as one people
run. The first two took 152 to 233 s side by side in three runs of 24 December 2026, the other 90 to
126 s in four.

## What we did

- One job compiles all three together, with less effort on speed and no debug information.
- The test machines are handed the third program too.
- Together, the server could use a library feature only `site-data` asks for. So it is also checked
  alone, as it ships: a planted fault failed there and passed the joint build.

The parts are `scripts/ci/build-helper-programs.mjs` and `.github/workflows/checks.yml`.

## What it saved

Processor seconds on a busy Mac, outside libraries kept, one run each. Not measured on GitHub.

| Build | Before | After |
|---|---|---|
| Server | 146 | with `site-data` |
| `site-data` | 288 | 220 |
| Server with a fixed clock | 146, **calculated** as the first build again | 16 |
| Server checked alone | in its build | 9 |
| **Sum** | **580** | **245** |

The tests cost the same, two runs each: 321 and 284 s before, 321 and 303 s after for 255 test files;
115 and 110 s before, 106 and 97 s after for 371 compared answers.

## What we compared it with

Compiling the server's own package for speed, not size: 228 s against 237 s, too close for one run.

## What it can miss, and when to go back

One library test ran out of time once with the new program, then passed six times with each; the cause
is unknown. Go back if such tests run out of time on GitHub. A fault only strong optimisation causes
shows at release.

Built beside `site-data`, the MCP program gets library features only `site-data` asks for, so tests could
judge a program that answers unlike the one we ship. The build stops at such a feature until a person has
looked at it and listed it. Five are listed today, and each only adds functions.

## Where the idea came from

Cargo's [features](https://doc.rust-lang.org/cargo/reference/features.html) and
[profiles](https://doc.rust-lang.org/cargo/reference/profiles.html).

## Commits or pull requests

The commit that added this file. GitHub's seconds: runs 51622908839, 51624945110, 51627026422,
51628728134 and 51630701521.
