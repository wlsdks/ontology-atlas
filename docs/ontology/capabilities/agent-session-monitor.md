---
uid: be76627b-31f0-4e79-bb14-3292787a3e78
slug: capabilities/agent-session-monitor
kind: capability
title: Work
display_en: Work
display_ko: 작업
domain: domains/human-workbench
elements: []
path: src/views/work-status/ui/WorkStatusPage.tsx
created_by: "agent:claude-code"
---

Hands work to Claude Code, or to another agent that Atlas may start, as tasks, and answers which agent needs the person, what each does, what keeps this computer busy, and what is not merged yet.

A task begins with one sentence, with the agent or account, the branch and the place on the map it is meant for; before the start Work shows which other tasks changed files of that place (`src-tauri/src/compositions/work_changes/operations/started_work_at_place.rs`). An agent's state alone picks its group: a question or a wait for approval or an answer is Needs you; failed, quiet or ended with work left is trouble (`src/shared/lib/work-status/signals/running-board.ts:L580-L590`). A task is kept before Git makes anything, so it stays listed after a quit (`src-tauri/crates/started-work/src/tasks.rs`).

## Includes
- A task's own folder, branch and terminal, on macOS, Linux and Windows, and Continue after it stopped.
- Other agents by a closed list: GitHub Copilot, OpenCode and Antigravity (`src-tauri/crates/agent-programs/src/plain_agents.rs`). Of these Atlas knows only the state the program reports in its terminal; without a report the state is unknown, never done (`src/views/work-status/model/talk/told-standing.ts`).
- A ticket for each task as it starts, and the way from the opened task to it (`src/views/work-status/ui/work/head/TaskTicket.tsx`).
- The person's own shell in each open project's folder.
- What a Claude Code task asks, answered once in Atlas or in its terminal (`src-tauri/src/compositions/task_asks/talks.rs`).
- Agents in the repository's worktrees, and the steps each took, on macOS; which agents, on Linux.
- This computer's load, on macOS: in the bar at the foot of the window, in a panel over any screen and on a page of its own, `/this-computer`; stopping one dev server, with or without a session, and who has a port.
- A board of all worktrees at once: who waits, who works, which two agents have the same file uncommitted (`src/views/work-status/model/board/board-lines.ts`).
- Cleaning up merged worktrees.

## Excludes
- Steering an agent started outside Atlas.
- Starting an agent whose terms do not allow it or were not confirmed; it is named with the reason.
- Another computer's agents.
- What Atlas's own agent did on the map: `capabilities/agent-work-visibility`.

## Uncertainty
- How a session's state is read from its files was not opened for this node.
- How much of a Codex session's work is told was not checked.
- GitHub Copilot, OpenCode and Antigravity were tried with stand-ins only, not with the real programs.
- The overlap before a start covers tasks started in Atlas alone; a resting task whose work is not merged counts too.
