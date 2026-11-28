---
uid: 13bb6572-7409-4f7b-8b65-724c21583802
slug: elements/relation-reference-normalizer
kind: element
title: Relation reference normalizer
display_en: Relation reference normalizer
display_ko: 관계 참조 정규화기
domain: domains/meaning-layer
path: src-tauri/crates/vault-document/src/relations.rs
created_by: "agent:sync"
---

Holds the one list of frontmatter keys that become graph edges, with the alias spellings accepted for them, and reads a document's references and relation notes in the single shape every reader expects.

## Includes
- The relation keys that become edges and their accepted alias (`GRAPH_ARRAY_KEYS` in `src-tauri/crates/vault-document/src/schema.rs`, `depends_on` for `dependencies`).
- Normalizing the relation references a document declares, so the compiler sees one shape (`normalized_refs`).
- Collecting a document's neighbour references and the note stored for one relation (`neighbor_refs`, `relation_note_for`).
- Finding the documents that name a concept in a relation key before that concept has a file (`find_graph_references` in `src-tauri/crates/vault-document/src/slug_resolution.rs`).

## Excludes
- Reading or writing vault files; the vault file store owns the disk.
- Resolving a reference to a node, an external path or nothing; the graph compiler does that.

## Uncertainty
- Read on 2026-11-29 from the declarations of `src-tauri/crates/vault-document/src/relations.rs` and the places named above; how the edit side matches a stored reference is in `src-tauri/crates/vault-edit/src/relation_keys.rs`, read at its header only. Which callers depend on an alias spelling rather than the canonical key was not traced.
