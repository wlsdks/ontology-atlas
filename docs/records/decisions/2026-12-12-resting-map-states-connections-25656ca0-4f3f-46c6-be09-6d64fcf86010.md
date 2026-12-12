---
id: 25656ca0-4f3f-46c6-be09-6d64fcf86010
date: 2026-12-12
---
## 2026-12-12 — The resting Flat map states connections, not sizes

**Why**: owner, 2026-12-12 (in Korean): a map's value starts when its connections become visible, not from its node count; plan by what to remove, against one concrete criterion. At rest Flat leads with member counts and draws domain dependencies as 1 px lines at 16 to 30 per cent ink that say neither direction nor weight, so "A depends on B" needs a pointer on every domain (`docs/specs/2026-12-12-map-connections-first.md`).
**Prior**: overturns the "at most 40 links at rest" budget of 88b537fc, which 38e33f2e kept: at most 8 domain lines draw at rest. Replaces the resting caption's member count. Keeps 0ab685d1 (achromatic rest) and 3f0bccbd (the INDEX still counts members).
**Decision**: the spec's first slice. At rest the strongest domain lines draw in the taper a pointed domain already draws; captions read "Depends on N · Used by M"; the corner reads dependencies and how many cross domains; the key says what width means and how many lines are hidden. Figures equal `query_ontology` `domain_matrix`, bound by the domain-flow parity contract; they come once per edge list from the map's existing domain roll-up until `docs/specs/2026-11-29-app-logic-in-rust.md` moves that roll-up to Rust.
**Dissent**: the lead first proposed "point at one concept and see within 3 seconds what would shake"; the spec chose an unpointed sentence because pointing already lights lines, and left impact for later; the same pull request then moved Neural's impact lighting into Flat for a selected concept. Also, 14 of the sample's 22 pairs rest on one relation, so stronger lines may only show thin data (Risk 1).
**Falsifier**: in the spec's criterion 2 walk, fewer than two of three new readers per folder say one true "A depends on B" within five seconds without pointing, or a reader cannot say which domain a concept is in.
**Owner**: the owner asked for this draft on 2026-12-12 and confirms or drops it in the pull request.
