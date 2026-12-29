---
uid: 6d930d57-1c9e-4343-a64d-3ec84f670d94
slug: elements/mcp-initialize-instructions
kind: element
title: MCP initialize instructions
display_en: MCP initialize instructions
display_ko: MCP 초기화 안내문
domain: domains/agent-access
path: src-tauri/crates/mcp-server/surface/instructions.txt
created_by: "agent:claude-code"
---

Composes the guidance an agent receives the moment it connects, ordered so that a host which keeps only the first part still gets the identity line, the ticket rule and the construction card.

## Includes
- The ordered sections: the identity line, the line that says when to write a ticket, mark its points and close it, the construction card and the pointer to `connection_info({guide})`. They carry no tool inventory; `tools/list` is the inventory.
- The design that anything a truncating host drops stays reachable through the guide topics.

## Excludes
- The per-tool descriptions, which are delivered whole and separately.
- Enforcing that a host reads any of it.

## Uncertainty
- The JavaScript module's header recorded a live session where these instructions were cut mid-sentence at roughly 2,048 characters. The Rust server sends `src-tauri/crates/mcp-server/surface/instructions.txt` as written (2,046 characters on 2026-12-29), and a unit test in `src-tauri/crates/mcp-server/src/surface.rs` holds it to 2,048 characters with the card and the guide pointer and without an inventory. Whether every host keeps all of it was not tested.