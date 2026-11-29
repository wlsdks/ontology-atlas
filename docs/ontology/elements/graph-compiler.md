---
uid: b0cea195-ef7e-4f05-ba2c-ed919941c869
slug: elements/graph-compiler
kind: element
title: Graph compiler
display_en: Graph compiler
display_ko: 그래프 컴파일러
domain: domains/meaning-layer
path: src-tauri/crates/ontology-graph/src/graph_compiler.rs
created_by: "agent:claude-code"
dependencies: [elements/relation-reference-normalizer, elements/vault-kind-schema]
relation_notes: { elements/vault-kind-schema: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/ontology-graph/src/graph_compiler.rs imports `is_node_uid` and `GRAPH_ARRAY_KEYS` from `vault_document::schema`.", elements/relation-reference-normalizer: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/ontology-graph/src/graph_compiler.rs imports `neighbor_refs`, `normalized_refs` and `relation_note_for` from `vault_document` (src-tauri/crates/vault-document/src/relations.rs)." }
---

Turns the loaded documents into one graph artifact of nodes, edges and aliases, and stamps it with a hash that changes exactly when the graph does.

## Includes
- Resolving each declared reference to a node, an external path, or nothing, and reporting which.
- A summary mode that returns counts without the arrays, so a large vault can be sized cheaply.
- The stable graph hash other parts compare against to notice change.

## Excludes
- Answering questions about the compiled graph; traversal is the engine's role.
- Reading files from disk.

## Uncertainty
- Read from the module header of `src-tauri/crates/ontology-graph/src/graph_compiler.rs` on 2026-11-29; the graph hash is in `graph_hash.rs` and the summary answer in `compile_answer.rs` beside it, read by name only. Whether older compiled artifacts are still readable was not checked.