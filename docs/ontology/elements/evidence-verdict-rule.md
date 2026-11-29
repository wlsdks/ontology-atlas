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
- Two implementations held to one set of recorded answers: the server's and the app's (`src/shared/lib/git/evidence-verdict.mjs`), compared by `tests/contract/analysis/evidence-drift-parity.contract.test.ts`.

## Excludes
- Gathering the dates the verdict is computed from.
- Deciding what to do about a stale verdict.

## Uncertainty
- Read end to end on 2026-11-19 in the JavaScript module the app then re-exported: a gone path wins over a moved file, which wins over an unwalked path, an undated one and a folder-only change, in that order. Since the server moved to Rust the rule exists twice: `src-tauri/crates/vault-validation/src/evidence_verdict.rs`, whose header (read 2026-11-29) states the same order and adds that a file whose only changes are comments, imports or layout is not moved, and the app's own `src/shared/lib/git/evidence-verdict.mjs`. The parity test was not run in this change, and the verdict was not run against this vault's own Git history.