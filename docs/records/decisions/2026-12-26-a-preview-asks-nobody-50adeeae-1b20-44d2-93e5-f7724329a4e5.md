---
id: 50adeeae-1b20-44d2-93e5-f7724329a4e5
date: 2026-12-26
---
## 2026-12-26 — A preview asks nobody

**Why**: with `OATLAS_WRITE_CONSENT` on, the question was skipped only for `confirm: false`, while six tools read a missing `confirm` as a preview and tell agents to preview by leaving it out. `delete_concept` with a slug alone asked a person to approve a deletion, deleted nothing on a yes, and asked again for the real call; a no withheld the revision that call needs. A card that means nothing teaches people to press through the one that does.
**Prior**: keeps 2026-08-24 (113) "The write checkpoint moves into the server that performs the write": every write still asks. It narrows which calls count as one.
**Decision**: each write tool says which of its calls are previews (`WriteTool::previews`), and a preview is answered without a question, also to a client that cannot ask. The permit of a preview applies no plan, so a handler that disagrees writes nothing.
**Dissent**: a client with no way to ask was refused on the first call and learned at once that it cannot write here. It now sees the preview first and is refused at the confirmed call. Accepted, since the preview says what would change and changes nothing.
**Falsifier**: a call counted as a preview changes a file, or a write reaches the disk under the switch with no question asked.
**Owner**: Ontology Atlas maintainers.
