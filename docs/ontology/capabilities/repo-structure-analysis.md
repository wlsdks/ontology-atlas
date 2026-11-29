---
uid: c2098d78-0a39-4f7d-b864-81b40322dc47
slug: capabilities/repo-structure-analysis
kind: capability
title: Repository structure analysis
display_en: Repository structure analysis
display_ko: 저장소 구조 분석
domain: domains/code-evidence
elements: [elements/bounded-source-read, elements/source-declaration-outline]
path: src-tauri/crates/mcp-server/src/tools/analyze_repo_structure.rs
created_by: "agent:claude-code"
dependencies: [capabilities/import-dependency-inference, elements/bounded-source-read]
relation_notes: { capabilities/import-dependency-inference: "You asked for what depends on what: src-tauri/crates/repository-survey/src/unit_imports.rs calls `scan_imports` from `source_scan` and places each import edge on the units the breadth map lists.", elements/bounded-source-read: "You asked me to add depends_on only where I witnessed the import: src-tauri/crates/mcp-server/src/tools/analyze_repo_structure.rs imports `parse_source_reads`, `read_source_evidence` and `fit_source_reads` from `source_reads` (src-tauri/crates/source-reads/src/source_evidence.rs) into the analyze tool.", elements/source-declaration-outline: "You asked me to name the role, not the file: listing a file's declarations so the next read is exact is a second role the same capability uses." }
---

Surveys a bound code repository and reads its source on request, so an agent can write ontology nodes from what the code does and a person can inspect, correct or reject the meaning it recorded.

## Includes
- A breadth map of product units, entry points and the abilities to place, kept separate from accepted business meaning.
- Bounded source reads by exact lines or declaration outline, with hashes, refusals and continuation coordinates.
- A call with `sourceReads` answers with the reads alone, as text, without another survey; `sourceOnly: true` is still accepted and requires `sourceReads`.
- The breadth map when `sourceReads` is omitted.
- Construction guidance that traces entry-point setup, branch conditions, failures, customization and callees before writing supported rules into node bodies.

## Excludes
- Promoting structure, source text, outlines or test names into accepted meaning.
- Writing a vault, proposing nodes or releasing a plan; the survey carries no candidates.
- Adding repository tools to the app's internal local conversation.

## Uncertainty
- On 2026-10-03 the source-only branch was re-read in the JavaScript server, and MCP integration exercised identical evidence and escaped/sensitive/symlink/stale-hash refusals there. On 2026-11-29 the Rust handler (`src-tauri/crates/mcp-server/src/tools/analyze_repo_structure.rs`) was read whole: the survey comes from `repository-survey` and the reads from `source-reads`. Those refusals were not re-run against it.
- A frozen calibration read returned 2,042 bytes in source-only mode, measured against the JavaScript server. This does not establish general build speed or meaning quality.
- Actual ACP construction and source-hidden readers ran on a calibration and a fresh source shape. Their partial answers and citation/condition defects remain audit evidence, not human competency acceptance. Native local source construction and installed-app behavior remain unmeasured.
