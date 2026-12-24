---
uid: be76627b-31f0-4e79-bb14-3292787a3e78
slug: capabilities/agent-session-monitor
kind: capability
title: Monitor
display_en: Monitor
display_ko: 작업 현황
domain: domains/human-workbench
elements: []
path: src/views/work-status/ui/WorkStatusPage.tsx
created_by: "agent:claude-code"
---

Answers for one Git repository which agent needs the person, what each one is doing and in which files, what keeps this computer busy, and what is not merged yet.

Each running agent has one state, and the state alone picks its group: a question, a wait for approval or a wait for an answer goes first under Needs you; failed, quiet or ended with work left is trouble (`src/shared/lib/work-status/signals/running-board.ts:L508-L518`).

## Includes
- Agent processes and Claude Code sessions placed in the repository's worktrees, with the steps each took.
- This computer's load, and stopping one dev server on a press.
- Worktrees with work not merged, and cleaning up those already merged.

## Excludes
- Starting, steering or answering an outside session.
- Another computer's agents.
- What Atlas's own agent read and wrote on the map: `capabilities/agent-work-visibility`.

## Uncertainty
- How a session's state is read from its files was not opened for this node.
- Codex sessions are known by their process; how much of their work is told was not checked.