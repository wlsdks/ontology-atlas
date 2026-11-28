---
uid: de104f76-4f86-4cf9-be3c-603aff15a862
slug: elements/source-remedy-map
kind: element
title: Source remedy map
display_en: Source remedy map
display_ko: 소스 수정 매핑
domain: domains/code-evidence
path: src-tauri/crates/ontology-graph/src/query/selection/meaning_readiness.rs
created_by: "agent:claude-code"
---

Maps every diagnosis the binding can return to the exact call that repairs it, so a named problem is something a person or agent can actually act on rather than just read.

## Includes
- One sentence per action name, each naming the call that repairs it (`remedy_of`).

## Excludes
- Performing the remedy.
- Inventing a remedy for an action name it does not know; that one is printed as `Next: <name>`.

## Uncertainty
- The JavaScript module mapped each action to a tool call, a terminal command, whether it could run automatically and whether it needed a person; the Rust server keeps only the sentence, in `remedy_of` (`src-tauri/crates/ontology-graph/src/query/selection/meaning_readiness.rs`, read on 2026-11-29). Several action names of `src-tauri/crates/project-source/src/source_vocabulary.rs` (`connect_source`, `repair_source_path`) have no sentence there; whether they ever reach it was not traced.