---
uid: 9b4c0b43-af62-4ab6-9f32-1b27a0618594
slug: capabilities/architecture-conformance
kind: capability
title: Architecture conformance
display_en: Architecture conformance
display_ko: 아키텍처 준수 검사
domain: domains/code-evidence
elements: [elements/architecture-record-receipt]
path: src-tauri/crates/source-scan/src/architecture_conformance.rs
created_by: "agent:claude-code"
dependencies: [capabilities/import-dependency-inference]
relation_notes: { elements/architecture-record-receipt: You asked for element nodes named by role under the capability that uses them; keeping one dated receipt per measurement is this role., capabilities/import-dependency-inference: "You asked me to name where the witness is: `call` in src-tauri/crates/mcp-server/src/tools/inspect_architecture.rs runs the import scan (`target.scan`, which calls `scan_imports` from src-tauri/crates/source-scan/src/import_scan.rs) and passes that exact result into `build_architecture_brief`, so the import scan's output is what every conformance verdict is measured against." }
---

Sets the architecture rules a person reviewed and wrote down beside the imports actually observed in the code, one declared role per row, and reports each rule as met, violated, or unknown.

## Includes
- A reviewed profile declaring scoped roles and the dependency rules between them.
- A verdict per rule that keeps unknown separate from met, so unscanned languages and unmapped edges never read as compliance.

## Excludes
- Inferring the intended architecture from folder names; the rules are a human declaration.
- Enforcing the rules or blocking a change.

## Uncertainty
- Read from the module headers of `src-tauri/crates/source-scan/src/architecture_profile.rs` (the reviewed profile) and `src-tauri/crates/source-scan/src/architecture_conformance.rs` (the measurement), the `inspect_architecture` handler (`src-tauri/crates/mcp-server/src/tools/inspect_architecture.rs`) and its description; no profile exists in this vault yet, so the capability was never run here, and the app-side screen under `src/views/architecture/` was read on 2026-11-19 where it loads stored records (`model/use-architecture-record.ts`) and rebuilds one from an analysis run (`model/analysis-architecture-record.ts`); what it renders was not checked.