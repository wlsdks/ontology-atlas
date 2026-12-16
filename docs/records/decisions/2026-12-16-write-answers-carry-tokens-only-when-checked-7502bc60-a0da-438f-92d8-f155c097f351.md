---
id: 7502bc60-a0da-438f-92d8-f155c097f351
date: 2026-12-16
---
## 2026-12-16 — A write answer hands out a revision or an mtime only for text the call checked

**Why**: an `mtime` in an unguarded write answer certifies bytes the agent never read: a frontmatter-only write never reads the body, and another writer can change the file in the same second. Passing that `mtime` back as a guard let a stale body through (docs/specs/2026-12-16-mcp-write-revision.md, review finding 2b).
**Prior**: amends docs/records/decisions/2026-11-18-build-door-returns-what-next-call-needs-7b5c2c49-5bd5-43a2-9b53-dc0400bace99.md, which made `add_concept(s)` and `patch_concept` answers carry `mtime`. Its relation-write rule (only a guarded call gets `mtime`) is kept and now covers every write.
**Decision**: from 2.16.0 a write answer carries `revision` (and `mtime`) only when the call was guarded by `expected_revision` or created the file; an unguarded write, the no-op patch included, carries neither. Read rows keep `mtime` for `list_concepts(since)`.
**Dissent**: a builder that never guards writes now reads the node once before its next guarded body write, one call more than in 2.15.
**Falsifier**: in the next replay builders re-read a node only to get a token for a write they had just made, often enough to cost more than the stale writes it prevents.
**Owner**: Ontology Atlas maintainers.
