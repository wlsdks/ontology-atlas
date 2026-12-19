---
id: f55ccb98-9148-4cc9-9c55-3c60cdbcd42a
date: 2026-12-20
---
## 2026-12-20 — A fix's commands run through Atlas's own MCP tool

**Why**: ba95a928 promised cardless checks, but neither pinned adapter
(claude-agent-acp 0.118.1, codex-acp 2.16.1) calls ACP `terminal/create`; both
run shell themselves, so each command still asked. In a probe Claude, briefed
to, called an MCP tool after `session/request_permission` naming
`mcp__<server>__<tool>`; a rejection ran nothing. Codex's route is from source
only (elicitation turned into that request), never run.
**Prior**: implements ba95a928 by another route; extends 2026-08-16 (7), which
auto-allows the injected server's tools; keeps 2026-08-09's one inventory.
**Decision**: Atlas's server gains `run_in_fix_worktree {command, cwd?}`,
listed only when the app sets `OATLAS_FIX_SCOPE` on its own server in a fix
session and strips it from every other. It runs in the `fix-sandbox` crate
the app's terminal uses: no network, writes only in the fix's folders, branch
and own object store, push/pull/merge/remote/fetch and `gh` refused. Its
output reaches the provider without a card, so home reads are an allowlist:
toolchains, package stores and Git settings. The client allows that tool in
that session alone without a card; "Ask before every write" still asks.
**Dissent**: the server, which ran only `git`, now runs agent commands; a
sandbox profile bug there reaches the disk unasked.
**Falsifier**: a session without a fix that lists or runs the tool; a cardless
run under "Ask before every write"; a write outside the fix, a remote reach
or a read of another home file from the tool.
**Owner**: the repository owner, through the coordinator's brief, 2026-12-20.
