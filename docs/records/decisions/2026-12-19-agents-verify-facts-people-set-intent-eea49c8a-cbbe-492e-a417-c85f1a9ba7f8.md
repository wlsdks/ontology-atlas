---
id: eea49c8a-cbbe-492e-a417-c85f1a9ba7f8
date: 2026-12-19
---
## 2026-12-19 — Agents verify facts; people set intent

**Why**: the owner expects agents to do nearly all development work within five
to ten years. People quit over approval cards (620eb550); a person rechecking
each stale concept does not scale; yet the default brief called 2 of 5
outdated concepts accurate (9a543b1b spec, probe 2), so independence stays.
**Prior**: supersedes in part v10 of `docs/PRODUCT-DIRECTION.md` ("humans make
final judgments") and the thesis's human acceptance step; v11 and v12 stand.
Behaviour decisions (620eb550, 9a543b1b, b105d2c9) stand until a slice
replaces them; this record changes no permission or write rule by itself.
**Decision**: the producing agent never verifies its own work; the verifier is
an independent agent (fresh session, another model, or a spawned subagent),
not a person by default. Only what code cannot answer reaches the person, in
one place (the For you tab, specified separately). Autonomy per class of work
is a dial moved by measured accuracy, returned to the person on error.
**Dissent**: same-family verifiers share blind spots; a person who never reads
the map may stop understanding the system; a dial still needs judged samples.
**Falsifier**: an independent verifier calls outdated concepts accurate no less
often than the producing agent does on a labelled set; or an autonomous class
fails 2 of 20 audited results and the dial does not return it to the person.
**Owner**: the repository owner, 2026-12-19.
