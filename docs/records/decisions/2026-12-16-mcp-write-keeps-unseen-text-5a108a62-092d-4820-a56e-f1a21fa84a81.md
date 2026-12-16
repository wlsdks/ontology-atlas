---
id: 5a108a62-092d-4820-a56e-f1a21fa84a81
date: 2026-12-16
---
## 2026-12-16 — An MCP write keeps what its caller was never shown, or refuses

**Why**: the security review of the revision guard found six writes that erased a person's text with `ok:true`, on main as well. The guard proves which text a caller read, but a read cuts a body at 40,000 characters and shows no comment or block text in frontmatter, and finalize with `answers` was exempt from the guard although it replaces answers a person may have corrected.
**Prior**: builds on docs/records/decisions/2026-12-16-mcp-error-codes-one-meaning-13cd18ec-b8e6-415d-b593-680a8950fb5d.md and the revision rule recorded the same day (7502bc60). Overturns the first text of docs/specs/2026-12-16-mcp-write-revision.md, which left finalize with `answers` unguarded and called a cut body whole.
**Decision**: a write never certifies or replaces text its caller was not shown. A body longer than a full read shows is not replaced. Finalize needs the guard once the project has answers. A relation edit, rename or merge changes only the line concerned and keeps the comments and notes beside it; where it cannot, it writes nothing and names the file. An overwrite by rename answers `targetRevision` only when the source's revision matched too.
**Dissent**: merges and finalizes refuse more often, and an agent needs one more read. Not adopted as a reason to stay silent: the refusal carries the text it needs, and a lost note cannot be asked for again.
**Falsifier**: agents abandon merges or finalizes after these refusals more often than they finish them, in five transcripts.
**Owner**: Ontology Atlas maintainers.
