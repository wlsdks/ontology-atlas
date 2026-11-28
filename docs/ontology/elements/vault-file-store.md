---
uid: f0547056-a947-42ae-9441-753ec169dd25
slug: elements/vault-file-store
kind: element
title: Vault file store
display_en: Vault file store
display_ko: 볼트 파일 저장소
domain: domains/meaning-layer
path: src-tauri/crates/vault-document/src/document_cache.rs
created_by: "agent:claude-code"
dependencies: [capabilities/construction-guidance, elements/frontmatter-parser, elements/meaning-gap-findings, elements/relation-reference-normalizer, elements/vault-kind-schema]
relation_notes: { elements/frontmatter-parser: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/vault-document/src/document_cache.rs keeps `LoadedDocument` values, which hold the frontmatter src-tauri/crates/vault-document/src/frontmatter/mod.rs reads.", elements/vault-kind-schema: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/vault-edit/src/identity.rs imports `node_uid_issue` and `inspect_merged_uids` from `vault_document::schema`, and src-tauri/crates/vault-edit/src/node_fields.rs imports `GRAPH_ARRAY_KEYS` from it, so every write checks identity and relation keys against the schema.", elements/meaning-gap-findings: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/writes/write_aftermath.rs imports `WITNESS_TEXT_MAX_BYTES` from `meaning_findings` for the findings a write hands back.", capabilities/construction-guidance: "The JavaScript write gate imported construction-rules.mjs for its finding messages. The Rust server has no such import, so this edge has no witness there yet and is kept until a person decides whether it still holds.", elements/relation-reference-normalizer: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/vault-edit/src/relation_keys.rs folds alias spellings into the canonical relation key before a write." }
---

Walks the vault folder and performs the actual Markdown reads and writes, including the check that refuses a write whose author was looking at an older version of the file.

## Includes
- Directory walking and loading every document the rest of the system reads.
- Keeping one parsed copy of each file for the server's lifetime and re-reading only files whose path, size, modification or change time, or inode moved; a file touched within 2 s of being read has its bytes compared again, and a write's fresh read that disagrees with the kept copy discards it.
- Writing a node back to disk, and refusing the write when the file changed underneath the writer.
- Handing prose findings back with the write itself, including a newly declared dependency that no file witnesses and a starter example still present once the vault has a real map.
- Moving a referrer's entry into the list for a node's new kind when the node changes kind, and reporting the entries it could not move.

## Excludes
- Asking a person whether a write should happen; that question belongs to the consent checkpoint.
- Interpreting what a document means.

## Uncertainty
- `path:` names `src-tauri/crates/vault-document/src/document_cache.rs`, the read half every dependent goes through. The new file texts (`src-tauri/crates/vault-edit/src/document_edit.rs`), the atomic and all-or-nothing writes (`src-tauri/crates/confined-files/src/atomic_write.rs`, `write_plan.rs`), the findings a write hands back (`src-tauri/crates/mcp-server/src/tools/writes/write_aftermath.rs`) and the kind-change rewriter (`src-tauri/crates/vault-edit/src/backlink_rewrite.rs`) are not drift-checked through this node. They were read at their headers on 2026-11-29, so this role sentence may still understate what else they carry.
- Read tools trust the kept copy's stamp: an edit that restores size, modification time, change time and inode (or, on FAT-family volumes, which have no change time, size and modification time) stays unseen by them until a write reads that file. Write tools trust no stamp and compare bytes, so no write decides from such a copy.
- Whether this role should become several elements, one per crate (`vault-document`, `vault-edit`, `confined-files`), was not decided.
