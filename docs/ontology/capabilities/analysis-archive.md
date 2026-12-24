---
uid: 570c1f4e-32da-4d4f-a636-3064b2c84233
slug: capabilities/analysis-archive
kind: capability
title: Analysis archive
display_en: Analysis archive
display_ko: 분석 기록 보관소
domain: domains/code-evidence
elements: []
path: src-tauri/crates/analysis-archive-format/src/analysis_archive.rs
created_by: "agent:claude-code"
---

Keeps a meaning analysis asked from the map as a dated, immutable record in the vault that can be read again by its identifier, so a past reading survives the session that produced it.

## Includes
- Saving a meaning turn of the map's agent panel, with its raw answer, request scope and stated uncertainty; a save that failed can be retried or exported.
- Reading one exact record by its identifier through `query_ontology`'s `analysis_record`, from the record file alone, so a vault whose graph does not compile still answers (`src-tauri/crates/mcp-server/src/tools/query_ontology.rs:L303-L315`).

## Excludes
- Listing past records, and capturing architecture inspections: neither is offered today.
- Treating a stored record as approved ontology fact or as evidence that the source is still valid today.
- Editing a record once written.

## Uncertainty
- The record format still describes a review that judges a run; on 2026-12-24 no screen was found that writes or shows one. No record exists in this vault, so nothing was read back.
- The Rust reader is `src-tauri/crates/analysis-archive-format/src/analysis_archive.rs`; since 2026-12-24 both `query_ontology` and the app's own read of the newest answers use it.
