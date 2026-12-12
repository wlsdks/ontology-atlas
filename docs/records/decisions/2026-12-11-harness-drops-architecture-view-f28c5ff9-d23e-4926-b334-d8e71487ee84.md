---
id: f28c5ff9-d23e-4926-b334-d8e71487ee84
date: 2026-12-11
---
## 2026-12-11 — Harness drops its Architecture view

**Why**: on first hands-on use of the installed app (2026-12-11) the owner found the Architecture view (the layer import matrix, role pane, verdict and draft hero) unneeded beside Setup and Improve, and asked for it and every line only it used to be removed.
**Prior**: overturns on this screen the tab pair in `c52ae218` (`docs/records/decisions/2026-11-15-harness-follows-the-agent-loop-c52ae218-e053-4eb6-8d45-84efad283ff1.md`), "tabs Setup and Architecture"; its Setup contents stand. Keeps `8e69bcb5` (`docs/records/decisions/2026-09-24-harness-one-tab-before-source-8e69bcb5-11ed-4900-a021-dbcac436d699.md`): before a reading there is one harness tab, now Setup alone. Architecture profiles and `inspect_architecture` stay as vault documents and an MCP tool.
**Decision**: the Harness views are Setup (`overview`) and, for a connected repository in the app, Improve. `?view=architecture` joins the retired views and lands on Setup; `?role=` and `?stage=` are no longer read. The app no longer parses architecture profiles or records in the WebView.
**Dissent**: the app loses its only picture of declared layers against observed imports; an agent can still answer it through `inspect_architecture`, a person reading the screen cannot.
**Falsifier**: within 30 days of 2026-12-11 the owner or a user asks where the layer import matrix went.
**Owner**: Stark
