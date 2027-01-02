---
title: None of seven open-source guides describes a hook that runs unit tests before a push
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

# None of seven open-source guides describes a hook that runs unit tests before a push

## In short

Our Git® hook ran the unit tests of each change before it was pushed, and CI ran the same tests again. Before we
took them out of the hook, we read the contributor guides of seven open-source projects. None describes a hook that
runs unit tests before a push. Ruff, Deno and Orca do ask people to run tests by hand before they open a pull
request, and Zed asks them to try the change in the editor they built.

Since 20 December 2026, our unit tests no longer run before a push. CI runs them, and the hook keeps the quick
checks. We picked the seven projects ourselves. Their guides do not show what contributors really do.

## Why we asked

Several AI agents work on our code at once, on one Mac. On 20 December 2026, the unit tests took [80% of the
time](2026-12-20-local-cpu-fan-load.md) that all pushes of the day spent in our hook. CI ran the same tests again
for each change that was to be merged.

Taking them out of the hook looked right. Still, we wanted to see first whether projects that ship often keep unit
tests on the contributor's machine, and how they keep their checks before a merge cheap.

## How we tested

An agent read public guides and tool documentation on the web on 20 December 2026, and one thread in a forum. The
main session added one project from its repository on the same day. We chose the projects by hand, for frequent
releases or for a large CI.

We did not run or time anything. Each statement below is our summary of the linked page on that day. For the table
we read the seven guides again when we reworded this post, as they stood on that day.

**Environment.** None applies, because nothing was run. The model of the reading agent was not recorded.

## What we found

None of the seven guides describes a hook that runs unit tests before a push. Two offer a hook for other checks: the
Rust compiler's for style before each push, and Ruff's for format and style at each commit. Orca has a hook of the
second kind in its repository, and its guide does not mention it.

Three of the seven, Ruff, Deno and Orca, ask for tests by hand before a pull request. This is what the guides said
on 20 December 2026 about checks on one's own machine:

| Project | What its guide says |
|---|---|
| Rust compiler, on [pull requests](https://rustc-dev-guide.rust-lang.org/pr-lifecycle.html) and [CI](https://rustc-dev-guide.rust-lang.org/tests/ci.html) | Style by hand before a pull request, or by a hook that one may add. It advises against running all the tests on one's own machine. It recommends running the relevant ones there after a rebase. CI runs part of them at each push to a pull request, and all of them in the queue before a merge |
| [Ruff](https://github.com/astral-sh/ruff/blob/main/CONTRIBUTING.md) | A hook for format and style, which one may leave out. Style and tests by hand before a pull request |
| [Deno](https://github.com/denoland/deno/blob/main/.github/CONTRIBUTING.md) | Format and style by hand before a pull request, then only the tests that belong to the change |
| [Biome](https://github.com/biomejs/biome/blob/main/CONTRIBUTING.md) | Format and style by hand before a pull request, and generated code for some changes. It explains how to run tests, and does not name them among these checks. No hook mentioned |
| [uv](https://github.com/astral-sh/uv/blob/main/CONTRIBUTING.md) | It explains how to run tests, format and style, and says when to only for the format of its documentation, after an edit. No hook mentioned |
| [Zed](https://github.com/zed-industries/zed/blob/main/CONTRIBUTING.md) | Build the editor and try the change by hand before a pull request. No hook mentioned |
| [Orca](https://github.com/stablyai/orca/blob/main/.github/CONTRIBUTING.md) | Style, types, tests and a build by hand before a pull request, the same checks that CI runs. The guide says that running only some of the tests does not replace CI. Its repository also has a hook that checks the style of the files in a commit and formats them |

We also looked for figures on how much processor time, battery or heat several agents on one computer cost. We found
none. The notes on how projects keep their merges and builds cheap stand under "Details".

## What we changed

On 20 December 2026 we took the unit tests out of the hook and left them to CI, so that a push runs only the quick
checks (decision fda56087). The [post on the load of our Mac](2026-12-20-local-cpu-fan-load.md) gives the numbers
behind that decision. It also names two ideas from this reading that we have not measured: to share the results of
the type check between working folders, and to keep fewer tests of how the screens behave.

## What this does not show

- We read the guides linked in the table. Other pages of these projects may ask for more.
- A guide says what a project asks for. Contributors may run more on their own machines, and we did not look at any
  hook or CI at work.
- Seven projects picked by hand are no sample of all projects that ship often.
- We say nothing about how often these projects release. Our notes called some of them frequent, without a source
  that we could link.
- What we read about shared build caches comes from documentation and from one user's report. We measured neither.
- All pages were read on one day, and such pages change.

## Details

How some projects keep the checks before a merge cheap:

- By its own documentation, Chromium's [commit
  queue](https://chromium.googlesource.com/chromium/src/+/main/docs/infra/cq.md) picks the tests by what a change
  can affect and uses a build again if it has already passed for the same change. Costly tests run after the merge.
  A test that fails is tried again with and without the change, and does not block when it also fails without it.
- Some queues test several changes together. The Rust compiler does, and so do
  [Tide](https://docs.prow.k8s.io/docs/components/core/tide/), which Kubernetes uses, and the [merge
  queue](https://github.blog/engineering/engineering-principles/how-github-uses-merge-queue-to-ship-hundreds-of-changes-every-day/)
  that GitHub describes.
- Orca's CI works out from the imports which unit tests a change needs. Its repository shows that it can run only
  those on a draft, when a setting is on, and runs all of them otherwise.

How some avoid building the same thing twice:

- In Firefox, a contributor who works on the front end can download the [compiled
  parts](https://firefox-source-docs.mozilla.org/contributing/build/artifact_builds.html) and keeps one copy for the
  whole machine.
- [Turborepo](https://turborepo.dev/docs/crafting-your-repository/caching) says that several working folders of one
  repository share a cache unless told otherwise.
- With sccache, one [user
  reports](https://users.rust-lang.org/t/share-build-cache-with-sccache-across-git-worktrees/143761), the packages a
  project depends on are shared between working folders, and packages that are compiled step by step are not. A
  cache shared between Cargo projects is a [goal of the Rust project for
  2026](https://goals.rust-lang.org/2026/cargo-cross-workspace-cache.html).
- Orca's guide says that each working folder keeps the results of its type check, and that trusted folders can share
  a copy. It limits a type check to four threads for one project, and to two projects at once.

How some keep their tests few and light:

- Orca's guide asks for tests only where an unnoticed fault would be costly: for parsers, security, the safety of
  data, and work that runs at the same time. It asks for none for how the screens behave.
- The [guide to faster tests](https://vitest.dev/guide/improving-performance) of Vitest suggests a lighter stand-in
  for the browser, a shared state only for tests that can bear it, and a compile cache that is kept.

## Sources

- The pages linked above, read on 20 December 2026. For Orca, the guide and the repository.
- For the rewording, the seven guides once more, in the versions of 20 December 2026.
- The [post on the load of our Mac](2026-12-20-local-cpu-fan-load.md) and decision fda56087.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): its first title said that no checked project runs unit tests before a push. The guides of three, Ruff, Deno and Orca, as they stood on the day of reading, ask contributors to run tests by hand before a pull request; the table left this out for Ruff and named only chosen tests for Orca. It also gave Orca's hook as part of its guide, and the hook stands only in its repository. What none of the guides describes is a hook that runs unit tests. For the Rust compiler the post named no check on one's own machine, and for Biome, uv and Zed only that no hook is mentioned. The Rust compiler's guide asks for a style check before a pull request and offers a hook for it, Biome's asks for format and style, and Zed's asks people to build the editor and try the change by hand.
