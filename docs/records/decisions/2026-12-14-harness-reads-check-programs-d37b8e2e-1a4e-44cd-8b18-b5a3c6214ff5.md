---
id: d37b8e2e-1a4e-44cd-8b18-b5a3c6214ff5
date: 2026-12-14
---
## 2026-12-14 — Harness reads `.github/check-programs.yml`, a declared map from scripts to checks

**Why**: On this repository 10 of 21 pull-request jobs run a script Atlas does not read, so Harness › Checks could not tell whether they also run before a push; the owner asked that they leave Can't tell.
**Prior**: Extends `docs/records/decisions/2026-10-17-harness-reads-connected-repository-files-e35a25fe-d1ca-45bd-bdfc-bdf0e0092b12.md` by one text path; the rest stands.
**Decision**: The read scope gains exactly `.github/check-programs.yml` as text, in TypeScript and Rust alike; not `.yaml`, nothing nested. The file is declarative (check ids, command prefixes to ids); Atlas runs nothing. `pnpm ci:programs` generates this repository's from the planner, rule rows and package scripts; ids are shared only through a package script's body, and every `node scripts/…` call in a workflow or pre-push must match. `pnpm ci:programs:check` runs in CI and before a push.
**Dissent**: `.githooks/` needs no scope change, but husky and lefthook repositories have none.
**Falsifier**: Another path becomes readable, or a job reads Also before push while CI runs a check the push does not.
**Owner**: Stark
