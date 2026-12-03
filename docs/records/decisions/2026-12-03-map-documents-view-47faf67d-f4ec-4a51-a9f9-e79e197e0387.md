---
id: 47faf67d-f4ec-4a51-a9f9-e79e197e0387
date: 2026-12-03
---
## 2026-12-03 — Concept documents become the map's Documents view at /docs

**Why**: 68e79289 decided that the Ontology tab leaves the Wiki and concept documents become a view of the map; this builds it. A person who reads the map and wants the concept's text should find it beside the map, not in a second place inside the Wiki.
**Prior**: builds the concept-documents half of 68e79289, which stands; until now `/docs` sent ontology and no-slug addresses into the Library's Ontology tab, and that redirect is reversed.
**Decision**: `/docs` is the map's Documents view: the rail lights Map there, a Documents chip beside the Concept sets chip in the map toolbar opens it (the selected concept's own document, else the last open), its header switches between Concept documents and Concept sets (`ontologyView`) and Back to the map returns to the concept it was opened from; the Wiki keeps one Wiki tab, `/library/?tab=ontology` and `?tab=collections` replace themselves with `/docs/` keeping every other key and the fragment, every concept-document link points at `/docs`, the rail's Wiki entry no longer carries the selected concept's document, an exact non-ontology file still opens alone with a way back to the concept documents, and no node click opens the view.
**Dissent**: a person used to finding concept documents under the Wiki now looks in a different place, and the Wiki header keeps a single tab whose only job is to return to the Wiki's home.
**Falsifier**: on the next walk the owner looks for concept documents in the Wiki, or does not find the Documents chip on the map in one try; then the chip moves or gains a clearer seat.
**Owner**: Stark
