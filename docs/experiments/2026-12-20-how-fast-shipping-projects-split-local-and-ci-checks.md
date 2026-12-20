---
title: No checked project runs unit tests before a push
doc_type: experiment
status: historical
area: harness
id: 2026-12-20-how-fast-shipping-projects-split-local-and-ci-checks
date: 2026-12-20
subjects:
  - prepush:unit
  - merge-gate
  - worktree:cache
method: research
metrics:
  projects_checked_for_hooks: 7
  projects_with_unit_tests_before_push: 0
  sources_linked: 15
  heat_figures_found: 0
verdict: adopted
links:
  - decision fda56087
  - docs/experiments/2026-12-20-local-cpu-fan-load.md
---

# No checked project runs unit tests before a push

## Question

How do open-source projects that ship often split checks between a
contributor's machine and CI? Of seven whose contributor guides were read
for local hooks, none runs unit tests before a push: hooks are absent,
optional, or format and lint only, and the merge gate owns the full suite.

## Why it mattered

[The fan-load post](2026-12-20-local-cpu-fan-load.md) found that this
repository's pre-push unit lane took 80% of local push time on 2026-12-20,
while CI ran the same tests on every landing. Before moving the lane to CI,
the lead wanted to know whether projects that ship often keep unit tests
local, and how they keep their merge gate and local builds cheap.

## Method

A web-research agent read each project's public contributor or tool
documentation on 2026-12-20, plus one forum thread; the lead added one
project read from its repository the same day. Projects were picked by hand
for frequent releases or large CI systems. Each finding below is our own
summary with its link; nothing was run or timed.

## Results

**Before a push,** from each project's contributor guide:

| Project | Local checks the guide describes |
|---|---|
| [Rust compiler](https://rustc-dev-guide.rust-lang.org/tests/ci.html) | None required; each pull request push runs a CI subset, and the full suite runs in the merge queue on the merge commit |
| [Ruff](https://github.com/astral-sh/ruff/blob/main/CONTRIBUTING.md) | An optional hook for format and lint |
| [Deno](https://github.com/denoland/deno/blob/main/.github/CONTRIBUTING.md) | Format and lint by hand, then only the relevant tests |
| [Biome](https://github.com/biomejs/biome/blob/main/CONTRIBUTING.md), [uv](https://github.com/astral-sh/uv/blob/main/CONTRIBUTING.md), [Zed](https://github.com/zed-industries/zed/blob/main/CONTRIBUTING.md) | No hook mentioned |
| [Orca](https://github.com/stablyai/orca/blob/main/.github/CONTRIBUTING.md) | One pre-commit hook that lints and formats staged files; targeted tests by hand, which do not replace CI |

**Keeping the merge gate cheap:**

- Chromium's [commit queue](https://chromium.googlesource.com/chromium/src/+/main/docs/infra/cq.md)
  chooses tests from the build graph, skips paths a change cannot affect,
  reuses a build that already passed for the same patch, and runs costly
  tests after merge. A failing test is retried with and without the patch
  and does not block when the tip fails too.
- Merge queues batch changes: the Rust compiler's queue (guide above),
  Kubernetes [Tide](https://docs.prow.k8s.io/docs/components/core/tide/), and
  the [merge queue](https://github.blog/engineering/engineering-principles/how-github-uses-merge-queue-to-ship-hundreds-of-changes-every-day/)
  GitHub describes.
- Orca's CI plans unit shards from the import graph: a selection on draft
  pull requests, every shard otherwise.

**Not rebuilding what can be shared:**

- Firefox [artifact builds](https://firefox-source-docs.mozilla.org/contributing/build/artifact_builds.html)
  let front-end contributors download prebuilt native output, cached once
  per machine, and compile only native patches.
- [Turborepo](https://turborepo.dev/docs/crafting-your-repository/caching)
  documents that linked worktrees share the main worktree's cache unless a
  cache folder is set.
- A [forum thread](https://users.rust-lang.org/t/share-build-cache-with-sccache-across-git-worktrees/143761)
  on sccache across worktrees: dependency crates are shared, but
  incrementally compiled crates are not cached. A cache shared across Cargo
  workspaces is a [2026 project goal](https://goals.rust-lang.org/2026/cargo-cross-workspace-cache.html).
- Orca keeps an incremental typecheck cache per worktree plus a snapshot
  shared between trusted worktrees, and caps typecheck at four threads per
  project, two projects at once.

**Fewer and lighter tests:**

- Orca writes tests only where a silent regression is costly (parsers,
  security boundaries, data integrity, concurrency), never for UI behavior
  or wiring.
- Vitest's [performance guide](https://vitest.dev/guide/improving-performance)
  suggests a lighter DOM environment, shared state only for tests that
  tolerate it, and a persistent compile cache.

No project was found publishing CPU, battery or heat figures for parallel
local agents.

## What we changed

The repository adopted the common shape: CI owns unit tests and local
pushes keep the fast checks (decision fda56087;
[the fan-load post](2026-12-20-local-cpu-fan-load.md)). A typecheck cache
shared between worktrees and fewer UI-behavior tests are listed there as
next candidates, not measured.

## What it does not show

- **Docs, not practice:** each row says what a project's docs describe; no
  project's hooks or CI were run or timed, and contributors may run more
  locally.
- **A hand-picked set:** seven projects for hooks and a few for CI, not a
  sample of fast-shipping projects.
- **No release cadence:** the research noted frequent releases for some
  projects without linked sources, so cadence is left out.
- **Unmeasured claims:** the Turborepo and sccache items are documentation
  and one user's report, not measurements.
- **One reading date,** 2026-12-20; docs change.

## Sources

- The links above, read on 2026-12-20 by a web-research agent; Orca's guide
  and repository, read the same day.
- [The fan-load post](2026-12-20-local-cpu-fan-load.md) and decision
  fda56087.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
