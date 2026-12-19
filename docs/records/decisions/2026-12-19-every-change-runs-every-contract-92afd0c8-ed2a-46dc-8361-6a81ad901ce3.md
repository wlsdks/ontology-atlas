---
id: 92afd0c8-ed2a-46dc-8361-6a81ad901ce3
date: 2026-12-19
---
## 2026-12-19 — Every change runs every contract test, before the merge

**Why**: For `messages/ja/changeBriefing.json` the CI plan held 60 contract files and not `locale-typography`, which reads every Japanese message. In two months 40 fixes repaired merged work whose rule existed and did not run on the change; 18 say main was broken. All 260 contract files take 24 s on an 18-core Mac.
**Prior**: Overturns, for contract tests only, the 2026-11-18 decision "Trains run affected checks; the push to main runs the full Checks set" (fcd74815). Its falsifier asked for main red over skipped suites; the two-month count is that kind of evidence, not a count of its 30 merges. Unit, browser and Rust selection stand.
**Decision**: Every change, documents included, runs the whole contract suite once, split over the three unit shards, and once in `pnpm checks:changed`, also with `--slice`. Only regenerated output or a tree that already passed runs none. No rule or plan names a contract file.
**Dissent**: A documents-only pull request uses three runners in place of one, and a small change waits about ten seconds longer.
**Falsifier**: the contract step takes over 60 s on a shard in five pull requests of a week, or a month of merges shows no red contract that the old selection would have missed.
**Owner**: Atlas maintainer.
