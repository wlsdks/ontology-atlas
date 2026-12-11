---
id: 9e98e3bf-fb03-4938-88ab-2547b9223ab6
date: 2026-12-11
---
## 2026-12-11 — No workflow runs on a schedule; a release or a person dispatches the whole browser run

**Why**: owner, 2026-12-11. Every scheduled workflow stopped firing from 2026-10-30 to 2026-12-08 while active, with off-peak, unchanged crons; the browser suite's first run after the gap came 13 hours late, and the next two crons had not fired by 09:17 UTC. GitHub documents schedules as best-effort. Releases read runs on their own commit and dispatch their own whole browser run (33 stable releases in 30 days).
**Prior**: partly overturns 62a3deef: `e2e.yml` no longer runs on a schedule; its release gate, macOS shards and quarantine stand. Narrows 2b2600a6: the Windows installer runs by hand and from the tag, not nightly. Keeps fcd74815.
**Decision**: no workflow carries `schedule:`. The ACP registry check and the dependency audit run on every push to main; quarantined Vitest files run on the push. `e2e.yml` runs by dispatch only, measuring only with `measure=true`: measurements add about 8 minutes per shard (3,833 of 9,630 test-seconds over eight workers) to 603-847 s journeys-only shards. `main:health` reads the newest whole run on main or a release tag, known by its title.
**Dissent**: a screen defect merged on a quiet day is found at the next release instead of the next night; measurements no longer run weekly unasked; the live MCP catalogue check runs only by hand; the Rust advisory audit (`audit-rust` in `windows-beta-check.yml`) lost its daily run, so a RustSec advisory against an unchanged `Cargo.lock` surfaces at the next release's own audit.
**Falsifier**: a stable release blocked by a browser defect merged more than three days earlier; a week with no release and no whole browser run on main.
**Owner**: Stark
