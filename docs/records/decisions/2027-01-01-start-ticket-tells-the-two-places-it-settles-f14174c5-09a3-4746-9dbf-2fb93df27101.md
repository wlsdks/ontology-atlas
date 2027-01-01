---
id: f14174c5-09a3-4746-9dbf-2fb93df27101
date: 2027-01-01
---
## 2027-01-01 — `start_ticket` tells the two places a ticket of Relations is to settle

**Why**: a person presses *Make a ticket* under a line of Tickets › Relations. The press says it will name both places, and the file holds them in `mends`. The agent that takes the ticket got the person's words alone: where those did not name the places, it had to ask or to guess which two were meant.
**Prior**: `e24e4d77` (the Relations tab). Reverses the line of `docs/specs/2026-12-28-tickets-agents-write.md` that the answer has no field for them, which told how it stood and gave no reason against one.
**Decision**: the answer of `start_ticket` gains `settles`, `{ scope, also_changed }` or `null`: tickets with `scope` as their scope often changed `also_changed` too. Both are places as `may_change` names them, a concept by the slug it has now. No input changes, no other field moves, and `seen_in` stays untold. It widens no scope.
**Dissent**: the person's words may say it already, and then the field repeats them.
**Falsifier**: of the first ten tickets taken from a line, none has an agent change or read both places.
**Owner**: Stark
