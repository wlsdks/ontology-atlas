---
uid: b0b4b90f-453f-46e0-84c2-50c048b49d99
slug: capabilities/library-workspace
kind: capability
title: Library workspace
display_en: Wiki documents and sources
display_ko: 위키 문서와 자료
domain: domains/human-workbench
elements: [elements/passage-ask-brief, elements/vault-source-import, elements/wiki-compile-brief, elements/wiki-lint-brief, elements/wiki-page-write-judge]
path: src/views/library/ui/LibraryPage.tsx
created_by: "agent:claude-code"
relation_notes: { elements/passage-ask-brief: Library uses the selected-passage Ask brief to ask about a page and its cited original without treating the brief as write permission., capabilities/wiki-pages: "src/views/library/lib/rounds/use-rounds-runner.ts imports isWikiFurnitureSlug from src/shared/lib/library/wiki-page-schema.ts, the TypeScript twin of the src-tauri/crates/wiki-pages/src/page_check.rs page contract.", elements/vault-source-import: src/views/library/model/sources/use-library-sources.ts imports startSourceCopy through src/features/library/index.ts from src/features/library/lib/sources/add-sources.ts to bring originals into the open folder., elements/wiki-compile-brief: src/views/library/model/sources/use-compile-sender.ts and src/views/library/lib/rounds/use-rounds-runner.ts import buildCompileBrief through src/features/library/index.ts from src/features/library/lib/wiki/compile/compile-brief.ts to prepare a cited-page proposal for chosen originals., elements/wiki-lint-brief: "src/views/library/model/turns/use-library-turns.ts imports buildLintBrief, and src/views/library/model/turns/wiki-check-outcome.ts imports parseLintCandidates and parseLintFindings, through src/features/library/index.ts from src/features/library/lib/wiki/lint-brief.ts to turn a requested check into inspectable findings.", elements/wiki-page-write-judge: "Saving an answer as a page (src/views/library/model/turns/use-library-turns.ts) calls judgeAnswerPage (src/features/library/lib/questions/answer-page.ts) and through it judgePageWrite (src/features/library/lib/wiki/tauri-wiki-judgement.ts), which invokes wiki_judge_page_write in src-tauri/crates/source-library/src/library/page_write_judgement.rs; that file uses wiki_pages::judge_page_write to judge the page before Atlas writes it.", capabilities/search-by-meaning: "src/features/vault-vectors/index.ts re-exports useVectorSearch from src/features/vault-vectors/model/use-vector-search.ts; src/views/library/ui/questions/LibraryQuestionDesk.tsx imports it and sends its passages with the question to the Rust desk (src-tauri/crates/name-match/src/desk/mod.rs), which fuses them with the word matches, so a change to the vector search contract changes the desk's rows." }
dependencies: [capabilities/search-by-meaning, capabilities/wiki-pages, elements/vault-source-import, elements/wiki-compile-brief, elements/wiki-lint-brief, elements/wiki-page-write-judge]
---

The local workspace for gathering originals, writing and checking Wiki pages that cite them, and asking questions whose evidence a person can inspect. Sources and Wiki retain distinct roles in one destination; the check history is the documents lane of Automations; concept documents and concept sets are the map's Documents view at /docs since 2026-12-03.

## Includes
- Importing originals into the open folder, another notes folder's documents among them, proposing Wiki pages, linting and repairing them, and judging an answer's page before Atlas saves it. Pages an agent wrote are looked at after the write.
- A Wiki question desk that searches bounded local Wiki fact/decision sentences and original source units only after an explicit search. It shows coverage, omissions, freshness observations and exact source anchors. Local search and original-file entry rows work without an agent or a Jev key.
- An explicit investigation, by Claude Code held to reading or to asking before each write, that rereads originals and returns an unreviewed report: answer, source evidence, disagreements, and unknowns. A new question or changed inventoried listing invalidates the prior report. Unexpected writes retain the permission review. Exact retries preserve the original question, its limit and strict report filing context; invalidated replies cannot become ordinary fileable answers.
- Local Markdown download and document-only A4 Print/PDF. A report on the screen, and so on paper, has what may be a secret masked; the downloaded and the filed text keep every letter. Exported external links/images are inert; unsupported unsafe syntax remains literal text. File as Wiki answer is a separate explicit action with report structure, current-source, citation, and Wiki write guards.
- Concept document properties expose stored canonical neighbour fields, exact reference tokens, and actual relationship notes. Resolved references open the existing document; unresolved references and legacy element code paths remain visible without fabricated concept links.
- Optional native Jev advice for a selected current Wiki claim and cited passage, after exact-transfer consent. It is supplementary to the local inquiry.

## Excludes
- The Wiki schema, typed ontology meta-model, or semantic acceptance of either a page or a report.
- Automatically settling a disagreement as accepted knowledge. An agent draft and a matching source hash do not establish that a claim follows from the original.
- Background Jev transfer, a required service key, or a report action that implicitly authorizes writing.

## Evidence
- `src/views/library/ui/LibraryPage.tsx` coordinates the authoring and question/report flows; `src/views/library/ui/questions/LibraryQuestionDesk.tsx` owns the inquiry surface, with the report and its guarded source opening in `desk/DeskReport.tsx` and the Jev consent in `desk/DeskJev.tsx`.
- `src-tauri/crates/name-match/src/desk/` searches the pages and sources the app reads in the granted folder (`src-tauri/crates/vault-screens/src/open_vault/search/desk.rs`) and ranks Search by meaning passages with the word matches; `src/features/library/lib/questions/question-desk.ts` holds the desk's page selection and highlights; `src/features/library/lib/questions/question-desk-brief.ts` owns the report brief, section handling and inert export boundary.
- `src/app/library-workspace/index.tsx` owns navigation, and `src/app/routes/-redirects/retired-library-tab.ts` sends the retired tabs' addresses to Automations and the Documents view. `tests/e2e/library/answers/library-question-desk.spec.ts` covers search, current report behavior and source reach.

## Uncertainty
- Re-read and exercised in the installed macOS app on 2026-09-28 with two synthetic Wiki pages and two originals: local search, real Codex source rereading/report arrival, exact source navigation, Markdown export, and earlier A4 PDF/file-as-Wiki proof. PR #2059 carries native captures and motion evidence. This replaces the earlier unrun-workspace note.
- These checks establish the observed fixture flow, not the correctness of arbitrary generated answers, unsupported document extraction, large-corpus behavior, or accepted ontology meaning. Report and Jev results remain advisory until a person reviews their evidence.
- Checked on 2026-12-24 for the files and imports named above only; its behaviour was not exercised again.
