---
id: 7d5eb471-7fc5-414d-b39c-992b6a7fef54
date: 2026-12-24
---
## 2026-12-24 — Local checks run the tests near a change; CI runs the far ones

**Why**: From 2026-12-20 to 24, 250 local runs took 43 h on a Mac about ten agents share. Every unit test an import chain reaches took 13.8 h (304 steps, 22 failed) and every Rust crate 11.3 h (117 steps, 11 failed), and CI ran both again on each pull request. Most tests that failed there had no import path to the change; load 60 to 90 had failed them.
**Prior**: Narrows `2026-12-20-ci-owns-unit-tests-not-pre-push-fda56087` in one clause: `pnpm checks:changed -- --run` stays the local feedback, over fewer tests. Keeps `2026-12-19-every-change-runs-every-contract-92afd0c8`: every contract runs, in a slice too.
**Decision**: A local run, with `--slice` or without, takes the changed unit tests and those nearest to each changed file (the tests that import it, or else those of its first importers that have any), each with a kept pass of its own; and the Rust tests of the changed crates and app modules. A changed file that holds macOS code also keeps the modules and crates that use it directly. The pull request's CI runs the rest from the same mapping, not narrowed. `--wide` runs it here.
**Dissent**: A defect further along the imports is learnt one CI round later (about 9 min median for Checks, 33 for Rust on Windows). A joined branch gets no CI of its own, so there the round is the integration pull request's.
**Falsifier**: Over the 14 days from 2026-12-24, first CI runs that turn red on a unit or Rust test rise by more than 3 percentage points, or more than two a week do so on a test the old local run would have caught.
**Owner**: Stark
