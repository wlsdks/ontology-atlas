---
id: 8694f9ee-00e1-4a13-9b4b-1f05ce6bd5e6
date: 2026-12-21
---
## 2026-12-21 — The search's Review filter narrows in place; Review stays where due concepts are acted on

**Why**: Search filters (`docs/specs/2026-12-21-search-narrowing.md`) let a person narrow the map's `⌘K` by Review. The draft sent a lone Review value to the Review page, which made a filter navigate and took the person out of the place they asked in (the spec's criteria 1 and 2). In the designer's frames the in-place list answers "what needs a decision" in two presses inside `⌘K` (Account Closure, 1 of 125).
**Prior**: Overturns in part `11505f44` ("Changes is the one place that lists what to recheck"): Review keeps its route, its To review groups, confirming, and the grouping by commit; Overview's and Documents' one-row links stand.
**Decision**: `⌘K`'s Review filter (Needs a decision, Changed after review, Checked, Not checked yet, Code changed) narrows the results in place, alone or combined with other filters. Review stays the one place that acts on what is due: while a Review value is active, the results' head links to it (Open in Review).
**Dissent**: Two places list due concepts again, the duplication `11505f44` removed.
**Falsifier**: In the walk, a person who filtered by Review cannot say within one minute where to confirm a concept, or the owner sees triage move out of Review into `⌘K`.
**Owner**: Ontology Atlas owner (delegated the choice to the product planner, 2026-12-21)
