---
uid: c9f6fc1b-8321-47ce-bd51-78b1f1c1389f
slug: capabilities/wiki-pages
kind: capability
title: Wiki pages
display_en: Wiki pages
display_ko: 위키 페이지
domain: domains/meaning-layer
elements: []
path: src-tauri/crates/wiki-pages/src/page_check.rs
created_by: "agent:claude-code"
dependencies: [elements/frontmatter-parser]
relation_notes: { elements/frontmatter-parser: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/wiki-pages/src/page_check.rs imports `Frontmatter` and `Document` from `vault_document`, so a page is parsed as the vault parses every file." }
---

A second page format in the same folder for prose that must cite its sources, with required sections in a fixed order and its own findings when a page or the folder breaks the contract.

## Includes
- The page contract: required fields, five sections in order, and a citation for every stated fact.
- Folder-level findings a single page cannot see, such as a link to a page that is not there or two pages citing one source without linking each other.

## Excludes
- The typed graph itself; a wiki page enters the graph only when it carries a kind.
- Deciding whether two pages disagree, which the repository states is a human judgement and not a code.

## Uncertainty
- Read from the crate README (`src-tauri/crates/wiki-pages/README.md`), which names `docs/ONTOLOGY-ATLAS-SPEC.md` §11 as the specification this crate is the machine half of, and the headers of `page_check.rs` and `folder_judgement.rs`. §11 was read on 2026-11-19 (the frontmatter keys, the five body sections in order, and the rule that a page never carries `kind:`). `tests/contract/library/wiki-page-schema.contract.test.ts` holds the app's twin to `tests/fixtures/wiki-validation-golden.json`; whether the Rust crate is held to the same table was not traced. No wiki pages exist in this vault to check the contract against.