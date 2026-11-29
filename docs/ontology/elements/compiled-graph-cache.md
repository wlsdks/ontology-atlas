---
uid: 1e1fcec4-88d6-46fe-ba74-8e2f0d2ea0ca
slug: elements/compiled-graph-cache
kind: element
title: Compiled graph cache
display_en: Compiled graph cache
display_ko: 컴파일 그래프 캐시
domain: domains/meaning-layer
path: src-tauri/crates/mcp-server/src/tools/compiled_graph.rs
created_by: "agent:claude-code"
---

Reuses an already-compiled graph across several calls in one session, but only while no vault file has been added, removed or changed since it was compiled.

## Includes
- One compiled graph per session, used again while every document it was compiled from is still the very read the session's document cache holds; a file that changed, appeared or went away gives the next call a new compile.

## Excludes
- Deciding whether a file changed; the vault file store owns that.
- Becoming a source of truth; the files on disk stay authoritative and a changed file moves the version.
- Persisting between processes.

## Uncertainty
- Read in full on 2026-11-29 (`src-tauri/crates/mcp-server/src/tools/compiled_graph.rs`, 73 lines). The session holds it (`src-tauri/crates/mcp-server/src/protocol/mod.rs`), and `compile_ontology`, `query_ontology`, `infer_imports`, `finalize_project_meaning` and the write aftermath read through it. It keeps no hit or miss count, so reuse is not observable from outside.
