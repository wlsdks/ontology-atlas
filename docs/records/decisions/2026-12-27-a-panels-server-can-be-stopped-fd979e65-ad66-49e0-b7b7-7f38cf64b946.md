---
id: fd979e65-ad66-49e0-b7b7-7f38cf64b946
date: 2026-12-27
---
## 2026-12-27 — A dev server that a panel's agent started can be stopped from Work, as any session's can

**Why**: Atlas ran the agents of its panel itself until #5412, and knew their process numbers from its own list, so Work kept Stop server away from everything under them. The panel's agent is the person's own Claude Code or Codex in a terminal now (`0dfee3d5`). Atlas has no list of its own any more, and Work reads that agent as it reads one in Terminal.
**Prior**: narrows `e161d909`, which left ports under an Atlas conversation without a Stop. `ed30a160` and `80f8a6cb` stand: what a press may signal, how it is checked and what is logged do not change.
**Decision**: a dev server under a panel's agent gets Stop server where the same server under an agent in a terminal would: the agent works in a listed worktree of this repository, a shell of its started the server, it is Node.js, Python or Java, and the person answers the question that names its ports. The agent program itself is never stopped by it.
**Dissent**: the person may not expect a press in Work to reach what the panel's agent is using, and the agent may start the server again. The question names the session and says both already.
**Falsifier**: a person who stops a server from Work and loses an answer of the panel by it, or a signal that reaches the agent or anything but the named server.
**Owner**: stark; written on the coordinator's brief of 2026-12-27, and not yet put to them
