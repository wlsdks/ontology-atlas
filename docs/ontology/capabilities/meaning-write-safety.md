---
uid: 0c07c890-9147-4052-afb4-67d6cb071a4c
slug: capabilities/meaning-write-safety
kind: capability
title: Meaning write safety
display_en: Meaning write safety
display_ko: 의미 기록 안전장치
domain: domains/meaning-layer
elements: [elements/frontmatter-parser, elements/vault-file-store, elements/vault-kind-schema]
path: src-tauri/crates/mcp-server/src/write_checkpoint.rs
created_by: "agent:claude-code"
relation_notes: { elements/vault-file-store: You asked for element nodes named by role under the capability that uses them; the store performs the write and holds the stale-overwrite check., elements/vault-kind-schema: You asked for element nodes named by role under the capability that uses them; the schema declares what a valid write has to carry., elements/frontmatter-parser: You asked for element nodes named by role under the capability that uses them; a safe rewrite has to read the existing file first. }
---

Lets a change land in the vault files without silently erasing a concurrent edit, and asks the person for consent before a write takes effect.

## Includes
- The revision guard: a write that replaces text names the revision of the bytes its author read (`expected_revision`), and is refused when the file holds others or when none was sent. Text is a body, a key's value, a relation's note or the project's answers. The older `expected_mtime` still works.
- The consent checkpoint an agent's write waits at when `OATLAS_WRITE_CONSENT` is on, answered allow or reject; with no way to ask, or no yes, nothing is written.
- One write lock per session, so two approved writes to one concept run one after the other.

## Excludes
- Deciding whether the proposed change is correct; that judgment belongs to the review surfaces.
- Version history, which Git owns.

## Uncertainty
- Read on 2026-11-29 from the module headers of `src-tauri/crates/mcp-server/src/write_checkpoint.rs` (read-only mode, then consent, then the session's write lock, then the write), `src-tauri/crates/mcp-server/src/consent/mod.rs` (the question, which fails closed) and `src-tauri/crates/mcp-server/src/tools/writes/expected_mtime.rs` (a stale `expected_mtime` is a conflict). Their implementations were not read end to end, and no concurrent write was exercised.
- On 2026-12-16 `src-tauri/crates/mcp-server/src/tools/writes/write_guard.rs` was read in full: a missing guard is refused before the consent question, and the guard is compared with the file again after it. No concurrent write was exercised.