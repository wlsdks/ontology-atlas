---
id: 5825ae65-c998-4bcb-a98d-d74d444aa386
date: 2026-12-16
---
## 2026-12-16 — connect_project_source is destructiveHint

**Why**: `connect_project_source` replaces a project's existing binding, and with `repair: true` it discards a malformed `project-sources.json` whole, other projects' bindings included (`src-tauri/crates/project-source/src/source_bindings.rs`). The MCP fix batch of 2026-12-16 holds that any write that can replace a binding is destructive; the tool's `destructiveHint: false` told hosts it could not.
**Prior**: overturns the parenthesis "`connect_project_source` is not `destructiveHint`" in docs/records/decisions/2026-11-28-mcp-trim-to-23-tools-60e8eee1-bd6d-4c37-9ebc-1888e6b0fdf0.md. Its decision to keep `disconnect_project_source` a separate tool stands: grants stay keyed by tool name.
**Decision**: `connect_project_source` advertises `destructiveHint: true`. `tools/list` now has 9 of 24 tools destructive; the dogfood walk's expected list and the package census follow. Nothing else of the tool changes: the preview without `confirm`, consent, the write log and the refusal of a malformed file without `repair` stay.
**Dissent**: the first connection of a project adds a binding and replaces nothing, and a host that asks again for every destructive call now asks for it too. Not adopted: one call can be either, and the annotation must say the worst a call can do.
**Falsifier**: `connect_project_source` can no longer replace or discard an existing binding, so no call of it removes what was there.
**Owner**: Ontology Atlas maintainers.
