---
id: f058973d-082d-4549-abc3-d23c7a6e9f0a
date: 2026-12-14
---
## 2026-12-14 — One check id in `.github/check-programs.yml` is shared by assertion: the reached-file unit run

**Why**: `prepush-unit-plan.mjs` and the unit lane's `--changed` run both select the `src/` tests a change reaches, without perf or contract tests, yet neither is the package script whose body is the other, so the body rule alone would leave every unit job Only in CI while the push runs the same files.
**Prior**: Extends `docs/records/decisions/2026-12-14-harness-reads-check-programs-d37b8e2e-1a4e-44cd-8b18-b5a3c6214ff5.md`, which says ids are shared only through a package script's body; that rule stands for every other id.
**Decision**: The id `vitest-on-reached-unit-files` is the one asserted equivalence, named in the generator's header. `scripts/ci/check-programs.test.mjs` derives both selections from code (`prepushUnitTests` and `vitestCommand`, and `commandsForLane` for the unit lane with `SWEPT_VITEST_PROJECTS`) and fails when either side's file domain or exclusions change. The same round generates each lane for the system its job's `runs-on` names, so the Linux gates job no longer lists `pnpm test:desktop:bridge`.
**Dissent**: A behavioural probe covers the paths it names; a new test suffix both sides would treat differently passes until a probe names it.
**Falsifier**: The two selections differ on a file this repository holds, or a second id is shared without a package script body.
**Owner**: Stark
