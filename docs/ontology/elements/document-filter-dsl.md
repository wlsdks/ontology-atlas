---
uid: a6359e02-8d0b-4415-8b96-4b001356076c
slug: elements/document-filter-dsl
kind: element
title: Document filter expression
display_en: Document filter expression
display_ko: 문서 필터 식
domain: domains/meaning-layer
path: src-tauri/crates/vault-document/src/query_filter.rs
created_by: "agent:claude-code"
dependencies: [elements/graph-engine, elements/relation-reference-normalizer]
relation_notes: { elements/graph-engine: "The JavaScript filter module imported ontology-engine.mjs; the Rust filter lives in vault_document, which ontology_graph depends on, not the other way round. The Rust server has no such import, so this edge has no witness there yet and is kept until a person decides whether it still holds.", elements/relation-reference-normalizer: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/vault-document/src/query_filter.rs imports `GRAPH_ARRAY_KEYS` from `crate::schema`, the relation key list the normalizer reads." }
---

Parses the small filter expression that lets someone ask which documents have or lack a given field, without learning a graph query language.

## Includes
- Equality, inequality, presence of an array field, and the three boolean operators with parentheses.
- The deliberately narrow grammar behind the simpler of the two ask-the-vault surfaces, now the `filter` argument of `list_concepts`; the `query_concepts` tool that carried it is retired.

## Excludes
- Path questions and aggregation, which the graph engine answers instead.
- Any write.

## Uncertainty
- Read from the grammar comment of `src-tauri/crates/vault-document/src/query_filter.rs` and its caller `src-tauri/crates/mcp-server/src/tools/list_concepts.rs` (`QueryFilter::parse`). This file was cited as the whole of graph querying in the first pass of this map, which was wrong; how often this simpler surface is used compared with the graph engine was not measured.