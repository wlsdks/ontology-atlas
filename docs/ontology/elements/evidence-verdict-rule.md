---
uid: 4ec4ac53-4773-460a-be08-256301523d4f
slug: elements/evidence-verdict-rule
kind: element
title: Evidence verdict rule
display_en: Evidence verdict rule
display_ko: 근거 판정 규칙
domain: domains/code-evidence
path: src-tauri/crates/vault-validation/src/evidence_verdict.rs
created_by: "agent:claude-code"
---

States whether a concept still stands on the code it cites, so the screen and the agent surface answer the question with the same word.

## Includes
- The four possible verdicts and the precedence between them when a concept cites several paths.
- A cited file that is not as it was in the commit of the document's last check is moved whatever the dates say, where that commit is known.
- One implementation for the map and the server. `tests/contract/analysis/evidence-drift-parity.contract.test.ts` holds the map's answer to recorded cases, and `tests/contract/analysis/evidence-text-surfaces.contract.test.ts` holds it to `validate_vault`'s over one repository.

## Excludes
- Gathering the dates the verdict is computed from.
- Deciding what to do about a stale verdict.

## Uncertainty
- Read end to end on 2026-11-19 in the JavaScript module the app then re-exported: a gone path wins over a moved file, which wins over an unwalked path, an undated one and a folder-only change, in that order. Since 2026-12-18 the rule exists once, in `src-tauri/crates/vault-validation/src/evidence_verdict.rs`; its header states the same order and adds that a file whose only changes are comments, imports or layout is not moved. The verdict was run against this vault's own Git history on that day and gave the app's earlier answers, except where a concept's Rust code had only been reformatted, which no longer counts as a change.