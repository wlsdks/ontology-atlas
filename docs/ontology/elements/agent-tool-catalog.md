---
uid: 7cbf6b58-75b0-45d2-80f6-7f8d495ec09d
slug: elements/agent-tool-catalog
kind: element
title: Vault agent tool catalog
display_en: Vault agent tool catalog
display_ko: 온톨로지 에이전트 도구 목록
domain: domains/agent-access
path: src-tauri/crates/vault-agent/src/llm/agent_turn/server_tools.rs
created_by: "agent:claude-code"
---

The tools the app hands its own API-key agent: the bundled MCP server's construction profile plus `get_constellation`, so the agent and the server cannot describe different abilities.

A tool off that list, or a folder that is not a granted vault, is refused before any server process starts (`src-tauri/crates/vault-agent/src/vault_agent_tools.rs:L607-L630`).

## Includes
- The app's allowlist and its one server per conversation, with a cleared environment and replies cut at 6,000 characters, or at 55,152 when one carries a `revision`; a reply still cut loses its revisions.
- The app's turn, which lists these tools to the model and calls them for it (`src-tauri/crates/vault-agent/src/llm/agent_turn/server_tools.rs`); the page only answers each gate and applies a held write by its id.
- The remembered replies the sent log names.

## Excludes
- Whether a write needs a card; the ACP chat's write rule decides.
- Delete, merge and rename.

## Uncertainty
- Tested with a stand-in server; the installed app with the real one was not run here.