---
uid: 9ac6329c-6deb-4919-b464-5c197dd1a9fa
slug: capabilities/vault-conversation-agent
kind: capability
title: Vault conversation agent
display_en: Vault conversation agent
display_ko: 온톨로지 대화 에이전트
domain: domains/agent-access
elements: [elements/agent-proposal-applier, elements/agent-system-prompt, elements/agent-tool-catalog, elements/llm-provider-adapter]
path: src-tauri/crates/vault-agent/src/llm/agent_turn/command.rs
created_by: "agent:claude-code"
relation_notes: { elements/agent-system-prompt: You asked for element nodes named by role under the capability that uses them; the instruction Atlas gives its own agent is this role., elements/agent-proposal-applier: "You asked for element nodes named by role under the capability that uses them; Compile's wiki proposals reach disk only through this applier.", elements/llm-provider-adapter: "You asked me to turn imports I actually witnessed into dependencies: the scan shows agent-loop.ts importing provider-adapter.ts.", elements/agent-tool-catalog: "The conversation's tools come only from the app: the turn in src-tauri/crates/vault-agent/src/llm/agent_turn/ lists them to the model through server_tools.rs and sends every call through it, so without it the agent has no tools." }
dependencies: [elements/agent-tool-catalog, elements/llm-provider-adapter]
---

Atlas's own conversation over the open vault, calling a model with the person's key or a local model, and working the vault through the bundled MCP server's tools.

An in-vault Markdown write applies at once when the turn's undo copy exists and Ask before every write is off; any other write waits on one card showing the server's preview or the exact arguments (`src-tauri/crates/turn-judge/src/judge.rs:L181-L214`).

A running turn goes on when the person leaves the map; leaving or unlisting the folder, clearing the key or pressing Stop ends it.

## Includes
- The turn loop, its required citations, and the tool replies sent to the provider, each recorded in the sent log.
- A separate compile conversation for wiki pages, written by one applier.

## Excludes
- Running the person's own coding agent, which has a terminal and a talk of its own.
- Holding credentials in the web context.
- Editing code.

## Uncertainty
- Unit and bridge tests cover the write rule and the audit; a real provider in the installed app was not run here.