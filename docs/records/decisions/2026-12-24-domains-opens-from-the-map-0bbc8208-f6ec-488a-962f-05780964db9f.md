---
id: 0bbc8208-f6ec-488a-962f-05780964db9f
date: 2026-12-24
---
## 2026-12-24 — Domains opens from the Map's View menu and leaves the rail

**Why**: The review of every feature on 2026-12-24 found that Domains holds a tile of its own for a page that mostly shows again what the Map and Review show: a project's domains and concepts, and the documents to check. What it alone gives is each domain's components by name in one picture, which is a way to look at the map, not a separate job. A tile costs every person a choice on every screen.
**Prior**: overturns only the place of Domains on the rail in 25afd00f, whose dissent already said that Domains "repeats what the Map shows and may belong inside it as a view". Follows 47faf67d, by which Documents became a view of the Map. Keeps the name Domains, its routes, and c9b54ba8: the door opens the selected project's page.
**Decision**: The rail of a code folder reads Map, Harness, Wiki, then the groups it had. The Map's View menu has a Domains row after Documents. `/projects`, `/project/*` and the `G P` key stay, and on those pages the Map's tile is lit. The bundled example's rail reads Map and Review.
**Dissent**: a page behind a menu is found less often than one behind a tile, and no person who uses Domains daily was asked; the finding comes from reading the screens side by side.
**Falsifier**: within 14 days of the release that carries this, someone asks where Domains went, cannot open it again within a minute, or needs a component by its domain and finds the Map's concept list slower. Then the tile returns.
**Owner**: Ontology Atlas owner
