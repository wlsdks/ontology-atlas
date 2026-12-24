---
id: 0d04724b-0c5d-4d64-9ab0-b102e48dfcc7
date: 2026-12-24
---
## 2026-12-24 — A command an agent left running keeps its conversation, and leaving work under way asks once

**Why**: a walk of the app: a dev server the agent had started ended seconds after the person left the Map, and New chat ended a working or waiting agent at the press. An agent's end ends every command it started, and nothing said so.
**Prior**: narrows 387a3c17's "a panel at rest is dropped". Keeps its one agent per folder, 96e77b50, and fb66ea83's ten idle minutes, which cost 234–247 MB an agent.
**Decision**: a conversation left at rest ends its agent at once, as before, unless a command that agent started still runs; then it stays and is asked about again every ten minutes. Rust tells from the process table: Claude Code and Codex start each command as their direct child in a session of its own (`setsid`), their MCP servers do not. The page hears yes, no or unknown; unknown (Windows) waits the ten minutes. The read ignores the session switches, since it is about an agent Atlas started. New chat, a past chat or a run's request asks once while a turn runs, a card waits or such a command runs. Letting the old one go on was refused: a folder has one agent. An end nobody was asked about, as when a folder's other dock starts an agent, says that a command stopped with it.
**Dissent**: a forgotten server keeps its agent's memory until the person ends it; Monitor shows it. Opening the agent in another dock of the folder still ends the first without asking. Quitting and a reload end all without a word. Codex's `setsid` is read from its source, not measured here.
**Falsifier**: a server ends after a screen change with no message, an agent with nothing running outlives its screen on macOS, or an agent starts commands without a session of their own.
**Owner**: Stark (landing the pull request accepts this record)
