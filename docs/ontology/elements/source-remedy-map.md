---
uid: de104f76-4f86-4cf9-be3c-603aff15a862
slug: elements/source-remedy-map
kind: element
title: Source remedy map
display_en: Source remedy map
display_ko: 소스 수정 매핑
domain: domains/code-evidence
path: src-tauri/crates/mcp-server/src/tools/project_source_remedy.rs
created_by: "agent:claude-code"
---

Maps the next action a project's source receipt names to the exact call that performs it, so a named problem is something a person or agent can act on rather than just read.

Each action id resolves to one tool with whether it can run by itself and what a person still has to supply: nothing, a folder chosen by hand, or meaning written into a node (`src-tauri/crates/mcp-server/src/tools/project_source_remedy.rs:L35-L63`).

## Includes
- `connect_source` and `repair_source_binding`, `measure_source` and `remeasure_source`, `review_inventory_limit`, `record_source_role` and `repair_source_path`; `use_current_evidence` needs no call.
- The separate sentence for a gap in a project's competency answers, which names its repair in words (`src-tauri/crates/ontology-graph/src/query/selection/meaning_readiness.rs`).

## Excludes
- Performing the remedy.
- Inventing a remedy for an action id it does not know; that one gets no remedy.

## Uncertainty
- Read on 2026-12-24; no receipt was made to return each action, so which of them a real project meets was not observed.
