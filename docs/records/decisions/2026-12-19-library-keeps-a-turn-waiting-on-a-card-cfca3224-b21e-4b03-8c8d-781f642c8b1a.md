---
id: cfca3224-b21e-4b03-8c8d-781f642c8b1a
date: 2026-12-19
---
## 2026-12-19 — The Library keeps a turn that waits on a card

**Why**: a Library Refresh or desk turn stopped on a permission card was
ended when the person left the screen, so the card vanished from the Library
and from For you, which exists to gather such waits. The owner asked for the
fix on 2026-12-19.
**Prior**: narrows "Not kept: the Library" of 387a3c17 further, after
475f5a7e kept a writing Library turn: a Refresh or desk turn waiting on a
card is now kept too; a running one still ends.
**Decision**: a Library turn waiting on a card is parked with its card when
the screen is left and seated again on return; it is dropped the moment it
would run or end away from the Library. On return the remounted page takes
the turn over, so its result (the Refresh review, the desk answer) shows as
if the person never left. A running turn still ends on leaving.
**Dissent**: a parked wait still has no time ceiling, and its adapter keeps
running when the person moves to another folder; For you now shows the wait,
which bounds the first only by attention.
**Falsifier**: a parked Library turn runs, writes or ends away from the
Library; its result is lost on return; or two adapters hold one folder.
**Owner**: the repository owner, 2026-12-19 ("fix it right away").
