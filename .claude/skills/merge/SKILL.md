---
name: merge
description: Review a returned slice or a ready branch (one independent review when due, one fix round) and merge a single branch into main with `pnpm pr:land`, then prune what main's history holds. Slices that need each other merge through `/integrate`.
---

# merge

Follow the [shared workflow](../../../.agents/skills/merge/workflow.md) at the requested or routed scope.
Read supporting references only for the current phase.

Use Claude's named `code-reviewer` and `product-planner` when the workflow
requires them, and `product-designer` to draw or judge a screen. Planned
implementation uses `implementer`; unplanned work uses `work-splitter`, a
reproduced failure `bug-fixer`, and a research question `web-researcher`.
When the work ran an experiment, `tech-writer` writes its post before the
lead reports done. Keep the existing agent effort tiers.
