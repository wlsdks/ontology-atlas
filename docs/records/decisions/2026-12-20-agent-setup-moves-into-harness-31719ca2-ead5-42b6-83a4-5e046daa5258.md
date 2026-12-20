---
id: 31719ca2-ead5-42b6-83a4-5e046daa5258
date: 2026-12-20
---
## 2026-12-20 — Agent setup moves into Harness on a codebase folder

**Why**: In the second naming round any word in the rail's second slot overlapped Agents (42/42); in both tree tests the setup task succeeded 12/12 under Harness; VS Code's Chat Customizations and Codex's Agent configuration hold setup in one place.
**Prior**: Narrows `5172ef7d` (Harness tabs and arrival) and `25afd00f` (the rail). Narrows `8e69bcb5`: before a reading Harness now draws two tabs, Setup and Context, instead of none.
**Decision**: Harness gains a first tab, Setup (`?view=setup`), which renders the Agents page's sections: chat agents (install, sign-in), MCP and models, with their `?tab=`, `?mcp=` and `?install=`. The order is Setup · Context · Guardrails · Hooks & CI · Improve, then Conflicts and Experiments; Checks keeps `?view=checks`. Arrival: Improve while it has proposals, otherwise Setup while this computer has no coding agent installed, otherwise Context. On a codebase folder the rail has no setup tile and `/agents` (and the models, chat and MCP addresses) opens Harness › Setup on the matching section. A wiki or organization folder, no folder and the example keep `/agents` and its tile.
**Dissent**: A person who knows the old Agents tile looks for it once; Harness was what an agent meets in the repository, and setup is what the person installs on this computer.
**Falsifier**: In the three-developer check a developer opens something other than Harness first to install an agent, or a wiki folder loses its Agents screen.
**Owner**: Ontology Atlas owner
