---
uid: 42ddbc44-8c77-4c1d-b5aa-67ef42a873a5
slug: elements/mcp-server-runtime
kind: element
title: MCP server runtime facts
display_en: MCP server runtime facts
display_ko: MCP 서버 런타임 사실
domain: domains/agent-access
path: src-tauri/crates/mcp-server/src/runtime.rs
created_by: "agent:claude-code"
---

Holds the process-level facts every handler needs (which vault and repository roots are bound, how each was resolved, and the modes the server runs in), and stops the program before the session opens if one is wrong.

## Includes
- The resolved roots and their resolution method, which the connection check reports.
- The folder the server was started in, by which the ticket tools find the worktree an agent works in when it names none.
- The three modes: read-only, the tool profile and write consent, read once from the environment.
- The session's document cache and compiled graph belong to the session (`src-tauri/crates/mcp-server/src/protocol/mod.rs`), not here.
- Whether the start folder is the disk root, the home folder or one that holds it and nobody named a vault: the folder named for the code is then the vault, and without one the server starts and refuses every tool but `connection_info`.

## Excludes
- Changing a root later: a named root wins, else the repository is looked for once, at the start.
- Any tool behaviour.

## Uncertainty
- Read on 2026-12-28 from the header of `src-tauri/crates/mcp-server/src/runtime.rs` and `run_stdio` in `src-tauri/crates/mcp-server/src/server.rs`, which prints the reason and exits with status 1 before the session reads a line. That failure path was not exercised.