---
id: 96e77b50-2747-41c6-9807-c3ae2c196b74
date: 2026-12-22
---
## 2026-12-22 — A conversation that waits on a permission card holds its folder until its turn ends

**Why**: opening another conversation of the folder answered the waiting card with Deny, by nobody, and ended its agent (reproduced 5 of 5 with a live panel and a fake agent, 2026-12-22). The lead ruled on 2026-12-22, from an outcome the owner approved, that opening another conversation must not end an agent that waits for the person.
**Prior**: overturns, for a turn that has waited on a card, "Opening the agent elsewhere for the same folder ends a kept panel first" (387a3c17) and "A dock opened for the same folder still ends it, as for every kept panel" (commit 863f1a6c81). Extends to every dock what 475f5a7e gave a writing Library turn: the newcomer waits and starts no agent. Keeps cfca3224 (a Library desk or refresh turn answered away from the Library ends there) and the 2026-11-20 rule that a read-only turn holds nothing.
**Decision**: from the moment a turn that may write stands on its permission card until that turn ends, also after it is answered from another screen, its conversation holds the folder. Another conversation of the folder starts no agent, resumes and sends nothing, says that the first one waits for the person (or works, once answered), offers its Stop, and starts by itself when the turn ends. A turn left running that never waited still ends when the agent is opened elsewhere.
**Dissent**: a forgotten card blocks every other conversation of the folder with no time limit, until it is answered or stopped; a turn that asked once, early, holds the folder for the rest of a long run. Needs you and Running list the card, which bounds the first only by attention.
**Falsifier**: a waiting card is answered, or its agent ended, without a press by the person; two agents that may write run for one folder; or people press Stop on the folder message mainly to clear cards they had forgotten (then the message needs a door to the card, or the wait a limit).
**Owner**: the repository owner
