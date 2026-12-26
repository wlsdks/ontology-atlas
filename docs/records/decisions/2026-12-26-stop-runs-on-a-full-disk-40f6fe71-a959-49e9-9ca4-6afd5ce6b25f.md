---
id: 40f6fe71-a959-49e9-9ca4-6afd5ce6b25f
date: 2026-12-26
---
## 2026-12-26 — Stop runs when a full disk leaves no room for its line in the act log

**Why**: the agent that runs may be what fills the disk. A Stop that is refused then leaves the person with an
agent they cannot end from the conversation, at the moment they most need to.
**Prior**: `docs/architecture/acts.md` planned this as "an unrecorded stop" (D7) and built it for a refused
request alone (`task_ask_answer`). This adds `talk_stop`. No other act gets it.
**Decision**: where the disk has no room, `talk_stop` presses its one Escape and the line follows once there is
room. It only ends a turn: nothing is let go, sent or deleted. A log that another Atlas holds, or that cannot be
locked, still refuses it, as every act. What tells of an unlogged stop: the conversation says that a stop was
asked for and how the turn ended, in memory, the terminal shows it, and the answer to the press says that it has
no line.
**Dissent**: the log is worth less for each act that may be missing from it, and the person can press Escape in
the terminal themselves.
**Falsifier**: a stop is found to have done more than end a turn, as an Escape that answered a question; or people
need to know after a restart who stopped a turn, and the line was missing.
**Owner**: stark
