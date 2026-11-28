---
uid: e7761a89-a867-486e-93ec-29ffe2e71e05
slug: elements/bounded-source-read
kind: element
title: Bounded source read
display_en: Bounded source read
display_ko: 제한된 소스 읽기
domain: domains/code-evidence
path: src-tauri/crates/source-reads/src/source_evidence.rs
created_by: "agent:claude-code"
dependencies: [elements/source-declaration-outline]
relation_notes: { elements/source-declaration-outline: "You asked me to witness the import: src-tauri/crates/source-reads/src/read_one.rs, which source_evidence.rs calls for each selector, imports `OutlineDeclaration` from `crate::file_outline`, which is what mode outline returns." }
---

Returns exact repository source lines or declaration outlines under fixed request, line, file and packet budgets so a builder can inspect actual implementation evidence.

## Includes
- Range reads with complete-file hashes, actual ranges and continuation selectors.
- Outline rows without source text or claim citations.
- One guarded packet per `sourceReads` call, answered as text without another survey.
- Refusal and omission states for unsafe, missing, changed, unreadable or over-budget source, kept visible rather than reported as complete coverage.

## Excludes
- Reading outside the bound repository or interpreting source as accepted meaning.
- Inferring behavior from a declaration or treating an individual packet as a repository-wide snapshot.
- Write plans, human approval or semantic qualification.

## Uncertainty
- In the Rust server the text one call may carry (32 KiB) is in `src-tauri/crates/source-reads/src/source_evidence.rs`, the per-read limits in `read_one.rs`, the selector checks (at most 16 selectors, at most 200 lines) in `selector.rs`, and the dispatch in `src-tauri/crates/mcp-server/src/tools/analyze_repo_structure.rs`; these were read at their headers and constants on 2026-11-29. The unit and parity cases of 2026-10-03 ran against the JavaScript server.
- Exact evidence equality and smaller delivery were measured on one calibration range. General host token savings, runtime correctness and ontology quality do not follow from those measurements.
