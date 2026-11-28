---
uid: b0d3f0d6-8977-455b-9e00-359c5c29c8eb
slug: elements/graph-engine
kind: element
title: Graph engine
display_en: Graph engine
display_ko: 그래프 엔진
domain: domains/meaning-layer
path: src-tauri/crates/ontology-graph/src/query/mod.rs
created_by: "agent:claude-code"
dependencies: [capabilities/construction-guidance, elements/growth-hint, elements/meaning-gap-findings, elements/uncertainty-next-reads, elements/vault-kind-schema]
relation_notes: { elements/vault-kind-schema: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/ontology-graph/src/query/selection/maintenance_plan.rs imports `folder_for_kind` from `vault_document::schema` for the slug-outside-kind-folder repair row.", capabilities/construction-guidance: "The JavaScript engine imported `slugOutsideKindFolderMessage` from construction-rules.mjs for the slug-outside-kind-folder repair row; in Rust that row is worded in ontology-graph/src/query/selection/maintenance_plan.rs itself. The Rust server has no such import, so this edge has no witness there yet and is kept until a person decides whether it still holds.", elements/growth-hint: "The JavaScript engine imported `buildSlugNotFoundGrowthHint` from growth-hint.mjs; in Rust the tool layer attaches the hint (`vault_document::slug_not_found_hint` in mcp-server/src/tools/query_ontology.rs) and ontology-graph words its own not-found sentence in query/node_resolution.rs. The Rust server has no such import, so this edge has no witness there yet and is kept until a person decides whether it still holds.", elements/uncertainty-next-reads: "src-tauri/crates/ontology-graph/src/query/selection/growth_plan.rs answers its `nextReads` group only from the reads the tool layer hands it (`OutsideFacts::next_reads`, src-tauri/crates/ontology-graph/src/query/selection/selection_request.rs), so what the next-reads reader produces is what the growth plan shows; no Rust reader hands any yet.", elements/meaning-gap-findings: "The JavaScript engine imported `bodyMeaningFindings` and `starterExampleFindings` from meaning-findings.mjs to build the meaning-gap rows. The Rust server has no such import, so this edge has no witness there yet and is kept until a person decides whether it still holds." }
---

Runs every traversal, ranking and grouping operation over a compiled artifact, and turns an empty or unresolved answer into a named next step rather than silence.

## Includes
- Neighbourhoods, paths, reachability, impact and clustering over the compiled graph.
- Bounded search with an explicit budget, so a large graph returns a partial answer that says it is partial.
- The health and maintenance views that name each finding's repair, and the growth plan that now carries a group of next reads beside the writes it recommends.

## Excludes
- Compiling the artifact it reads.
- Writing anything back to the vault.

## Uncertainty
- By far the largest module in this domain: `src-tauri/crates/ontology-graph/src/query/` holds one module per operation family (`walks`, `selection`, `plan`). Read on 2026-11-29: the header of `query/mod.rs` and `query/selection/growth_plan.rs` in part, which takes its next reads from the tool layer (`OutsideFacts::next_reads`) and gets none yet. Everything else is header receipts, so which advertised operations live here rather than in the tool layer above was not traced.
