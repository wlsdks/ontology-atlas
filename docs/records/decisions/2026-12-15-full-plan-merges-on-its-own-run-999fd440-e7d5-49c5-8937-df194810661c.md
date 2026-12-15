---
id: 999fd440-e7d5-49c5-8937-df194810661c
date: 2026-12-15
---
## 2026-12-15 — A full-plan pull request containing main merges on its own run

**Why**: `pnpm pr:land` sent every pull request whose CI plans the full lanes to a train, though its head contained `main` and its own green run had already run them on the tree that lands. Of the last 57 single-component trains (2026-12-10 to 12-14), three ran the same lanes on the same tree again: #4579 (train #4581, 5.9 min), #4456 (#4462, 8.1 min) and #4509 (#4510, 8.6 min).
**Prior**: narrows 2026-09-26 landing train (87a94add), whose fast path took nothing planned full: that guarded a direct merge onto a `main` its CI never saw. Applies the tree-equality condition of 2026-11-18 (4fc75f5b), a head that contains today's `main`, to full plans; the behind-`main` path of 2026-12-11 (e7a052c4), shared tests on the trial merge, stays closed to them.
**Decision**: `not-full-plan` passes a full plan only when its head contains today's `main`, it is a ready pull request whose own run did not skip this head, and the landing lock is free; a draft or a skipped run takes the train, and a held lock fails it, even between trains or with a disjoint train. Still running, it waits for that run instead of a train. A train about to merge rebuilds on today's `main` when `main`'s delta since its base plans the full lanes, and waits when that plan cannot be built or `main` cannot be fetched.
**Dissent**: a draft full-plan pull request still takes the train. A full-plan direct merge can make a train cut seconds earlier rebuild, spending its CI run.
**Falsifier**: a `main` red whose first bad commit is a full-plan direct merge; a train merging over a full-plan delta it did not run.
**Owner**: Ontology Atlas owner.
