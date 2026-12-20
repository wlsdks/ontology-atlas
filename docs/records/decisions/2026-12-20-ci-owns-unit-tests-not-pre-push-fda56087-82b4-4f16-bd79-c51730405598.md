---
id: fda56087-82b4-4f16-bd79-c51730405598
date: 2026-12-20
---
## 2026-12-20 — CI owns the Vitest unit tests; pre-push no longer runs them

**Why**: On 2026-12-20 the hook's unit lane took 3,247 s of 4,059 s of local lane time over 89 pushes (80%), p90 105 s against the 90-second budget: the 2026-10-12 falsifier is met. Of 15 unit-lane failures in three days at most one was real; the rest passed on retry within seconds. Checks run the same Unit shards on every landing (median 5.5 min), and the lane's 4-8.5 cores beside other sessions spun the owner's fans.
**Prior**: Narrows `2026-10-12-fast-local-runtime-merge-checks-75e77494` by its local runtime unit-test clause; its type, lint, Node-test and proof rules stand. Keeps 2026-09-13 "Scope verification and collapse exact repeated test commands": `pnpm checks:changed -- --run` stays the local feedback. Retires `2026-12-14-check-programs-unit-credit-asserted-f058973d`: no push-side unit run is left to share an id.
**Decision**: The hook runs type check, lint, mapped `node --test` files and the crate-boundary contract, and says Vitest runs in CI. The unit plan, its pass record and the `messages/` proven-skip branch are removed; the docs vault is built only for a lane that reads it. The summary hook's tests answer from a stand-in MCP server, so a stale local program no longer fails a push.
**Dissent**: A real unit failure surfaces one CI round trip later (about 5.5 min median), and an agent that skips `checks:changed -- --run` learns it only at `pnpm pr:land`.
**Falsifier**: Over the 14 days from 2026-12-20, more than two landings a week returned red by a Unit shard on a failure the removed lane would have caught, or local lane seconds per push (`.git/atlas-push-times.tsv`) not below 25% of the 2026-12-20 level.
**Owner**: Stark
