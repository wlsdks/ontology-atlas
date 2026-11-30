---
id: 2b2600a6-f317-4dc5-9291-04ad46bb220e
date: 2026-11-30
---
## 2026-11-30 — A release reads the CI verdicts on its commit instead of testing the code again

**Why**: owner, 2026-11-30. v2.8.0 and v2.8.1 were blocked at the tag by a wall-clock assert main had passed (runs 46331732955, 46408867908); in 14 days the release's test jobs (215 + 624 + 917 s) found no defect, and the Beta Check retested on main the tree its train had passed.
**Prior**: overturns the tag-time `test:desktop:bridge` rerun and the post-merge installer of the 2026-11-29 Rust split; narrows (96)'s pre-push lanes. Keeps 62a3deef's browser gate, (63) admission and "A gate may check the product, never the clock".
**Decision**: `require-green-ci` (`scripts/desktop/check-release-ci-runs.mjs`) replaces `test-release-gates`, `test-macos` and `test-windows`: green `Checks` and `Windows x64 Beta Check` runs on the tag's commit before staging. A Beta Check push skips tests a run passed on the same tree; its installer runs nightly. Pre-push runs type check, lint, unit and script tests only.
**Dissent**: the seven portable crates now test on Linux alone, where the tag's `cargo test --workspace` was their only macOS and Windows run; their one OS-sensitive use is a `std::path` `display()` in vault-edit; a release whose head touched no native input needs a manual Beta Check run; a pull-request run tests its merge ref, not its head.
**Falsifier**: a release ships a defect the tag-time `cargo test --workspace` would have caught; a reused run's tree later fails the same job; a release waits on a manual Beta Check run in more than one of five releases.
**Owner**: Stark
