---
uid: 7a4d1bd8-9496-4b98-93ae-2ede8e623048
slug: elements/vault-source-import
kind: element
title: Vault source import
display_en: Vault source import
display_ko: 온톨로지 폴더로 원본 가져오기
domain: domains/human-workbench
path: src/features/library/lib/sources/add-sources.ts
created_by: "agent:claude-code"
---

Brings raw source documents into the open folder so later pages have originals to cite, with one action in the desktop app.

## Includes
- Choosing files and copying them into the folder's sources directory.
- Bringing the documents of another notes folder, such as an Obsidian vault, where a copy brought before is replaced by the newer one (`fromNoteVault`).
- A result for the copy: what was copied, what was already the same, what was skipped and what failed; a large copy asks first and can be stopped.

## Excludes
- Converting or parsing what it imports; the files arrive as they are.
- Producing any page from them.
- Changing the notes folder it copies from.

## Uncertainty
- Read from `src/features/library/lib/sources/add-sources.ts` and the desktop file bridge on 2026-12-24; it was not run against the installed app for this revision.
