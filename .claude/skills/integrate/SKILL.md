---
name: integrate
description: Carry up to four slices that need each other to main through one integration branch: `pnpm integration:start` before the fan-out, `pnpm integration:add` as each slice returns (merge --no-ff, slice-only checks), `pnpm integration:pr` for the one draft, `pnpm pr:land` for the one CI run, then `pnpm integration:prune`. Also for the work of several sessions that goes out in one release. Not for a single branch or a slice that works alone.
---

# integrate

Follow the [shared workflow](../../../.agents/skills/integrate/workflow.md) at the requested or routed scope.
Read supporting references only for the current phase.

Use Claude's named `code-reviewer` when the workflow requires one, and
`implementer` for a fix on the integration branch. When the work ran an
experiment, `tech-writer` writes its post before the lead reports done. Keep
the existing agent effort tiers.
