---
uid: f2a684bd-92f8-4f37-b2d1-0e4ea8078bbd
slug: capabilities/import-dependency-inference
kind: capability
title: Import dependency inference
display_en: Import dependency inference
display_ko: 임포트 의존성 추론
domain: domains/code-evidence
elements: [elements/import-reconciliation]
path: src-tauri/crates/source-scan/src/import_scan.rs
created_by: "agent:claude-code"
relation_notes: { elements/import-reconciliation: You asked for element nodes named by role under the capability that uses them; diffing observed imports against declared dependencies is this role. }
---

Walks the connected source tree and derives file-level and module-level static import edges as reviewable dependency candidates, and reconciles them against the dependencies the vault already declares.

## Includes
- Static imports read from syntax trees (JavaScript and TypeScript, Python, Rust, Go by package, and the JVM languages), with a bounded focused view around one named file.
- A reconciliation showing where declared meaning and observed imports disagree.

## Excludes
- Runtime behaviour, dynamic dispatch, and transitive or reverse impact.
- Promoting an observed edge into a declared dependency on its own; every candidate waits for a person.

## Uncertainty
- Exercised once, against the JavaScript server, in focused mode on a file whose static imports are visible in its source, which returned zero edges. The Rust scan (`src-tauri/crates/source-scan/src/import_scan.rs`, `src-tauri/crates/mcp-server/src/tools/infer_imports.rs`) was read at its headers on 2026-11-29 and not exercised, so its focused view's resolution of relative specifiers is unverified here. The language list above is taken from the module names under `src-tauri/crates/source-scan/src/`, not from a run.