---
id: 37a19753-0b43-43ae-a60b-55fa445333c0
date: 2026-12-29
---
## 2026-12-29 — A release takes files of an older tree that only tests changed since, and builds them after its early checks

**Why**: owner, 2026-12-29: one Mac build for a release, and no app built again for a change that is not in it. 2.19.0 needed six tries at its files; two finished. On 2026-12-29 a finished build of 56 minutes was thrown away for repaired tests. Of 102 macOS jobs in two days, 54 never got a runner.
**Prior**: narrows 9a9afc20, whose attestation, history and signing rules stand: "the same tree" becomes "nothing that ships changed since". Narrows 34fbac4d for a release's Rust verdict. Changes 29c6a102's single automatic rerun for a job no runner took.
**Decision**: `take-release-files` accepts a dispatched run on a commit the release contains when the difference between the two and every commit between them that is no merge touch only `tests/e2e/`, `tests/contract/` or a crate's `tests/` folder. A list GitHub may have cut refuses. The build empties those files before anything else, so none of their words can reach a program. A beta takes its exact tree only. The updater feed names the tree inside the programs. A whole Rust run stands when only `tests/e2e/**/*.spec.ts` changed. `desktop:release-prepare` starts the files once Checks and the browser suite are green, beside the longer Rust run. A job no runner took is rerun up to attempt six; a job that ran, once as before.
**Dissent**: whether a file ships was read from an equal tree id and is now a list of folders. The names of those files stay visible to a build step, so one that lists them would still ship an older answer.
**Falsifier**: a build step answers differently for a test file added or renamed; a release publishes files whose attested commit differs from the tag in anything else; an app is offered its own version; three releases in a row that build their files more than once.
**Owner**: Stark
