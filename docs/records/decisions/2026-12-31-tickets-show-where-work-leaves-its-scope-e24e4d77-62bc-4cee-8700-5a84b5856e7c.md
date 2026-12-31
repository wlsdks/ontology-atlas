---
id: e24e4d77-62bc-4cee-8700-5a84b5856e7c
date: 2026-12-31
---
## 2026-12-31 — Tickets gets a Relations tab that draws parts, with one indicator: often outside its scope

**Why**: the owner, 2026-12-31: tickets will grow to tens of thousands, finished ones included, and their relation map is to be analysed into some kind of indicators, given as an inner tab. Asked how much of it, the owner chose all of it.
**Prior**: builds on `3e4a54e0` (Tickets on the rail) and `4c537888` (agents write tickets, no state is typed). Keeps `889161ed` (no points, no rankings) and `b9dba267` (no score or percentage of files). Takes the first use of `docs/ideas/what-tickets-add-up-to.md`.
**Decision**: a tab of the Tickets page. Its marks are concepts and folders; a line from A to B says in how many merged tickets of 90 days work meant for A also changed B outside its first scope, as "k of n". Tests, documents and translations do not count. Only links that a ticket or Git proves are drawn; blocking, duplicates and causes are not guessed. A ticket written to settle a line carries `mends`, an added key of `ontology-atlas-ticket/v1`, and the line then says "since T-812, 1 of 9". *Left again and again* moves from the foot of the list into the tab. An opened ticket shows the tickets it is linked with by lines taken up. The map gets a second lens with the same five lines and draws no place it has no concept for. The index behind it is rebuildable, lives in the app's cache, is read only for this tab and lens and never on a clock. No line is given to an agent as advice. `docs/specs/2026-12-31-where-work-leaves-its-scope.md`, `docs/specs/2026-12-31-what-a-ticket-came-from.md`.
**Dissent**: nobody was observed needing it, and few tickets exist yet: the planner and the lead advised the first slice alone. In this repository's history many lines join a screen and its own engine, which its owner knows. The planner would call the tab Insights.
**Falsifier**: more than a third of the first 50 landed tickets have no usable scope, so there is nothing to compare; or, of the lines the owner reads once 50 have landed, none leads to a ticket within two weeks.
**Owner**: Ontology Atlas owner
