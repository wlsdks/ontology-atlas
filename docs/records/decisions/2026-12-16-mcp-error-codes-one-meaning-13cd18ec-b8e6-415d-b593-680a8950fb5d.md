---
id: 13cd18ec-b8e6-415d-b593-680a8950fb5d
date: 2026-12-16
---
## 2026-12-16 — MCP error codes get one meaning each in 2.16, with no legacy alias

**Why**: `conflict` names a stale `patches` row, a taken name, identical slugs, an existing backup and a moved absorbed file; `tool_error` names a file changed at commit, read-only mode and argument mistakes. The revision guard (docs/specs/2026-12-16-mcp-write-revision.md) needs `guard_required` and `too_large`. `error.rs` promises "an existing one keeps its meaning", which forbids moving a situation to another code.
**Prior**: amends that `ErrorCode` comment in `src-tauri/crates/mcp-server/src/error.rs` and the kept `errorCode` set of docs/records/decisions/2026-11-28-mcp-lean-shapes-2ff2e021-7d78-4278-929c-aa17ac038b7d.md. Drops the spec draft's `legacyErrorCode` field.
**Decision**: in 2.16.0 each failure meaning has one code, per the spec's code table. Added: `guard_required`, `already_exists`, `too_large`, `read_only`; `conflict` is no longer sent; the other codes keep their names. No answer carries `legacyErrorCode` or another alias: no skill, prompt or app code branches on an `errorCode` (grep, 2026-12-16), and the model reads the message. The comment becomes: a code may be added; a situation moves to another code only in a minor release whose `mcp/CHANGELOG.md` entry lists the move.
**Dissent**: a caller outside the repository that branches on `conflict` or `tool_error` breaks silently. Not adopted: none is known, and an alias doubles every refusal's code for every reader.
**Falsifier**: after 2.16.0 a caller is found that branched on a moved code.
**Owner**: Ontology Atlas maintainers.
