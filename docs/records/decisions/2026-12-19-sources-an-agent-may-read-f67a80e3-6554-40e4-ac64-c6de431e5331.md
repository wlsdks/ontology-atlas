---
id: f67a80e3-6554-40e4-ac64-c6de431e5331
date: 2026-12-19
---
## 2026-12-19 — Agents open only the sites a checked list allows, and research is kept with the terms of each source

**Why**: owner, 2026-12-19: a research agent inside the repository, on sources that raise no copyright or other issue, so that what it brings back can be used. Copyright leaves ideas free; the risk is automated reading that a site's terms forbid (`docs/research/2026-12-19-what-a-research-agent-may-read.md`).
**Prior**: extends the one-role-per-agent and no-notes rules (`docs/engineering/agent-effort.md`, `AGENTS.md`); `docs/research/` joins `docs/specs/` as a home for findings. Narrows "never delegate to verify your own work" by one case.
**Decision**: `scripts/data/research-sources.json` gives each site a verdict with its reason, terms and date. `block-refused-source.sh` refuses `api-only`, `person-only` and `never` sites in web fetches and fetching shell commands for every session and agent of both hosts, and holds the researcher's shell to reading commands. An unlisted site is allowed and its terms are recorded. Only the owner lets one full address through, with `ATLAS_RESEARCH_ALLOW` at the start of a session. Answers live in `docs/research/`, checked by `pnpm docs:meta`; `citation-checker` (Sonnet) compares claims with links before they are published or decide something. Refused: an allow-list of sites (most good sources are small blogs), hooks in the agent's own file (they need separate trust and cover one agent), a second researcher, agents' memory.
**Dissent**: the list is our lay reading of terms and goes stale; it costs us sources that hold the best first-hand reports. A hook reads addresses, so a script written to a file, or an address built at run time, passes. A refused word in an ordinary fetch can stop honest work.
**Falsifier**: a file in `docs/research/` that cites a page read against its terms; a session that opens a refused site without the owner's address; more than one honest command a week refused; a lawyer's opinion that reading for a person's question is allowed, or that an allowed one is not.
**Owner**: Stark
