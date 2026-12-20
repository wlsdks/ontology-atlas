---
uid: 465072fe-a912-4968-91ac-dba3004f8f82
slug: ontology-atlas
kind: project
title: Ontology Atlas
display_en: Ontology Atlas
display_ko: 온톨로지 아틀라스
domains: [domains/agent-access, domains/code-evidence, domains/human-workbench, domains/meaning-layer]
capabilities: []
elements: []
created_by: "agent:claude-code"
relation_notes: { domains/meaning-layer: "Atlas keeps its shared meaning as Markdown and a typed graph. This domain owns that record, its schema and guarded writes; source evidence and reader interfaces belong to separate domains (docs/ARCHITECTURE.md).", domains/code-evidence: Recorded meaning needs checkable implementation evidence. This domain binds the project to its code and reports missing or changed evidence; path support does not accept the meaning (src-tauri/crates/mcp-server/src/tools/writes/connect_project_source.rs)., domains/human-workbench: "A person must be able to inspect, challenge and correct the shared record. Map, Library, Analysis and Git provide those human review surfaces while code verification and deployment remain separate decisions (docs/PRODUCT-DIRECTION.md).", domains/agent-access: Coding agents read and propose changes to the same local meaning record through MCP and CLI. This domain owns those interfaces and task handoffs; connection alone does not guarantee that a host uses them (docs/ARCHITECTURE.md). }
---

## Definition

Ontology Atlas is a desktop app for work handed to AI agents. For this codebase it keeps one reviewable Markdown record of what the code builds, why it has its current boundaries, and what a change would affect, shared by the people who own the system and the agents that change its code; an organization folder keeps a customer's organization apart from the code map.

## Includes
- The meaning record lives as Markdown in the person's own folder, with Git as its history, so a change to meaning is inspectable as an ordinary diff.
- Three delivery surfaces over one codebase and one build: the desktop app, the MCP server, and the static website.
- Human judgment as the final authority over what a recorded meaning says; an agent may propose, a person decides.

## Excludes
- Knowledge unrelated to a codebase or a customer's organization; organization documents never join the code map (4a783c06).
- A structural code index or search tool; structural health is not accepted meaning.
- Any backend, login, account, or hosted store holding the person's meaning.

## Uncertainty
Not mapped yet: 29 of 38 areas, 83 of 90 abilities.
- Not mapped yet: src/views (31 of 31 abilities not on the map)
- Not mapped yet: src/widgets (14 of 16 abilities not on the map)
- Not mapped yet: src-tauri/src (8 of 8 abilities not on the map)
- Not mapped yet: src/features (8 of 9 abilities not on the map)
- Not mapped yet: src/entities (4 of 4 abilities not on the map)
- Not mapped yet: src-tauri/crates/repository-survey (3 of 3 abilities not on the map)
- Not mapped yet: src-tauri/crates/vault-index (3 of 3 abilities not on the map)
- Not mapped yet: src/shared (2 of 3 abilities not on the map)
- Not mapped yet: src-tauri/crates/mcp-server (2 of 2 abilities not on the map)
- Not mapped yet: src-tauri/crates/ontology-graph (1 of 2 abilities not on the map)
- Not mapped yet: src-tauri/crates/source-scan (1 of 1 ability not on the map)
- Not mapped yet: src/app (1 of 1 ability not on the map)

- Built from `README.md`, `AGENTS.md`, `docs/PRODUCT-DIRECTION.md`, `docs/ARCHITECTURE.md`, section 0 of `docs/FEATURES.md` (the rest by heading only) and a file-level reading of the four domains; `docs/ontology` was not read.
- Initial construction ran, rendered and tested nothing and did not open `src-tauri/`; nodes describe source readings, often headers and imports.
- Bounded later passes qualify only what they touched: the Jev transfer boundary and Library/Concept sets in the installed app (PR #2059), the Analysis sync (2026-10-10), and an installed-app self-use pass (2026-10-14). The 2026-09-28 census counts 32 capabilities and 61 elements; the inventories below keep the initial 29/56 reading. The rest has had no full semantic re-review.

## Competency answers

### scope: answered

What product/system outcome and user problem define the ontology scope?

A person who delegates a change to an AI agent needs to know what the agent understood, what changed, and what is still uncertain, without rebuilding the whole system in their head or taking the agent's own summary as proof. Atlas exists so that understanding is written down once, in files they can read and correct, and survives into the next task.

- Concepts: `ontology-atlas`
- Evidence: `docs/PRODUCT-DIRECTION.md`, `AGENTS.md`

### domains: answered

Which stable business responsibilities or decision boundaries form its domains?

Four boundaries, split by who the meaning is for and what proves it rather than by folder: the meaning layer owns the record and its format, code evidence owns the link back to the source that proves it, the human workbench owns inspection and judgment, and agent access owns the interfaces agents use as formal users. Reading all four at file level did not move any boundary, but it did move one capability between them.

- Concepts: `domains/meaning-layer`, `domains/code-evidence`, `domains/human-workbench`, `domains/agent-access`
- Relations: `ontology-atlas` --domains--> `domains/meaning-layer`, `ontology-atlas` --domains--> `domains/code-evidence`, `ontology-atlas` --domains--> `domains/human-workbench`, `ontology-atlas` --domains--> `domains/agent-access`
- Evidence: `AGENTS.md`, `docs/FEATURES.md`

### abilities: partial

Which observable abilities realize those outcomes inside each domain?

The initial construction recorded twenty-nine abilities, each with one file entry point; some have since been removed. The meaning layer holds six: it compiles and queries the record, guards and validates writes, tells writers how to build well, absorbs an existing instruction document, and carries a second cited-prose page format. Code evidence holds six: it scans structure, infers imports, binds a project to its folder, reports drift, checks reviewed architecture, and keeps every past run readable. The workbench holds nine: it maps the graph, diagnoses it, holds a proposed change for decision, turns sources into cited pages and answers questions from them, shows the folder's history, chooses which folder is open, saves a named scope, moves part of the graph between folders, and shows what an agent is doing. Agent access holds five: the tool server, connector setup, an external coding agent hosted in the app, Atlas's own conversation over the vault, and a check that the agent runtime works.

- Concepts: `capabilities/vault-graph-query`, `capabilities/meaning-write-safety`, `capabilities/vault-validation`, `capabilities/construction-guidance`, `capabilities/document-absorption`, `capabilities/wiki-pages`, `capabilities/repo-structure-analysis`, `capabilities/import-dependency-inference`, `capabilities/project-source-binding`, `capabilities/evidence-drift-detection`, `capabilities/architecture-conformance`, `capabilities/analysis-archive`, `capabilities/ontology-map`, `capabilities/meaning-write-review`, `capabilities/library-workspace`, `capabilities/vault-git-history`, `capabilities/vault-folder-session`, `capabilities/saved-constellations`, `capabilities/graph-block-exchange`, `capabilities/agent-work-visibility`, `capabilities/mcp-tool-server`, `capabilities/agent-connector-setup`, `capabilities/in-app-coding-agent`, `capabilities/vault-conversation-agent`, `capabilities/agent-environment-doctor`
- Relations: `domains/meaning-layer` --capabilities--> `capabilities/vault-graph-query`, `domains/code-evidence` --capabilities--> `capabilities/repo-structure-analysis`, `domains/human-workbench` --capabilities--> `capabilities/ontology-map`, `domains/agent-access` --capabilities--> `capabilities/mcp-tool-server`
- Evidence: `AGENTS.md`, `docs/FEATURES.md`
- Gap: the current 32-capability inventory has not received a complete semantic re-review; this sync confirms only the Library, Jev and saved-set changes from PR #2059.

### evidence: partial

Which source artifacts provide implementation evidence for each ability?

The initial construction recorded file entry points for twenty-nine abilities and fifty-six implementation roles. That file-level inventory was navigation evidence, not proof of their runtime behavior or completeness. The current source receipt checks the present declared paths; this bounded sync does not repeat the semantic review of every ability and role.

- Concepts: `capabilities/vault-graph-query`, `capabilities/meaning-write-safety`, `capabilities/vault-validation`, `capabilities/construction-guidance`, `capabilities/document-absorption`, `capabilities/wiki-pages`, `capabilities/repo-structure-analysis`, `capabilities/import-dependency-inference`, `capabilities/project-source-binding`, `capabilities/evidence-drift-detection`, `capabilities/architecture-conformance`, `capabilities/analysis-archive`, `capabilities/ontology-map`, `capabilities/meaning-write-review`, `capabilities/library-workspace`, `capabilities/vault-git-history`, `capabilities/vault-folder-session`, `capabilities/saved-constellations`, `capabilities/graph-block-exchange`, `capabilities/agent-work-visibility`, `capabilities/mcp-tool-server`, `capabilities/agent-connector-setup`, `capabilities/in-app-coding-agent`, `capabilities/vault-conversation-agent`, `capabilities/agent-environment-doctor`
- Evidence: `AGENTS.md`, `docs/FEATURES.md`
- Paths: `src-tauri/crates/mcp-server/src/tools/query_ontology.rs`, `src-tauri/crates/mcp-server/src/write_checkpoint.rs`, `src-tauri/crates/mcp-server/src/tools/vault_validation_report.rs`, `src-tauri/crates/mcp-server/surface/guides.json`, `src-tauri/crates/document-absorption/src/absorption_plan.rs`, `src-tauri/crates/wiki-pages/src/page_check.rs`, `src-tauri/crates/mcp-server/src/tools/analyze_repo_structure.rs`, `src-tauri/crates/source-scan/src/import_scan.rs`, `src-tauri/crates/mcp-server/src/tools/writes/connect_project_source.rs`, `src-tauri/crates/vault-validation/src/path_drift.rs`, `src-tauri/crates/source-scan/src/architecture_conformance.rs`, `src-tauri/crates/mcp-server/src/analysis_records/analysis_archive.rs`, `src/widgets/ontology-map/index.ts`, `src/app/routes/$locale/_app/ontology/insights.tsx`, `src/features/ontology-change-review/index.ts`, `src/views/library/ui/LibraryPage.tsx`, `src/views/git/index.ts`, `src/features/vault-switch/index.ts`, `src/features/saved-constellations/model/use-saved-constellations.ts`, `src/features/ontology-blocks/model/merge-plan.ts`, `src/features/agent-activity/model/use-agent-activity-feed.ts`, `src-tauri/crates/mcp-server/src/surface.rs`, `src/features/mcp-connectors/index.ts`, `src/features/acp-session/model/use-acp-session.ts`, `src-tauri/src/llm/agent_turn/command.rs`, `src/features/acp-doctor/model/acp-doctor.ts`
- Gap: current declared path resolution and the focused native probes do not establish complete implementation evidence for every capability and element.

### impact: partial

Which typed dependencies explain change impact across the model?

The initial construction recorded eighty-five dependencies and reported seventy-three as read from source imports across four domains. These are historical scan counts, not a current edge census. The tool server is the hub: it reaches the schema, the file store, the graph engine, the validator, the import scanner and the construction rules, so a change there is felt almost everywhere. Beneath it the file store rests on the parser and the schema; the analyzer rests on six readers; the source binding rests on its probe, witnesses, receipt store and root discovery; one frame loop carries the whole map; and the library workspace rests on the wiki page contract the meaning layer owns. Reading the code corrected three first-pass claims: the graph query entry point was mis-cited, drift detection does not depend on source binding because that module imports nothing, and the library is an authoring loop rather than a document shelf.

- Concepts: `capabilities/mcp-tool-server`, `capabilities/vault-validation`, `elements/vault-file-store`, `elements/graph-engine`, `capabilities/ontology-map`, `elements/map-frame-loop`, `capabilities/library-workspace`, `capabilities/wiki-pages`, `capabilities/repo-structure-analysis`, `capabilities/project-source-binding`
- Relations: `capabilities/mcp-tool-server` --depends_on--> `elements/graph-engine`, `capabilities/ontology-map` --depends_on--> `elements/map-frame-loop`, `capabilities/library-workspace` --depends_on--> `capabilities/wiki-pages`, `capabilities/project-source-binding` --depends_on--> `elements/source-receipt-store`
- Evidence: `src-tauri/crates/mcp-server/src/surface.rs`, `src/widgets/ontology-map/ui/loop/use-topology-loop.ts`
- Gap: the original dependency reading used static imports, not runtime impact proof. Its twelve capabilities without implementation roles, absent native edges and 1,261 scanned module edges have not been fully recounted or reconciled in this bounded Library/Jev sync. The affected nodes now carry native observations; the rest of this impact model remains unqualified.
