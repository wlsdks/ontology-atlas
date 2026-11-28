---
uid: df40993a-ed25-4f1d-968a-a621c1c32c93
slug: capabilities/construction-guidance
kind: capability
title: Construction guidance
display_en: Construction guidance
display_ko: 구축 지침
domain: domains/meaning-layer
elements: []
path: src-tauri/crates/mcp-server/surface/guides.json
created_by: "agent:claude-code"
---

Tells a person or an agent how to build this graph well, from one written source the server repeats on every channel it has: the construction card in its opening instructions and the long-form guide topics `connection_info` returns.

## Includes
- The construction card, the long-form topics behind it, and the procedure for deciding whether a new child is a real concept or a duplicate.
- Guidance an agent can ask for at any time through `connection_info({guide})`, not only in documentation.

## Excludes
- Enforcing the guidance; the rules shape warnings and never block a write.
- The wording of the findings a write or a validation hands back. Since the server moved to Rust, each repair sentence sits beside the check that raises it (`src-tauri/crates/meaning-findings/src/remedies.rs` for an unwitnessed dependency and a starter example, `src-tauri/crates/mcp-server/src/tools/writes/referrer_rewrites.rs` for an entry a kind change could not move), not in this guidance.
- Rules about the format of a file, which the schema owns.

## Uncertainty
- Read on 2026-11-29: `src-tauri/crates/mcp-server/surface/guides.json` holds the card, the topic names and each topic's text; `src-tauri/crates/mcp-server/surface/instructions.txt` repeats the card in the opening instructions; `src-tauri/crates/mcp-server/src/tools/connection_info.rs` embeds the guides. The header of `src-tauri/crates/mcp-server/src/surface.rs` says these files began as the JavaScript registry's output and are now edited by hand, and `pnpm docs:surface:check` is red when the documents stop matching them.
- The topic texts were not read end to end, and whether following them measurably improves a vault is not a claim the repository makes.
