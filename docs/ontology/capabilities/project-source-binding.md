---
uid: 9f646ea6-3c5b-4a3f-acad-fda7e9351af3
slug: capabilities/project-source-binding
kind: capability
title: Project source binding
display_en: Project source binding
display_ko: 프로젝트 소스 연결
domain: domains/code-evidence
elements: [elements/source-inspection-probe, elements/source-receipt-store, elements/source-remedy-map, elements/source-root-discovery, elements/source-witness-claims]
path: src-tauri/crates/mcp-server/src/tools/writes/connect_project_source.rs
created_by: "agent:claude-code"
relation_notes: { elements/source-inspection-probe: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/writes/connect_project_source.rs imports `inspect_project_source` from `project_source` (src-tauri/crates/project-source/src/source_probe.rs).", elements/source-witness-claims: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/writes/connect_project_source.rs imports `derive_witness_claims` from `project_source` (src-tauri/crates/project-source/src/source_witnesses.rs).", elements/source-receipt-store: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/writes/connect_project_source.rs imports `read_source_view` from `project_source` (src-tauri/crates/project-source/src/source_receipt_view.rs) to report the stored receipt it just wrote.", elements/source-remedy-map: "The JavaScript connect tool imported project-source-remedy.mjs to name the call behind each receipt action. The Rust server has no such import, so this edge has no witness there yet and is kept until a person decides whether it still holds.", elements/source-root-discovery: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/writes/project_source_selection.rs, which connect_project_source.rs calls to choose the folder, imports `infer_source_folder` from `project_source` (src-tauri/crates/project-source/src/source_folder_inference.rs).", capabilities/vault-validation: "The JavaScript connect tool imported tools/validate-vault.mjs, so binding ran the vault check. The Rust server has no such import, so this edge has no witness there yet and is kept until a person decides whether it still holds.", elements/vault-file-store: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/writes/connect_project_source.rs reads the vault through src-tauri/crates/mcp-server/src/tools/writes/vault_view.rs, which loads `vault_document::LoadedVault` through the session's document cache.", elements/graph-engine: "src-tauri/crates/mcp-server/src/tools/project_source_scope.rs imports `project_scope_slugs` from `ontology_graph` to measure a project's scope before connect_project_source.rs hashes it." }
dependencies: [capabilities/vault-validation, elements/graph-engine, elements/source-inspection-probe, elements/source-receipt-store, elements/source-remedy-map, elements/source-root-discovery, elements/source-witness-claims, elements/vault-file-store]
---

Binds a project node to the local code folder it describes, and measures how many of the vault's declared file claims actually land in that folder, so a recorded meaning can be rechecked against real code later.

## Includes
- Connecting, re-measuring, and disconnecting the folder a project speaks about.
- A missing-path repair in the map opens the exact current concept and safe relative path. Stale, duplicate, missing or foreign targets require remeasurement; copied repair handoffs exclude the absolute source root (`src/features/project-source-binding/model/project-source-repair.ts`, `src/shared/lib/project-source/project-source-receipt.ts`).
- A receipt of how many declared paths resolved, written without the absolute folder path leaving the machine.

## Evidence
- `src-tauri/crates/mcp-server/src/tools/writes/connect_project_source.rs` writes a source binding only on `confirm: true`, and `src-tauri/crates/project-source/src/source_bindings.rs` never treats a binding file that does not parse as empty.
- `src/shared/lib/project-source/project-source-receipt.ts` compares the recorded graph hash, source identity, fingerprint and revision with the current observation.

## Excludes
- Copying, importing, or mirroring the code into the vault; only the binding is recorded.
- Deciding what the bound code means.

## Uncertainty
- Observed in the installed macOS app on 2026-10-14: opening this vault, reading its project and remeasuring the bound code changed the source state from stale to current; the MCP handoff then reported 124 of 124 declared witnesses supported. This dated result does not stay current after later code or ontology changes.
- In that same handoff, the project meaning assessment remained unconfirmed after its document changed. Source path support does not certify competency answers or accept product meaning.
- Partial folder moves, denied filesystem access, Windows and large-repository behavior were not exercised in this observation.