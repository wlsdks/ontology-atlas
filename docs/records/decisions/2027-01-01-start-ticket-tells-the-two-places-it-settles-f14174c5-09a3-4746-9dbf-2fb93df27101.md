---
id: f14174c5-09a3-4746-9dbf-2fb93df27101
date: 2027-01-01
---
## 2027-01-01 — `start_ticket` tells the two places a ticket of Relations is to settle

**Why**: a person presses *Make a ticket* under a line of Tickets › Relations. The press says it will name both places, and the file holds them in `mends`. The agent that takes the ticket got the person's words alone: where those did not name the places, it had to ask or to guess which two were meant.
**Prior**: narrows `e24e4d77` (the Relations tab), which decided that no line is given to an agent as advice. Its spec, `docs/specs/2026-12-31-where-work-leaves-its-scope.md`, has the reason: the rule foretold the next month in only 27% to 41% of the works, where half was the mark set beforehand. Also reverses the line of `docs/specs/2026-12-28-tickets-agents-write.md` that the answer has no field for the two places, which told how it stood and gave no reason against one.
**Decision**: the answer of `start_ticket` gains `settles`, `{ scope, also_changed }` or `null`: tickets with `scope` as their scope often changed `also_changed` too. Both are places as `may_change` names them, a concept by the slug it has now; one that is gone, whose slug another concept has, is `null` and stands in `concepts_not_known`. No input changes, and `seen_in` stays untold. It widens no scope, and `next` says that it tells the past and is no permission to change more.
**What is narrowed, and what holds**: only the ticket a person made from a line tells its two places, because the press promised the person that it names both. Everything else of `e24e4d77` holds: no line is offered to an agent unasked, no other answer or tool tells one, no count goes with it, and nothing says that it will happen again.
**Dissent**: the person's words may say it already, and then the field repeats them. An agent may also read the second place as one it should change, which the past does not tell.
**Falsifier**: of the first ten tickets taken from a line, fewer than five have an agent that names both places in its plan, its findings or its report; or three or more have a change in the second place that neither the person's words nor the plan asked for.
**Owner**: Stark
