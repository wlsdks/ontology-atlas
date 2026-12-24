---
uid: 7e9aea5b-2aae-4f0e-a652-5c8def388cf7
slug: elements/wiki-page-write-judge
kind: element
title: Wiki page write judge
display_en: Wiki page write judge
display_ko: 위키 페이지 쓰기 심사
domain: domains/human-workbench
path: src-tauri/crates/wiki-pages/src/page_write.rs
created_by: "agent:claude-code"
---

Judges a proposed wiki page against the page contract on the text the write would leave, before a person or the app allows it.

What a failing verdict does depends on who asked: the permission card of a Library turn lists the problems and Allow still saves the page as it is, while a scheduled round and the automatic allow use the verdict to decide.

## Includes
- The verdict on a whole new text or on the page with one passage replaced, and no verdict rather than a wrong one for anything else (`src-tauri/crates/wiki-pages/src/page_write.rs`).
- Reading from the folder only what the page needs: its sources when it cites one, its concepts when it names one.

## Excludes
- Fixing the page.
- Judging pages already on disk, which the lint pass handles.

## Uncertainty
- The callers were read on 2026-12-24 (`src/views/library/model/turns/use-page-write-verdict.ts`, `src/views/library/lib/turns/library-auto-decision.ts`, `src/views/library/lib/rounds/use-rounds-runner.ts`); no failing page was written in the running app.
