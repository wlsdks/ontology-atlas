---
uid: 6b4ff35f-4167-4928-ab64-f5e97457e416
slug: elements/vault-kind-schema
kind: element
title: Vault kind schema
display_en: Vault kind schema
display_ko: 온톨로지 종류 스키마
domain: domains/meaning-layer
path: src-tauri/crates/vault-document/src/schema.rs
created_by: "agent:claude-code"
---

Declares, once, what frontmatter each node kind must carry, which folder its slug lives under, and how a new node's permanent identity is minted.

## Includes
- The per-kind required and expected fields every writer follows, whether the write came from an agent or the app.
- The folder each kind belongs in, and the default body a new node starts from.
- Minting the immutable node identity that survives a rename.
- Which kinds keep which kind-named lists (`containment_key_for` in `src-tauri/crates/vault-edit/src/backlink_rewrite.rs`: a project keeps domains; a project or domain keeps capabilities; a project, domain or capability keeps elements), and what a removal leaves when it empties a relation list (`key_patch` in `src-tauri/crates/vault-edit/src/relation_keys.rs`: the key goes, except a list the kind always carries, which returns to `[]`).

## Excludes
- Deciding whether a node that satisfies the schema is a good or true concept.
- Enforcing itself; the write paths call it, it does not intercept them.

## Uncertainty
- Since the server moved to Rust this role is spread: kinds, folders, expected fields and identity shape in `src-tauri/crates/vault-document/src/schema.rs`; minting in `src-tauri/crates/vault-edit/src/identity.rs`; the lists a new node starts with in `src-tauri/crates/vault-edit/src/new_node.rs`; the default body in `src-tauri/crates/vault-document/src/starter_body.rs`. Read on 2026-11-29 at headers and the two functions named above.
- The app copy in `src/shared/lib/vault-document/containment-keys.ts` is held by `tests/contract/vault-format/vault-schema.contract.test.ts` to `tests/fixtures/containment-golden.json`, the JavaScript schema's recorded answers; whether the Rust functions are held to the same golden was not traced.
