---
id: 845f421c-91fc-451f-ae6a-74c692957bf5
date: 2026-12-10
---
## 2026-12-10 — Subagent meta files: the 21 measured keys, and `finished` ends a subagent

**Why**: Real meta files carry 21 keys (747 files on the owner's Mac, 2026-12-10), so the twelve-key list made nearly every subagent unknown. Foreground subagents get no task notification, so finished ones read as running (16 of this Mac's subagents did); `finished` is a boolean that carries no text.
**Prior**: Amends `67a26c36` (twelve measured meta keys; values of `agentType`, `model` and `worktreePath` only) and the fifth exception's onward read under `80f8a6cb`, which the TW-4 slice builds.
**Decision**: A meta file may hold only the 21 measured key names; another key makes its subagent unknown. Only the values of `agentType`, `model`, `worktreePath` and `finished` are read, `finished` only as a boolean; `true` ends the subagent whatever the notifications say, and its records are not read. The onward read of the session and subagent files is built without the live tool line; that line, its What each agent is doing switch and its drawing come with TW-18.
**Dissent**: Reading the parent's `tool_result` for the meta's `toolUseId` would end foreground subagents without a new meta field; it reads one more id per record and a release could rename either side as easily.
**Falsifier**: A meta key outside the 21 appears in Claude Code's files, or a subagent whose meta says `finished: true` is seen still writing records.
**Owner**: Lead, under the owner's delegation of 2026-12-09 for Workshop's decisions
