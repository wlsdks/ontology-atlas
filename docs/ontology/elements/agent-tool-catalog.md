---
uid: 7cbf6b58-75b0-45d2-80f6-7f8d495ec09d
slug: elements/agent-tool-catalog
kind: element
title: Vault agent tool catalog
display_en: Vault agent tool catalog
display_ko: 온톨로지 에이전트 도구 목록
domain: domains/agent-access
path: src/shared/lib/llm-connection/tauri-vault-agent-tools.ts
created_by: "agent:claude-code"
---

The tools the app hands its own API-key agent: the bundled MCP server's construction profile plus `get_constellation`, so the agent and the server cannot describe different abilities.

A tool off that list, or a folder that is not a granted vault, is refused before any server process starts (`src-tauri/src/vault_agent_tools.rs:L391-L420`).

## Includes
- The app's allowlist and its one server per conversation, with a cleared environment and replies cut at 6,000 characters.
- The WebView client that lists and calls these tools.
- The remembered replies the sent log names.

## Excludes
- Whether a write needs a card; the ACP chat's write rule decides.
- Delete, merge and rename.

## Uncertainty
- Tested with a stand-in server; the installed app with the real one was not run here.