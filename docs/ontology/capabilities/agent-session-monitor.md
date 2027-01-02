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

Hands work to Claude Code as tasks, and answers which agent needs the person, what each does, what keeps this computer busy, and what is not merged yet.

A task begins with one sentence, with the account, the branch and the place on the map it is meant for; before the start Work shows which other tasks changed files of that place (`src-tauri/src/compositions/work_changes/operations/started_work_at_place.rs`). An agent's state alone picks its group: a question or a wait for approval or an answer is Needs you; failed, quiet or ended with work left is trouble (`src/shared/lib/work-status/signals/running-board.ts:L580-L590`). A task is kept before Git makes anything, so it stays listed after a quit (`src-tauri/crates/started-work/src/tasks.rs:L574-L576`).

## Includes
- A task's own folder, branch and terminal, on macOS, Linux and Windows, and Continue after it stopped.
- A ticket for each task as it starts, and the way from the opened task to it (`src/views/work-status/ui/work/head/TaskTicket.tsx`).
- The person's own shell in each open project's folder.
- What a task's agent asks, answered once in Atlas or in its terminal (`src-tauri/src/compositions/task_asks/talks.rs`).
- Agents in the repository's worktrees, and the steps each took, on macOS; which agents, on Linux.
- This computer's load, on macOS: in the bar at the foot of the window, in a panel over any screen and on a page of its own, `/this-computer`; stopping one dev server, with or without a session, and who has a port.
- Whose checks run, who waits for a turn, and whose last result still holds, on macOS (`src/views/this-computer/model/checks.ts`). A lock program with no child is a check that waits (`src-tauri/crates/computer-load/src/load/commands.rs`).
- A board of all worktrees at once: who waits, who works, which two agents have the same file uncommitted (`src/views/work-status/model/board/board-lines.ts`).
- Cleaning up merged worktrees.

## Excludes
- Steering an agent started outside Atlas.
- Another computer's agents.
- What Atlas's own agent did on the map: `capabilities/agent-work-visibility`.

## Uncertainty
- How a session's state is read from its files was not opened for this node.
- How much of a Codex session's work is told was not checked.
- A check that waits in another way than behind `lockf` is not told from one that runs.
- The overlap before a start covers tasks started in Atlas alone; a resting task whose work is not merged counts too.
