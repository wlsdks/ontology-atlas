---
id: ef19b0eb-4f0b-432d-b371-74baf626a9a4
date: 2026-11-29
---
## 2026-11-29 — The CLI is deleted, `init` with it; the app's starter is the one way to begin

**Why**: owner decision, 2026-11-29. There is no npm package, so `init` ran only as `node <checkout>/cli init` from a source checkout, which a user of the app never has. The app already does the same job: its first run writes the starter vault and agent guides, and `src-tauri/src/agent_setup.rs` points agents at the bundled MCP server. Keeping `cli/` cost a lockfile, an audit lane, a CI install step in three jobs, a dead-code scope, two smokes and a second copy of every starter file.
**Prior**: overturns the "Keep `init`" clause of 2026-11-22 "The old command is deleted and no terminal brief is built" (87de58d1); the rest of that record stands. 2026-07-27 (npm publish plan dropped) and 2026-09-11 (prepared, not published) stand.
**Decision**: delete `cli/`, `pnpm test:cli`, `smoke:onboarding`, `smoke:memory-loop` and every lane, list and document that named them. The starter templates move to `templates/starter-vault/{en,ko}/`, and `ontology-starter.ts` imports them as raw text, so the files on disk are the only copy. The `init`-only `.gitignore` and wiki template files go; the app writes `wiki/_template.md` from `WIKI_PAGE_TEMPLATE`.
**Dissent**: a scriptable vault setup helps CI and people who never open the app, and the app's starter needs a window.
**Falsifier**: someone asks for a scriptable, headless vault setup; then it gets its own spec, built on the MCP server rather than a second package.
**Owner**: jinan (owner decision, 2026-11-29)
