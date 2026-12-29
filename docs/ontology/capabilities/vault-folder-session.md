---
uid: 92925ef6-26b9-4b93-8001-5e6298cc90b8
slug: capabilities/vault-folder-session
kind: capability
title: Vault folder session
display_en: Opening and switching folders
display_ko: 폴더 열기와 바꾸기
domain: domains/human-workbench
elements: [elements/recent-vault-reachability]
path: src/features/vault-switch/ui/RecentVaultList.tsx
created_by: "agent:claude-code"
relation_notes: { elements/recent-vault-reachability: "You asked me to turn imports I actually witnessed into dependencies: the vault-switch barrel records that this hook is used by RecentVaultList, the list this capability shows." }
dependencies: [elements/recent-vault-reachability]
---

Chooses which local folder is the open vault, remembers the folders a person has used, and lets them move between those folders without losing where they were.

## Includes
- The folder chooser, the list of known folders with their contents and last use, and the switcher in the rail.
- Resuming the one known folder on launch; with two or more known, the launch stops at the chooser and opens none of them, unless the person set it to always reopen or always ask.
- Counting the projects that were chosen together in one picked folder as one known folder, with one row; it opens at the project that was in front last (`src/entities/vault-session/`, `rowsByChoice`).
- While that chooser waits untouched, reading in the background, one at a time, the listed folders that have no map picture yet, so each row can show its own map; a key other than a pointing one, a press outside the list or a folder opening stops it (`src/features/vault-switch/`, `useIdleFolderPictures`).
- Folders that can no longer be found gathered into one quiet line at the end of the known-folder list, where they are reviewed and forgotten only when the person presses it, while live folders stay first.

## Excludes
- Interpreting what is inside the folder once it is open.
- Syncing or copying a folder anywhere; the folder stays on the person's disk.

## Uncertainty
- Read from `src/features/vault-switch/` and `src/entities/local-fs-handle/` by layout plus the capability table in `docs/FEATURES.md`. A remembered folder is kept with its absolute path, which the launch chooser probes; the website keeps no folder record, and a record left by the old browser workbench is deleted at the next visit. Neither was exercised in the installed app for this revision.
- The background read was read in its hook on 2026-12-24, not watched running.
