---
id: 25afd00f-ab82-45dd-b778-45d08eba812c
date: 2026-12-19
---
## 2026-12-19 — Review holds what an agent's work left; Unknowns becomes its tab; the rail leads with Map and Harness

**Why**: owner, 2026-12-19. Atlas is an IDE for AI agents whose primary features are the Map and the Harness, and the owner could not tell what the Unknowns, Recheck and Overview tabs did. Single-shot five-second tests on fresh agents shown only the rail agreed: no standalone name for Unknowns (four tried) said that an agent checks Uncertainty lines against the code, Recheck read as a retry button, Overview and Summary read as a generic dashboard, and Project read as a repository picker. In this repository's vault 143 of 144 open Uncertainty lines sat in one state and the single question had waited 15 days, which meets 5b7d268c's falsifier.
**Prior**: overturns 5b7d268c's standalone Unknowns destination and its "fold into the Documents view" clause, folding it into Review instead because 11505f44 already gathered what to look at again there; narrows aa85e40e's grouping (the Harness leaves "set up once" for the first group); overturns f65ac91a's Overview label.
**Decision**: Recheck is renamed Review (`/changes` stays). Unknowns becomes Review's Unverified tab; `/unknowns` and its `g` shortcut redirect to `/changes?view=unverified`. Overview is renamed Domains (`/projects` stays). The rail reads Map, Harness, Domains, Wiki; Workshop, Review, Git; Agents, Automations. Spec: `docs/specs/2026-12-19-nav-names-ade.md`.
**Dissent**: one level deeper, unverified lines may be found less often; a name tested once per agent is thin evidence; Domains repeats what the Map shows and may belong inside it as a view.
**Falsifier**: no unverified line is settled in the 14 days after release; the owner cannot find the unverified lines within a minute of opening Review; a returning user asks where Unknowns went.
**Owner**: Stark
