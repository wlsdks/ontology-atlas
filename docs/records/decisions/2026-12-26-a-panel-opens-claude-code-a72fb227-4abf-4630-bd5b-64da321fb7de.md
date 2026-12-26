---
id: a72fb227-4abf-4630-bd5b-64da321fb7de
date: 2026-12-26
---
## 2026-12-26 — A panel opens the person's Claude Code, and Rust makes its rules

**Why**: the owner takes the agent protocol out of Atlas whole, so every panel that has an agent needs the person's own Claude Code. Until now only a task of Work opened one, with the person's own rules.
**Prior**: carries out `0dfee3d5` and `3ba5f983`. `1468b60b` opens Claude Code for a task alone. The rule for a look around the project is that of `84fd7995`, narrowed by `3b7fdbbd`.
**Decision**: one act, `talk_open`. The page names a folder the person opened, a kind of run, a mode, a model and the connectors they switched on; it sends no program, flag or settings text. The run's own settings file asks before each tool that writes, runs or belongs to a server, refuses secret files, and switches off the modes that ask nothing, for that run alone. Its servers are those of the page's choice and Atlas's own; the folder's `.mcp.json` and the person's own servers are left out. A plain lookup is answered by a rule in Rust, in the folder the agent names. An agent with nothing to do for ten minutes is ended and goes on at the next message. A fix asks before every command until somebody sees that an empty `--setting-sources` reads no other settings file.
**Dissent**: a person's servers, and an alias that sets an account, work in their terminal and not here; the second opens nothing and points at Work. Rules in a settings file are Claude Code's to keep, and no test of ours shows that it does.
**Falsifier**: the trial by hand in the spec shows a write without a question, or a secret in what the agent can read; or people switch panels off because of the cards.
**Owner**: the lead, on the owner's direction of 2026-12-26
