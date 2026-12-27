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

Takes a person without an agent program to a working chat: it installs Node.js and the agent's command-line tool into the app's own folder, signs in, and removes them again.

Install runs only the plan the sheet showed: the plan is made anew inside the job and refused when its lines differ from those shown (`src-tauri/crates/agent-setup/src/install/setup/commands.rs:L181-L185`). A Node.js download whose hash is not the pinned one is refused before it is unpacked (`src-tauri/crates/agent-setup/src/install/node.rs:L340-L346`).

## Includes
- One plan of up to four steps: Node.js, the tool, its connector, and sign-in.
- Pinned versions, shown as exact commands before anything runs.
- Only Claude Code is set up from nothing.
- Removal on the Agents page (`src/features/agent-setup/`) of what an earlier Atlas installed or signed in. Since 2026-12-26 no screen starts the installation.

## Excludes
- Finding what is wrong with an agent already here: `capabilities/agent-environment-doctor`.
- Writing the Atlas server into an agent's config: `capabilities/agent-connector-setup`.
- Installing anything outside the app's folder.

## Uncertainty
- What a removal takes away and how a sign-in ends were not read for this node.