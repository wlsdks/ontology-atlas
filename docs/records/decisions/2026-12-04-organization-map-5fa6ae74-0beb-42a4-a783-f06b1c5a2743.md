---
id: 5fa6ae74-0beb-42a4-a783-f06b1c5a2743
date: 2026-12-04
---
## 2026-12-04 — An organization folder gets a Map: its documents as a graph, drawn by a second painter, and made by hand

**Why**: The owner asked on 2026-12-04 why the organization folder has no node map, and said an engineer needs one, drawn from what the agent read and made by hand. The folder showed a list, a chart and drafted prose, never what hangs on what. Finding who decides and who gates is a job all twelve companies' postings for the role name.
**Prior**: Overturns one part of the organization folder (`4a783c06`) and its chart plan: a drawn map was out of scope and a force-laid graph was rejected as the code map's look. Keeps the other part: code and organization never share a graph. Reopens the 2026-09-08 naming decision as it foresaw: a second widget takes its own token prefix. The Library graph's retirement (`ae902a78`) is the nearest precedent.
**Decision**: A new route, `/organization-map`, first on an organization folder's rail and its landing when it holds documents. A second canvas-2D painter, `src/widgets/organization-map/`, draws organization documents only, with `--organization-map-*` tokens; the camera and pointer machinery move to `src/shared/lib/map-canvas/` for both maps. The graph and its clustered layout are computed in Rust from the overview. A node or relation made by hand is a document and a claim that is `said` or `seen`, never `written`, quoting a dated note saved under `sources/notes/`.
**Dissent**: Two painters can drift apart; generalising the one was rejected as a rework of about a hundred files under the code map's gates. A force graph of 200 documents may be a hairball. A typed note is a thin source. The chart and the map may answer one question.
**Falsifier**: The owner cannot find the three approval decisions and who holds them within ten seconds on the realistic folder; or draws lines in another tool because the form costs too much; or the two maps feel different in the hand. Then the map is reworked or removed.
**Owner**: Stark
