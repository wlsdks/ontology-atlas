---
uid: 7c451ebd-9cd0-41a9-bc37-044affac786a
slug: capabilities/vault-graph-query
kind: capability
title: Vault graph query
display_en: Vault graph query
display_ko: 온톨로지 그래프 조회
domain: domains/meaning-layer
elements: [elements/compiled-graph-cache, elements/document-filter-dsl, elements/graph-compiler, elements/graph-engine, elements/growth-hint, elements/project-meaning-receipt, elements/uncertainty-next-reads]
path: src-tauri/crates/mcp-server/src/tools/query_ontology.rs
created_by: "agent:claude-code"
relation_notes: { elements/graph-engine: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/query_ontology.rs hands every question to `ontology_graph::run_query`.", elements/compiled-graph-cache: You asked for element nodes named by role under the capability that uses them; reuse across calls in one session is this role., elements/document-filter-dsl: You asked for element nodes named by role under the capability that uses them; this is the simpler filter surface for asking the vault a question., elements/growth-hint: You asked for element nodes named by role under the capability that uses them; turning an empty answer into a next step is this role., capabilities/analysis-archive: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/mcp-server/src/tools/query_ontology.rs imports `AnalysisArchive` from the crate `analysis_archive_format` (src-tauri/crates/analysis-archive-format), which is how past runs are served.", elements/uncertainty-next-reads: "You asked me to find the node that owns growth_plan's new next-reads group; turning recorded unknowns into reads is the role it uses.", elements/graph-compiler: "src-tauri/crates/mcp-server/src/tools/query_ontology.rs answers from `context.compiled_graph()`, the graph src-tauri/crates/mcp-server/src/tools/compiled_graph.rs builds with `ontology_graph::compile`.", elements/project-meaning-receipt: "src-tauri/crates/mcp-server/src/tools/query_ontology.rs takes the meaning facts from src-tauri/crates/mcp-server/src/tools/meaning_readiness_facts.rs, which imports the assessment from the `project_meaning` crate, so health and briefs report it apart from graph structure.", elements/vault-file-store: "src-tauri/crates/mcp-server/src/tools/query_ontology.rs reads the vault through read_vault.rs as a `LoadedVault`, and src-tauri/crates/vault-document/src/loaded_vault.rs loads every document through `crate::document_cache`." }
dependencies: [capabilities/analysis-archive, elements/graph-compiler, elements/graph-engine, elements/project-meaning-receipt, elements/vault-file-store]
---

## Definition

Compiles the folder of Markdown files into one typed graph and answers structural questions over it, so a person or agent can ask what a node touches without opening every file.

## Includes
- Neighbours, paths, impact, reachability, clusters, and whole-graph health over the compiled graph.
- Project meaning assessment and competency receipt recovery beside graph health: an edited document, stale source and malformed input need different next actions, and none grants automatic acceptance.
- Duplicate and overlap candidates (`similar_nodes`) surfaced before a new node is written.
- A growth plan that, beside the writes it recommends, names the next reads each node's own recorded unknowns ask for.
- A second, deliberately simpler surface that filters documents by field rather than by traversal.

## Evidence
- `src-tauri/crates/mcp-server/src/tools/query_ontology.rs` hands `health` and `workspace_brief` the meaning facts `src-tauri/crates/mcp-server/src/tools/meaning_readiness_facts.rs` judges from the stored receipts.
- `src-tauri/crates/project-meaning/src/meaning_receipt.rs` reads the receipt `finalize_project_meaning` leaves for each project.
- `src-tauri/crates/mcp-server/tests/reports_meaning_assessment.rs` runs the built program for the `meaning_assessment` check of `health` and `workspace_brief`.

## Excludes
- Judging whether an answer is true of the product; a graph answer is a structural fact, not accepted meaning.
- Reading the source code the nodes cite; the growth plan names a read, it never performs one.
- Writing anything back to the vault.

## Uncertainty
- The entry point is `query_ontology` (`src-tauri/crates/mcp-server/src/tools/query_ontology.rs`), which reads the arguments once, answers from the session's compiled graph and hands a `QueryRequest` to `ontology_graph::run_query`. The operation modules under `src-tauri/crates/ontology-graph/src/query/` were read only at the headers named in these nodes.
- The 2026-10-14 self-use pass exercised source and packaged stdio MCP recovery for a valid edited project document. Both preserved partial answers after explicit finalization; this is bounded diagnostic evidence, not semantic qualification of this vault.
- The next-reads group is not served yet: the Rust `growth_plan` (`src-tauri/crates/ontology-graph/src/query/selection/growth_plan.rs`) answers only the reads the tool layer hands it, and no caller hands any, so this vault's plan reported `nextReads: 0` on 2026-11-29. `docs/specs/2026-11-27-mcp-server-in-rust.md` row 37 names this as a gap, not a wanted change.
