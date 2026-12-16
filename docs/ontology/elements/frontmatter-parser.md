---
uid: d96a7100-9ba3-44fc-84b4-5211a891e6bf
slug: elements/frontmatter-parser
kind: element
title: Frontmatter parser
display_en: Frontmatter parser
display_ko: 프론트매터 파서
domain: domains/meaning-layer
path: src-tauri/crates/vault-document/src/frontmatter/mod.rs
created_by: "agent:claude-code"
---

Turns the block at the top of a Markdown file into keys and values, and knows which of those keys are graph edges rather than free metadata.

## Includes
- Scalars, inline lists, inline objects, block lists and block objects, without a YAML library.
- One rule for which lines are keys, shared by the reader, both editors, and the git, membership and rewrite scanners (`src-tauri/crates/vault-document/src/frontmatter/margin.rs`): a top-level key starts at the frontmatter's margin, the left margin or the first key's column when every key is indented, as YAML reads a root mapping (js-yaml, which gray-matter uses, and the `yaml` package agree). A line indented past the key above it belongs to that key's value, a block list item's fields included, and is never a key of its own; under a key that has its value on its line, it is reported as not read.
- A fixed set of keys treated as graph arrays, so a scalar written at one of them is caught rather than silently dropped later.
- Keeping where every part of the file sits in its bytes, so an edit (`src-tauri/crates/vault-edit/src/document_edit.rs`) changes only the lines it means to and leaves every other byte as it was.

## Excludes
- Judging whether the parsed values form a valid node; that verdict belongs to validation.
- Reading or writing the file on disk.

## Uncertainty
- Read from the header of the server's reader (`src-tauri/crates/vault-document/src/frontmatter/mod.rs`); the graph-array key list now sits in `src-tauri/crates/vault-document/src/schema.rs` (`GRAPH_ARRAY_KEYS`). The app keeps a separate implementation, `src/shared/lib/vault-document/parse-frontmatter.ts`, whose header and graph-key set were read on 2026-11-19. One fixture matrix, `tests/fixtures/frontmatter-cases.json`, runs through the app's parser, its codec and the scripts' parser in `tests/contract/vault-format/parse-frontmatter.contract.test.ts`, and through the Rust reader in `src-tauri/crates/vault-document/tests/frontmatter_cases.rs`; agreement rests on that matrix, not on a line-by-line comparison, and neither was run in this change.