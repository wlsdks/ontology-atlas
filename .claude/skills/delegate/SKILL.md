---
name: delegate
description: Before handing work to parallel agents: decide which slices land alone and which join an integration branch, generate each brief with `pnpm brief:new` (port, owned files, scratch, slice-only checks, no push) and add the task, decisions and acceptance. Not for work a few tool calls finish.
---

# delegate

Follow the [shared workflow](../../../.agents/skills/delegate/workflow.md) at the requested or routed scope.
Read supporting references only for the current phase.

Use Claude's named `code-reviewer` and `product-planner` when the workflow
requires them, and `product-designer` to draw or judge a screen. Planned
implementation uses `implementer`; unplanned work uses `work-splitter`, a
reproduced failure `bug-fixer`, and a research question `web-researcher`.
When the work ran an experiment, `tech-writer` writes its post before the
lead reports done. Keep the existing agent effort tiers.
