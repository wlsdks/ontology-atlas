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
dependencies: [elements/vault-kind-schema]
relation_notes: { elements/vault-kind-schema: "src-tauri/crates/vault-document/src/query_filter.rs imports `GRAPH_ARRAY_KEYS` and `KNOWN_KINDS` from `crate::schema`: which fields are relation arrays and which kinds exist decide what a filter expression may name." }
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