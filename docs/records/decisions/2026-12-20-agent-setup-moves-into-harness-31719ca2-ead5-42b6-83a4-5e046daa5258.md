---
id: 31719ca2-ead5-42b6-83a4-5e046daa5258
date: 2026-12-20
---
## 2026-12-20 — Agent setup moves into Harness on a codebase folder

**Why**: In the second naming round any word in the rail's second slot overlapped Agents (42/42); in both tree tests the setup task succeeded 12/12 under Harness; VS Code's Chat Customizations and Codex's Agent configuration hold setup in one place (`docs/experiments/2026-12-20-rail-words-round-2-and-tree-tests.md`, after `docs/experiments/2026-12-20-user-facing-term-audit.md`).
**Prior**: Narrows `5172ef7d` (Harness tabs and arrival) and `25afd00f` (the rail). Narrows `8e69bcb5`: before a reading Harness now draws two tabs, Setup and Context, instead of none.
**Decision**: Harness gains a first tab, Setup (`?view=setup`), which renders the Agents page's sections: chat agents (install, sign-in), MCP and models, with their `?tab=`, `?mcp=` and `?install=`. The order is Setup · Context · Guardrails · Hooks & CI · Improve, then Conflicts and Experiments; Checks keeps `?view=checks`. Arrival: Improve while it has proposals; otherwise Setup while this computer has no coding agent installed; otherwise, as before, Improve when its last check read something and Context when it read nothing. On a codebase folder the rail has no setup tile and `/agents` (and the models, chat and MCP addresses) opens Harness › Setup on the matching section. A wiki or organization folder keeps `/agents` and its tile, now named Agent setup, the one name every pointer to the setup screen uses; the Korean and Japanese tiles keep the shorter agents word, since the full name exceeds the rail's label width and those rails draw no Working tile. Without a folder `/agents` stays the page, reached by its address and `G A`, but the rail draws no tile for it; the example's rail never had one.
**Dissent**: A person who knows the old Agents tile looks for it once; Harness was what an agent meets in the repository, and setup is what the person installs on this computer.
**Falsifier**: In the three-developer check a developer opens something other than Harness first to install an agent, or a wiki folder loses its Agents screen.
**Owner**: Ontology Atlas owner
