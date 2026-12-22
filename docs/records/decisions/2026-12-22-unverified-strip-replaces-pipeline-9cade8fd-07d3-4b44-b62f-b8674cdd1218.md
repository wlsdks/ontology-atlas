---
id: 9cade8fd-07d3-4b44-b62f-b8674cdd1218
date: 2026-12-22
---
## 2026-12-22 — Unverified opens on the question a person decides, under one strip instead of a drawing

**Why**: Review's Unverified tab drew its lifecycle over the list: a dot for each unchecked line, the agent, and three bins. On this repository's map (144 lines, 143 unchecked, one question) the drawing took the upper half of the window. At 1040x720 with larger text the one question a person must decide had its answer field cut by the window's bottom and its Record button 334px below it; at the default size Record was 103px below it. The drawing also held 86 pressable clusters behind one tab stop.
**Prior**: No record chose the drawing; `docs/specs/2026-12-04-unknowns-destination.md` asked for "a band of three connected figures, read left to right". Keeps `25afd00f`: Unverified stays a tab of Review.
**Decision**: One strip holds the figures and the check: Not checked yet opens a menu of domains, then Check N lines, then For you to decide, Needs a run and, after a check, Settled. The sentence on what goes to the provider stays visible under the strip while a check can be pressed. The first arrival opens a person's question, else a run line, else an unchecked one; a chosen line is kept for the app's run while it exists.
**Dissent**: The drawing showed at a glance how much each domain does not know and how far a check had come. The menu's counts need a press, and progress is now a ring and two numbers.
**Falsifier**: In the owner's seven-day dogfood the unchecked count does not fall by at least 12 lines, one full check; or the owner asks more than once which domain holds most unchecked lines without opening the menu. Then the counts by domain return to the screen.
**Owner**: Ontology Atlas owner
