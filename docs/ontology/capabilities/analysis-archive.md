---
uid: 570c1f4e-32da-4d4f-a636-3064b2c84233
slug: capabilities/analysis-archive
kind: capability
title: Analysis archive
display_en: Analysis archive
display_ko: 분석 기록 보관소
domain: domains/code-evidence
elements: []
path: src-tauri/crates/mcp-server/src/analysis_records/analysis_archive.rs
created_by: "agent:claude-code"
---

Keeps every analysis and inspection run as a dated immutable record that can be listed and re-read later, so a past reading of the code survives the session that produced it.

## Includes
- Listing past runs and reading one exact record by its identifier, with paging.
- Retained raw answers, request scope and stated uncertainty, joined to the review that judged them.

## Excludes
- Treating a stored record as approved ontology fact or as evidence that the source is still valid today.
- Editing a record once written.

## Uncertainty
- Read in the JavaScript server from the module header, its consumer in the graph tool layer, and the archive operations that tool advertises. In the Rust server the reader is `src-tauri/crates/mcp-server/src/analysis_records/analysis_archive.rs` and its consumer is `query_ontology` (`src-tauri/crates/mcp-server/src/tools/query_ontology.rs`), seen on 2026-11-29 at their headers and imports only. No records exist in this vault yet, so nothing was listed or read back during this scan.