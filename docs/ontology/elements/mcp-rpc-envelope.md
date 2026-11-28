---
uid: 2f49bc45-8321-46be-9d96-afa7c22595a5
slug: elements/mcp-rpc-envelope
kind: element
title: MCP result envelope
display_en: MCP result envelope
display_ko: MCP 응답 봉투
domain: domains/agent-access
path: src-tauri/crates/mcp-server/src/answer.rs
created_by: "agent:claude-code"
dependencies: [capabilities/mcp-tool-server]
relation_notes: { capabilities/mcp-tool-server: "The JavaScript envelope imported the tool table from server/registry.mjs to shape a result; the Rust answer.rs and error.rs read no tool table. The Rust server has no such import, so this edge has no witness there yet and is kept until a person decides whether it still holds." }
---

Turns a handler's return value into the shape an agent reads, and a thrown error into a typed code with a readable message and the nearest-value hint the agent can recover from.

## Includes
- The success envelope carrying both the readable content and the structured result, written once from one JSON text (`src-tauri/crates/mcp-server/src/answer.rs`).
- Error typing, including the conflict a stale write raises, with a suggestion for a mistyped value (`src-tauri/crates/mcp-server/src/error.rs`, `suggestions.rs`): the code is chosen where the failure is made, never read back out of the message.

## Excludes
- Deciding what a tool does; it only wraps the outcome.
- The transport itself.

## Uncertainty
- Read on 2026-11-29 from the headers of `answer.rs`, `error.rs` and `suggestions.rs` under `src-tauri/crates/mcp-server/src/`. The mapping from each internal failure to each returned code was not traced.