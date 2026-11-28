---
uid: d4c18150-b6ad-40e3-8d5d-331b5b73051a
slug: elements/source-receipt-store
kind: element
title: Source receipt store
display_en: Source receipt store
display_ko: 소스 영수증 저장소
domain: domains/code-evidence
path: src-tauri/crates/project-source/src/source_receipt_view.rs
created_by: "agent:claude-code"
dependencies: [elements/source-inspection-probe]
relation_notes: { elements/source-inspection-probe: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/project-source/src/source_receipt_view.rs imports `inspect_project_source` from `crate::source_probe` to take a fresh reading before judging staleness." }
---

Holds the binding receipt in a local sidecar and decides, on every read, whether the recorded measurement still describes the folder or has gone stale.

## Includes
- Reading, replacing and repairing the sidecar that records the binding.
- The verdict comparing the stored fingerprint, revision and graph hash against a fresh probe, and the named next action when they differ.

## Excludes
- Putting the absolute folder path into the graph, a receipt, or any handoff; it stays local.
- Re-measuring on its own.

## Uncertainty
- Read on 2026-11-29 from the headers of `src-tauri/crates/project-source/src/source_receipt_view.rs` (the verdict), `source_bindings.rs` (the sidecar) and `source_receipt.rs` (minting); the stale branches were read in the JavaScript module only. Observed in use: a stale verdict fired between a measurement and the next call in this session, and the fingerprint inputs that caused it were not identified.