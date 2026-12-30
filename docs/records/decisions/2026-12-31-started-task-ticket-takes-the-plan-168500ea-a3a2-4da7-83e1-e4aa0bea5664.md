---
id: 168500ea-a3a2-4da7-83e1-e4aa0bea5664
date: 2026-12-31
---
## 2026-12-31 — The ticket of a started task takes its first agent's plan

**Why**: of 50 pull requests merged on 29 and 30 December, two had a ticket, so a rule in `AGENTS.md` alone does not bring them. Atlas now writes one as a person starts a task. The agent's own `start_ticket` then met an open ticket, which answered `already_open` and dropped the scope and the conditions the agent had sent.
**Prior**: extends `4c537888`, whose spec names this as slice 3, and `1853c887`. Changes one answer of the public MCP contract: until now a branch with an open ticket always answered with it and wrote nothing.
**Decision**: (1) A ticket written by a start, with no scope and no condition yet, takes both from the first `start_ticket` of its branch, or of a branch made in its folder since, with the agent's title and name; `already_open` is `false` for that one call. Every later call is answered as before. (2) The person's first words stay in `asked`; another request of theirs comes behind them, and an agent's summary of one gives the title alone. (3) `take` with that number does the same on its own branch and nowhere else. A ticket a person wrote and started a task with, or wrote for a branch at work, takes the plan the same way and keeps its own title and words. (4) A switch in Settings, on at first, turns the writing at a start off for all projects; an agent may still write one.
**Dissent**: a person who asks a question first and gives another task an hour later has one ticket for both, since a ticket stands for its branch. A start for a question leaves a ticket with no plan.
**Falsifier**: in the four weeks after this ships, more than a third of the tickets written at a start never get a plan; or a person finds a ticket whose title is not what was done.
**Owner**: Stark
