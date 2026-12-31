---
uid: e36aaa84-c19c-4001-bd51-b53803c86d3c
slug: elements/git-evidence-dating
kind: element
title: Git evidence dating
display_en: Git evidence dating
display_ko: Git 근거 시점 확인
domain: domains/code-evidence
path: src-tauri/crates/vault-validation/src/evidence_drift.rs
created_by: "agent:claude-code"
dependencies: [elements/evidence-verdict-rule]
relation_notes: { elements/evidence-verdict-rule: "You asked me to turn imports I actually witnessed into dependencies: src-tauri/crates/vault-validation/src/evidence_drift.rs imports `judge_evidence` from `crate::evidence_verdict`, so the dates and the verdict cannot disagree." }
---

Dates cited source files and concept documents from their respective Git histories so a shared rule can compare evidence changes with recorded meaning.

## Includes
- Bounded date reads with distinct vault-document and source-path maps. The native commands in `src-tauri/crates/document-recheck/src/evidence.rs` and the MCP server share one dater, `date_paths` in `src-tauri/crates/source-scan/src/path_dating.rs`; the server reaches it from `src-tauri/crates/vault-validation/src/evidence_drift.rs` through `kept_history.rs`.
- Dates are kept while history stands. The app dates a whole open folder at once (`src-tauri/crates/document-recheck/src/evidence/folder_history.rs`) and keeps the dates in `src-tauri/crates/document-recheck/src/kept_dates.rs`: a save walks no history, a new path walks for that path, and after a commit, checkout or rebase only the commits between the two are read, followed as Git follows a path through merges (`src-tauri/crates/carried-history`, `src-tauri/crates/source-scan/src/carried_dates.rs`). A path they leave open is asked anew, and a graft, a replacement ref or a deepened clone reads every date again. The next run of the app begins from what the last one left in the folder's index.
- Explicit unknowns: a branch with no commit and a path older than the window leave the date empty, and so does a `git log` that cannot finish while the app dates a whole folder. Where single paths are dated, a failed read is an error, and `validate_vault` answers `checked: false` with `git-read-failed`.

## Code since the last check
- A date does not tell code merged after a check, nor a check that came in by a squash. So `src-tauri/crates/document-recheck/src/evidence/checked_code.rs` tells which cited files differ between `HEAD` and the commit a document was last checked at: the answer's commit on the branch `atlas/recheck`, else the one the document's `evidence_checked:` line names, unless the commit that dates the document already had that line.
- All commits are compared in one run of Git, kept while history stands. Code in a connected repository, and the MCP server, go by dates.

## Excludes
- Accepting meaning or choosing the freshness verdict; the shared evidence rule owns that comparison.
- Rebinding a project, changing source files or using filesystem modification time as committed evidence.

## Uncertainty
- Controlled separate-repository fixtures exercise the native comparison; they do not establish correctness for every repository or accepted business meaning. The historical 75-percent missed-impact reduction was not reproduced in this campaign.
- The binding-checked command that dated through the project's recorded source folder lost its only screen with the Analysis screen on 2026-11-15 and was removed on 2026-12-15; nothing now compares a picked folder with the bound one before dating.
