---
id: f3fdadd4-ab7d-4df7-8ae8-0a2cc5984dcb
date: 2026-12-29
---
## 2026-12-29 — An agent marks a condition the moment it saw it met, and the page says what changed since

**Why**: the owner had to ask how far a ticket was. Its page showed 0 of 3 conditions while all three had been seen, because `update_ticket` took results only with `close`. Asked whether a condition should be marked during the work, the owner answered that of course it should, at once.
**Prior**: extends `4c537888` (what a ticket keeps) and `1853c887` (the ticket rule stands first). `cab0d7e4` retired states that agents typed and that went stale; a mark is one more thing an agent types, so it carries what it was seen by and is held against the files.
**Decision**: (1) `update_ticket` takes `checked: [{ point, met, how }]`. `how` is needed, `not_met` takes a mark back, and it is refused in one call with `close`, which still says it of every condition. (2) Each look is a line of its own under the condition, also with the same words, for it holds for what stood at that time; the format stays `ontology-atlas-ticket/v1`, whose reader already took many such lines. (3) The page says of a met condition how many files of the work changed on the disk after it was last seen, or after the close. The mark stays green: later work changes files almost always, and a tick that fades within a minute would tell nothing. (4) The answer lists every condition as it stands, and the server's ticket rule and the rule for `AGENTS.md` ask for the mark.
**Dissent**: an agent may tick early and break it later, and the count of files cannot tell whether what changed matters to the condition. A deleted file is not counted, since it has no time on the disk. The rule of every connected agent grows by a clause.
**Falsifier**: of the first ten tickets written after this ships that have two conditions or more, fewer than five have a condition marked before the close; or a condition stands marked at the close that was broken after it was marked, and the person was not told.
**Owner**: Stark
