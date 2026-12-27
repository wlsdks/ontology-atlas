---
uid: c1c2e918-c6df-4085-a059-e59b50d12bb8
slug: capabilities/agent-program-setup
kind: capability
title: Agent program setup
display_en: Agent program setup
display_ko: 에이전트 프로그램 설치
domain: domains/agent-access
elements: []
path: src-tauri/crates/agent-setup/src/install/setup.rs
created_by: "agent:claude-code"
---

Finds the agent programs of the computer, installs one with Node.js into the app's own folder, and takes away what an earlier Atlas installed or signed in.

A sign-in Atlas once copied is removed and the chats beside it stay. A Node.js download whose hash is not the pinned one is refused before it is unpacked (`src-tauri/crates/agent-setup/src/install/node.rs:L294-L302`).

## Includes
- Pinned versions, shown as exact commands before anything runs.
- Removal on the Agents page (`src/features/agent-setup/`).

## Excludes
- Signing in, and starting a chat: the person's own program does both, in a terminal.
- Writing the Atlas server into an agent's config: `capabilities/agent-connector-setup`.
- Installing anything outside the app's folder.

## Uncertainty
- What a removal takes away and how a sign-in ends were not read for this node.