---
id: 39862a3f-d1ac-420e-bb19-63c69c4b3303
date: 2026-12-31
---
## 2026-12-31 — A shell nobody entered a line in takes none of the twelve terminals

**Why**: in the hand test of 2.22.0 the eighth task of a person with four projects was refused at twelve terminals. Four of them were shells Atlas had opened by itself as the person came to each project, and nothing had been typed in any.
**Prior**: narrows "12 at most in all" of `664982e2`. Its first shell on arrival stays, and so does the question before a terminal that runs a program closes.
**Decision**: twelve terminals may be in use at once. A plain shell is in use from the first Enter in it. Shells before that are not counted, and at most twenty-four terminals run with them. Nothing is closed to make room.
**Dissent**: a person who then types in every untouched shell has more than twelve in use, each with up to 1 MiB of kept output. Rejected: closing the oldest untouched shell when a task needs its place, since a startup file may have begun something in it; opening no shell on arrival, which `664982e2` chose so that a person sees that Work is a terminal; a higher number, which hides the same fault until later.
**Falsifier**: a task is refused again while fewer than twelve terminals were ever typed in or hold an agent, or a Mac with twenty-four terminals open slows by them.
**Owner**: the lead, on the owner's word to fix the small faults of 2.22.0
