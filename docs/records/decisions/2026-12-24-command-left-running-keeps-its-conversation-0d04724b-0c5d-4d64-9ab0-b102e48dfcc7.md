---
id: 0d04724b-0c5d-4d64-9ab0-b102e48dfcc7
date: 2026-12-24
---
## 2026-12-24 — A command an agent left running keeps its conversation, and leaving work under way asks once

**Why**: a walk of the app: a dev server the agent had started ended seconds after the person left the Map, and New chat ended a working or waiting agent at the press. An agent's end ends every command it started, and nothing said so.
**Prior**: narrows 387a3c17's "a panel at rest is dropped". Keeps its one agent per folder, 96e77b50, and fb66ea83's ten idle minutes, which cost 234–247 MB an agent.
**Decision**: a conversation left at rest ends its agent at once, as before, unless a command it started still runs; then it stays and is asked about again every ten minutes. Rust tells from the process table: Claude Code and Codex start each command as their direct child in a session of its own (`setsid`), their MCP servers do not. The answer is yes, no or unknown: Windows, a failed read, or one over a second. Unknown is no only for an agent that called no tool able to start a command. Else, after an answer the agent is asked about again, and one never told of ends after ten minutes. New chat, a past chat or a run's request asks once while a turn runs, a card waits, or a command runs or may. Letting the old one go on was refused: a folder has one agent. An end nobody was asked about says that a command stopped with it, or may have.
**Dissent**: a forgotten server keeps its agent's memory; Monitor shows it. Another dock of the folder still ends the first agent without asking. On Windows the question and message can stand where nothing runs. Quitting and a reload end all without a word. Codex's `setsid` is read from its source.
**Falsifier**: a server ends after a screen change with no message, an agent with nothing running outlives its screen on macOS, or an agent starts commands without a session of their own.
**Owner**: Stark (landing the pull request accepts this record)
