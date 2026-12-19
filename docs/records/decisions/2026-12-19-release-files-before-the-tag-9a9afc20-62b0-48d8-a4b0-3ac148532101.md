---
id: 9a9afc20-62b0-48d8-a4b0-3ac148532101
date: 2026-12-19
---
## 2026-12-19 — A release takes files built from its exact Git tree before the tag, by their signed provenance

**Why**: owner, 2026-12-19: ten times faster where possible, no loss of trust. v2.17.5 took 80 minutes (run 50382102373), most of it waiting for machines and compiling a tree its version branch already held.
**Prior**: narrows 2b2600a6 and 62a3deef: a manual run on another commit with the identical tree counts like one on the commit. Changes 6a7d0dc1's updater identity from commit to tree. Keeps 2975491a, 1e60c9fb and (63) to (65).
**Decision**: `build-release-files.yml` builds and attests the unsigned files with no input, secret or cache. `release-macos.yml` takes a dispatched run of it, or calls it. Both ways `take-release-files` requires the same tree, only merge commits after the built one, and per file an attestation of that workflow, commit and run; a mismatch stops the release. `pnpm desktop:release-prepare` starts the build and the CI runs on the version branch. Apps embed `ATLAS_BUILD_TREE`; `latest.json` says `X.Y.Z+<12 hex of the tree>`. Refused: a build cache in the release (any job on main writes one) and equal commits (a merge commit is always new).
**Dissent**: a release now trusts a build up to three days old, so a fault in GitHub's attestations or in the script that checks them reaches signed files. One merge after the preparation wastes it.
**Falsifier**: a released file whose attestation names another tree; over 25 minutes from tag to publication on a prepared tree; two releases running that could not use their prepared files; an app offered its own version again.
**Owner**: Stark
