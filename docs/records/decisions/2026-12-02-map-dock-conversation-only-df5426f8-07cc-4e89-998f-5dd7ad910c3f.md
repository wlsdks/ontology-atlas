---
id: df5426f8-07cc-4e89-998f-5dd7ad910c3f
date: 2026-12-02
---
## 2026-12-02 — The map's agent dock is the conversation alone, without review results
**Why**: The owner, walking the installed app, judged the map dock's Review results tab unnecessary as a feature. The dock's header, its two tabs and the findings list ("4 to check", "Ask AI to review", "Write 1 missing connection reason", "Record details") asked for attention the conversation already holds, and the concept panel already names connections without a reason.
**Prior**: Overturns, for the map only, `docs/records/decisions/2026-11-16-map-dock-two-sections-6a63e0bd-60dd-47e0-9bd2-b2c4cf601ab7.md` and `docs/records/decisions/2026-11-16-review-results-short-list-a8fade66-af30-4b45-a079-9f056cae50eb.md`. Architecture's review, its archive and the record contract stand.
**Decision**: On the map the agent dock draws the conversation alone: no tab strip, no review request, no saved review results, no offer to write missing connection reasons, no "Have it fixed", and no `?` marks on map labels; the concept panel loses its Ontology review item and its missing-reason action, and its missing-reason row stays as a plain warning. The analysis workbench shows review results only for an architecture context, so the map's meaning context is conversation only. The conversation keeps its turn capture, so a gray-area investigation it answers is still recorded and the write review cards keep their baseline. Relation captions stay drawn while the dock is open, since they describe the recorded edges for the conversation too.
**Dissent**: A person who used the map review loses a one-press way to ask for an evidence-backed review of the whole ontology and to judge its findings in place; meaning review records already in a folder are no longer listed on the map, though MCP still reads them. The captions came with the review and may be next to go.
**Falsifier**: People type review requests into the map conversation by hand, ask where earlier map reviews went, or look for a way to have missing connection reasons written.
**Owner**: Stark
