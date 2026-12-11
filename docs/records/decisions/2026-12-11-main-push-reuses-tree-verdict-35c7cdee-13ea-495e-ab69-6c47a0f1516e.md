---
id: 35c7cdee-13ea-495e-ab69-6c47a0f1516e
date: 2026-12-11
---
## 2026-12-11 — A push to main reuses its tree's passing verdict; the full set runs nightly

**Why**: Over 39 hours to 2026-12-11, 33 full main-push Checks runs cost 1,055 runner-minutes, more than all train and pull-request runs (875), on trees a train had just passed. Two of 400+ main-push runs since 2026-09-12 failed, the newest (48744851600) on a live-vault read. The MCP program was built 131 times (198 minutes). One main commit in five ran every lane for a scripts or check-rule edit.
**Prior**: Overturns 2026-11-18 fcd74815 (the push to main runs the full set), keeping its pre-merge selection; restores 2026-09-13 cf67c7bf tree reuse via the run lookup `windows-beta-check.yml` uses.
**Decision**: A push whose tree an earlier Checks run passed in every job (the Windows canary exempt) skips every lane, naming that run; any other push plans against `github.event.before`. Nightly and unscoped manual runs keep the full set; the canary stays on push. One job builds the MCP program on a cache miss and hands it to the lanes; only main saves caches. A scripts-only `package.json` change or a check-rule edit runs its own checks, not every lane. Jobs need `timeout-minutes`, no `# budget:` comment.
**Dissent**: A suite no plan reaches is found nightly, up to a day after the merge that broke it; lanes start after the build job's runner.
**Falsifier**: Over 30 merges the nightly is red more than twice for a suite no plan selected, or a run reuses a verdict for a different tree.
**Owner**: Atlas maintainer.
