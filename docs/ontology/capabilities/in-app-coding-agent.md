---
uid: 229d9d5e-a6ee-4672-9a5f-df68e30f0598
slug: capabilities/in-app-coding-agent
kind: capability
title: In-app coding agent session
display_en: In-app coding agent session
display_ko: 앱 내 코딩 에이전트 세션
domain: domains/agent-access
elements: [elements/acp-permission-scope, elements/acp-runtime-gate, elements/acp-tool-policy, elements/acp-vault-mcp-wiring]
path: src/features/acp-session/model/use-acp-session.ts
created_by: "agent:claude-code"
relation_notes: { elements/acp-vault-mcp-wiring: You asked for element nodes named by role under the capability that uses them; attaching the vault without a config file is this role., elements/acp-permission-scope: You asked for element nodes named by role under the capability that uses them; reading what an always-allow really covers is this role., elements/acp-tool-policy: You asked for element nodes named by role under the capability that uses them; classifying a tool name as read or write is this role., elements/acp-runtime-gate: You asked for element nodes named by role under the capability that uses them; raising the gate by whichever method a runtime honours is this role., capabilities/mcp-tool-server: "The session hands the agent this server without a config file: `vaultMcpServers` in src/features/acp-session/model/runtime-wiring/vault-mcp-server.ts builds the entry and takes its command and args from the `McpServerLaunch` that src/shared/config/mcp/mcp-server-launch.ts defines. What that server advertises is its embedded surface, and tests/contract/agent-chat/tool-label-inventory.contract.test.ts reads it through `advertisedToolNames` (tests/contract/server-session/tool-surface.ts, which opens src-tauri/crates/mcp-server/surface/) so the session transcript has a word for every tool it serves." }
dependencies: [capabilities/mcp-tool-server]
---

Runs an external coding agent inside the app over a shared agent protocol, with the person's vault already attached. In a turn the person started, a Markdown write inside that vault applies at once while the app can undo the turn; every other write waits at a permission card, unless the person allowed that step for good. While Ask before every write is on, every write waits except by commands that the project's own agent settings let through, and an agent that goes by an allow given for good is ended; the next request starts it again, told to ask (`src-tauri/src/acp/session/kept_allows.rs`).

## Includes
- Starting, driving and stopping a session with a locally installed agent runtime.
- A first-run runtime download shown as its own stage with a moving bar, the person's opening request held and sent when the download ends.
- A working turn that says how many concepts and relations it has written so far while it builds a first map or reports a plan, and nothing of it otherwise (`src/widgets/acp-chat-panel/ui/chat-panel/composer/composer-notices.tsx:L57-L59`); after a build it offers reading a named batch of capabilities from the code as the next step.
- The vault handed in automatically as a server, the per-runtime permission gate, and the classification that decides which requests are writes.
- Capturing what the session did so it can be reviewed afterwards.

## Excludes
- Being the agent; the reasoning belongs to the runtime the person installed.
- Supplying model credentials, which that runtime owns.
- Deciding whether a proposed meaning is correct, which stays with the person.

## Uncertainty
- Read from the feature's thirty modules by name and from four of them in detail. Its main hook is roughly 1,500 lines and was not read. Its measurements of runtime behaviour date from August 2026 and were not reproduced; no session was started in this scan. This capability was raised as an open placement question at the start of this map and is recorded here because the code makes it an agent interface, not a workbench screen.
- The download and working stages were seen 2026-11-20 in Chromium with a stubbed session; a real first-run download in the installed app was not watched.
