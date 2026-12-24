---
uid: ed53271b-4aa5-474d-ba2b-fb545f5c061e
slug: capabilities/map-start
kind: capability
title: Starting a map
display_en: Starting a map
display_ko: 지도 시작하기
domain: domains/human-workbench
elements: []
path: src/features/first-run-starter/ui/FirstRunStarterModule.tsx
created_by: "agent:claude-code"
dependencies: [capabilities/in-app-coding-agent, capabilities/vault-folder-session]
relation_notes: { capabilities/in-app-coding-agent: "Building from code ends by handing the request to the agent conversation, which reads the code and writes the map.", capabilities/vault-folder-session: "Each way in ends by opening a folder through the folder session, which also remembers it." }
---

Gives a person with no folder open a first way in: from their code, for a customer's organization, from scratch, or a folder they have.

From code, the map goes to `atlas/` inside the project. Nothing is created until the person confirms a screen that shows that path; a map already there is reused, and the request to build is then handed to the agent conversation (`src/features/first-run-starter/model/use-build-from-code.ts:L88-L111`).

## Includes
- The first screen with recent folders and the four ways in.
- Creating a folder from a starter in the person's language.

## Excludes
- Reading the code: the person's agent does, by `capabilities/construction-guidance`.
- Remembering and switching folders: `capabilities/vault-folder-session`.

## Uncertainty
- What each starter folder holds was not read for this node.
- Without an agent this path ends at a request nobody answers; what a person gets then is open.