---
id: 66d9cf8a-8832-452f-8742-7038d360e507
date: 2026-12-31
---
## 2026-12-31 — A ticket follows its concept by the uid, and keeps the words it was written with

**Why**: a ticket named a concept only by its slug. After a rename, another kind or a merge, every ticket before it named a concept the map did not know: no file was told as outside its scope, and two tickets on one concept no longer saw each other.
**Prior**: extends `4c537888` (agents write tickets into the Git folder). Its form stays `ontology-atlas-ticket/v1`: an Atlas before this keeps the key it does not know.
**Decision**: a ticket gets `concept_uids`, a line `<slug as written> <uid>` for each concept it names. The slug is never rewritten. Whoever reads a ticket with a map puts the concept that has the uid now, or took it in, in the slug's place; the app and the MCP server share that rule. The uid goes before the slug, so a new concept under the old name is not taken for the old one. Nothing is guessed: no uid, a malformed one, one two notes share or one the map no longer has leaves the slug as written. A confirmed rename or merge writes the uid into older tickets that name the old slug, so these two tools now write into the Git folder too; where that fails the change of the map stands and says so.
**Dissent**: rewriting the slug in the tickets at the rename needs no second key and no lookup. Refused: it changes an agent's words in up to 1,000 files, a merge could not be told from a rename afterwards, and a rename by hand or on another branch would still lose them. A map on another branch, which has not had the rename, names the concept by its older name; both are right there.
**Falsifier**: a ticket shows a concept its agent did not mean; or in a month of renames the tickets that lose a concept are mostly ones this leaves alone (renamed before this, vault in another repository than the code, or a copied uid).
**Owner**: Stark
