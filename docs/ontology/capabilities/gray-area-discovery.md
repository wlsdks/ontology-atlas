---
uid: 43ba88e7-268c-49f8-adef-d713362b45c2
slug: capabilities/gray-area-discovery
kind: capability
title: Gray Area discovery
display_en: Gray Area discovery
display_ko: 놓친 부분 살펴보기
domain: domains/human-workbench
elements: []
path: src/features/gray-area/ui/GrayAreaInspector.tsx
created_by: "agent:codex-mcp-client"
relates: [capabilities/import-dependency-inference]
relation_notes: { capabilities/import-dependency-inference: "Gray Area reads the existing infer_imports output as bounded evidence for a person's investigation, without promoting an observed import into accepted meaning (`read_gray_area_evidence` in src-tauri/crates/gray-area/src/commands.rs)." }
---

Shows a person which sentences around a selected concept or concept set may no longer describe the code, beside the code that changed after them, with relations no document names. The person edits the document, says it still holds, or asks an agent.

## Includes
- An entry on a selected concept's panel menu and on a routed concept set. Nothing is offered without a selection: the map's corner carries no standing analysis entry (`src/views/home/model/gray-area/use-topology-gray-area.tsx`; `src/widgets/ontology-map/ui/OntologyMapDetailPanel.tsx`; `src/views/home/ui/map-readouts/TopologyCommandChrome.tsx`).
- Explicit bounded inspection of the connected code folder in the installed app. Source recovery grants source reading separately from vault writing. A chosen project, domain or capability brings in what it contains, so a capability that names no code is checked through its elements; a selection whose documents name no code is told so. Oversized or invalid selections offer narrowing rather than repeating an unchanged scan (`src/features/gray-area/ui/GrayAreaInspector.tsx`; `src-tauri/crates/source-library/src/project_source/access.rs`; `src-tauri/crates/gray-area/src/lib.rs`).
- Two kinds of finding: a document whose code changed after it, with the defining sentence, the commit and its date, and for a changed element the sentences of the capabilities it belongs to; and an import no document names. A review a person gave after the change answers it. The panel says that code changed, never that a document is wrong (`src/features/gray-area/model/candidates.ts`; `src-tauri/crates/gray-area/src/changed_code.rs`; `src-tauri/crates/gray-area/src/documents.rs`).
- The changed lines of one finding, read when its page opens and withheld where they may hold a secret (operation `gray_area_change`).
- Still right writes the review and its time into the document without a commit; Undo restores the file and brings the row back at the press; Edit opens the document and Back returns to the same page (`src/views/home/model/gray-area/use-topology-gray-area.tsx`).

## Continued analysis contract
- Inspectable source witnesses and exact request disclosure, with the bound folder, coding runtime, provider-cost notice and model unknown where not confirmed. Ask sends one deliberately chosen question after live source, selection, runtime and permission checks. It runs in a conversation of its own, goes on while the person is on another screen, and reports in the panel. Busy, stale or withdrawn pending requests do not become delayed sends (`src/features/gray-area/model/investigation.ts`; `src/features/acp-session/model/investigation/guard.ts`; `src/views/home/model/gray-area/asked-questions.ts`).
- Dated saved results associated with the exact project UID, selected/target UIDs, question, originating turn and source/graph/body/witness basis. Historical source freshness remains unchecked until explicit inspection; unrelated or missing provenance earns no matching credit. Recent history lookup exposes its limits (`src/features/gray-area/model/investigation-record.ts`; `src/features/gray-area/model/investigation/use-investigation-history.ts`).
- Ask for the sentence sends a second request at one press, on the evidence just checked and with the prior answer quoted as untrusted. The proposed sentence is saved and shown in the panel as an answer to the same finding and written to no document. Write permission and meaning review remain separate; a later explicit inspection exposes remaining questions (`src/features/gray-area/model/investigation/improvement-request.ts`; `src/views/home/model/gray-area/use-topology-gray-area.tsx`).
- The conversation shows each request as one short line with the full text folded under it, live and when it is opened again (`src/features/acp-session/model/conversation/request-line.ts`).

## Constraints: recorded unknowns
- What a document itself calls unknown is no finding yet: the reader program answers `nextReads` empty (`src-tauri/crates/ontology-graph/src/query/selection/growth_plan.rs`).

## Excludes
- Unrequested model runs, automatic writing, implicit write approval or automatic meaning acceptance.
- Treating static imports, source dates, an authored uncertainty, a saved answer or completed agent plan as proof of runtime behavior, semantic completeness or gap resolution.
- A complete repository audit or a claim that zero bounded suggestions establishes correctness or safety.
- Native local-model source construction; its absence remains explicit rather than silently substituting a provider.

## Uncertainty
- Existing prose may already explain a reference; a source edit need not change meaning, and an authored gap may be historical. Current corroboration and review are required.
- Native node/file/read ceilings bound the captured packet only. Ordinary ACP may read more or incur further cost; requested no-write behavior is not an enforced read-only sandbox. Ordinary permission checkpoints remain.
- Association and persistence do not establish semantic truth or qualification. Controlled interaction evidence, source-hidden reuse, source accuracy and general usefulness are separate measurements; broader repositories and real-human usefulness remain unmeasured.
