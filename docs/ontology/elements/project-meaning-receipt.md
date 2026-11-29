---
uid: b6e5939b-1f09-4e27-8dfc-a3c5e15af8ad
slug: elements/project-meaning-receipt
kind: element
title: Project meaning receipt
display_en: Project meaning receipt
display_ko: 프로젝트 의미 검증 기록
domain: domains/meaning-layer
path: src-tauri/crates/project-meaning/src/meaning_receipt.rs
created_by: "agent:codex-mcp-client"
---

## Definition

Project meaning receipt keeps the assessment of a project's five competency answers bound to the exact project document, graph and source evidence that were explicitly finalized.

## Evidence
- Primary implementation: `src-tauri/crates/project-meaning/src/meaning_receipt.rs`, the `.ontology-atlas/project-meaning.json` receipt, read strictly.
- Supporting implementation: `src-tauri/crates/project-meaning/src/meaning_assessment.rs`, the assessment that keeps structure, competency evidence and source currentness apart.
- `src-tauri/crates/mcp-server/src/tools/meaning_readiness_facts.rs` reads the assessment for `health` and `workspace_brief`.
- `src-tauri/crates/mcp-server/src/tools/writes/finalize_project_meaning.rs` writes the receipt.
- Focused test: `src-tauri/crates/mcp-server/tests/reports_meaning_assessment.rs` runs the built program for that check.

## Includes
- Parsing the five fixed competency questions from the current project Markdown.
- A provenance receipt containing the body digest, graph hash, evaluator and source fingerprint, without raw answers or private source roots.
- Diagnosing a parseable project document changed since finalization as requiring competency review once source prerequisites hold.
- Keeping malformed documents, unsafe or invalid receipts, and missing witness inventories fail-closed; stale source evidence keeps its own recovery priority.
- Requiring explicit finalization after review; a new receipt with partial answers still needs evidence.

## Excludes
- Deciding that a person's product interpretation is correct.
- Measuring the source folder, granting write approval, or automatically finalizing.
- Treating supported paths, a healthy graph or passing code checks as accepted meaning.

## Uncertainty
- Read and exercised during the bounded 2026-10-14 self-use pass through receipt tests and fresh stdio MCP processes, against the JavaScript server; the Rust files above were read at their headers on 2026-11-29 and their tests were not run in this change. The evidence covers recovery classification, unchanged files during reads and preservation of incomplete answers.
- This does not qualify the project's remaining capabilities or prove that arbitrary authored answers follow from their cited code.
