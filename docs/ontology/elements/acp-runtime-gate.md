---
uid: 22d66bf9-3d67-4e1e-8d4c-69fca0a2bdfd
slug: elements/acp-runtime-gate
kind: element
title: ACP runtime gate
display_en: ACP runtime gate
display_ko: ACP 런타임 게이트
domain: domains/agent-access
path: src/features/acp-session/model/runtime-wiring/runtime-gate.ts
created_by: "agent:claude-code"
---

Says which agent has a talk in the app, and whether the program's own settings, as Atlas starts it, ask before each call of the vault's server. Where they do not, the server keeps its own question.

## Includes
- One place that every screen asks whether it can offer a chat with an agent.
- Which program carries a person's connectors, since their tools must ask before they run.

## Excludes
- Replacing the server-side write checkpoint, which holds regardless of what a runtime honours.

## Uncertainty
- Read from the module and the table of agent programs it filters (`src/shared/contract/agent-programs.ts`) on 2026-12-27: Claude Code asks by its settings, Codex does not. Neither program was exercised here, so that each still asks so is not shown.