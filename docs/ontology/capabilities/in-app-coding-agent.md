---
uid: 229d9d5e-a6ee-4672-9a5f-df68e30f0598
slug: capabilities/in-app-coding-agent
kind: capability
title: In-app coding agent session
display_en: In-app coding agent session
display_ko: 앱 내 코딩 에이전트 세션
domain: domains/agent-access
elements: [elements/acp-runtime-gate, elements/acp-tool-policy, elements/acp-vault-mcp-wiring]
path: src/features/agent-talk/model/talk/use-talk-session.ts
created_by: "agent:claude-code"
relation_notes: { elements/acp-vault-mcp-wiring: You asked for element nodes named by role under the capability that uses them; attaching the vault without a config file is this role., elements/acp-tool-policy: You asked for element nodes named by role under the capability that uses them; classifying a tool name as read or write is this role., elements/acp-runtime-gate: You asked for element nodes named by role under the capability that uses them; knowing which program asks by its own settings is this role., capabilities/mcp-tool-server: "The session hands the agent this server without a config file: `vaultMcpServers` in src/features/agent-talk/model/runtime-wiring/vault-mcp-server.ts builds the entry and takes its command and args from the `McpServerLaunch` that src/shared/config/mcp/mcp-server-launch.ts defines. What that server advertises is its embedded surface, and tests/contract/agent-chat/tool-label-inventory.contract.test.ts reads it through `advertisedToolNames` (tests/contract/server-session/tool-surface.ts, which opens src-tauri/crates/mcp-server/surface/) so the session transcript has a word for every tool it serves." }
dependencies: [capabilities/mcp-tool-server]
---

Runs the person's own Claude Code or Codex in a terminal of the app, with their settings and sign-in, and draws what it says as a conversation beside the map. The person's vault is already attached. What it may write follows their own settings of that program, or asks before each write while a request or Ask before every write says so; Rust holds the program to that limit. A question the program asks in its terminal can be answered in the conversation or in the terminal, and the first answer counts.

## Includes
- Opening, driving and stopping a talk, and going on with an earlier one of the same folder.
- Offering the models that the Codex account has, and starting Codex with the one it takes by itself where the account lacks the one its settings name (`src-tauri/crates/agent-programs/src/codex/offered.rs`).
- Choosing the agent, its model and how long that model thinks in one sheet beside Send, for this conversation alone (`src/features/agent-talk/ui/AnswererChoice.tsx`).
- Opening a new conversation of Claude Code with the account that new tasks of the project open with, and keeping that account for as long as the conversation goes on (`src-tauri/src/compositions/task_asks/operations/talk_open.rs`).
- Running a command of the program that the person sends, with its terminal brought forward to show the menu or the result (`src-tauri/crates/terminal-host/src/talk/desk/typing.rs`).
- A working turn that says how many concepts and relations it has written so far while it builds a first map or reports a plan, and nothing of it otherwise (`src/widgets/agent-talk-panel/ui/chat-panel/composer/composer-notices.tsx`); after a build it offers reading a named batch of capabilities from the code as the next step.
- The vault handed in automatically as a server, and the classification that decides which requests are writes.
- Capturing what the talk did so it can be reviewed afterwards.

## Excludes
- Any program but Claude Code and Codex, which keep their connection to the vault and have no talk here.
- Holding Codex to the rules of one screen: a Library request asks for Claude Code instead.
- Being the agent; the reasoning belongs to the runtime the person installed.
- Supplying model credentials, which that runtime owns.
- Deciding whether a proposed meaning is correct, which stays with the person.

## Uncertainty
- Read in the code on 2026-12-27 and run against a stand-in for the program; no real Claude Code or Codex was started for this reading.
