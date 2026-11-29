---
id: babe4baa-2795-481d-9a72-4ad6c340ab6e
date: 2026-11-29
---
## 2026-11-29 — The API-key agent calls the bundled MCP server

**Why**: a person with only an API key or a local model must build and keep the map. The panel ran a vault-only TypeScript copy of the server's tools (about 1,550 lines) that drifted, could not read code and could only propose.
**Prior**: overturns 2026-10-04 "Bounded native local source construction" (Build from code and its proposal card). Shares the write rule of 2026-11-29 "Agent writes apply without a card".
**Decision**: `src-tauri/src/vault_agent_tools.rs` runs the bundled server per conversation for a granted vault, with only the vault and profile in a cleared environment, killed on vault change, Clear or window close. It answers only `tools/call` for the construction profile plus `get_constellation`, cutting replies at 6,000 characters. A write applies at once under `atlasWriteAppliesWithoutCard` with the turn's undo copy and Ask before every write off; else a card shows the server's `confirm: false` preview or the exact arguments. Every remembered reply found in a request body is logged as `toolReplies` (tool, characters, SHA-256), whatever the WebView declared. The web build stays locked.
**Dissent**: code text and absolute paths now leave with a cloud key; the log keeps a hash, not the text. The server does not enforce the old ban on editing `## Competency answers`.
**Falsifier**: a tool reply sent to the provider that the audit log lacks, or a call outside the allowlist that reaches the child.
**Owner**: Stark
