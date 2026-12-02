---
id: 736b0901-ca74-46e9-979c-f67d4c21cd73
date: 2026-12-02
---
## 2026-12-02 — The agent's own reads no longer select a concept or move the map

**Why**: in the installed app, an agent building a first map read its project with one `get_concepts` call, and the project became selected with nobody pressing anything: the dock's header switched to that project, the map drew the star focus and the walked trail counted one visit. A selection the person did not make takes the map out of their hands while the agent works.
**Prior**: narrows 2026-08-22 (98), whose clause "ACP only reads typed `get_concept`/`find_path` calls made in-turn to drive map focus/path" made each single-slug read select and each path read open the path lens. (98)'s typed-input-only rule stands for the flow presentation; its other clauses stand. `docs/DESIGN-SYSTEM.md` "Topology node focus & scale" already lists only person-initiated selection sources.
**Decision**: a map intent the agent's reads produce during its turn selects nothing and changes no route, lens or camera. The map selects the concept of a scene only when the person steps to it or presses its citation in the flow presentation they opened. The agent focus ring stays the map's only mark of a read, and today it marks only a tool naming one concept in a single `slug`, `from` or `to` argument, so a `get_concepts` list marks nothing.
**Dissent**: following the agent's reads let a person watch the turn move across the map without looking at the transcript; with no mark for a `get_concepts` read, the map now says nothing about what the agent is reading.
**Falsifier**: people in the first-map build or an answer keep asking where the agent is on the map, or press each read in the transcript to find it.
**Owner**: not recorded; the lead agent's brief set the rule for this fix.
