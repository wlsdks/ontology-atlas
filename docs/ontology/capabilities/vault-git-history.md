---
uid: 0ec083fe-79bd-4118-97a6-7bf411a9d0c9
slug: capabilities/vault-git-history
kind: capability
title: Vault Git history
display_en: Vault Git history
display_ko: 온톨로지 폴더 Git 이력
domain: domains/human-workbench
elements: []
path: src/widgets/atlas-git-panel/ui/AtlasGitPanel.tsx
created_by: "agent:claude-code"
---

Reads the open folder's part of the repository's Git history by concept and document, and restores one document to an earlier version, so a change to recorded meaning stays inspectable as an ordinary diff.

A restore is refused when the older version has another `uid` or `slug`, because other documents link to the present one (`src-tauri/crates/git-review/src/document.rs:L493-L504`).

## Includes
- Uncommitted changes and past commits, each by the concepts and documents it changed.
- One document's own history.
- Restoring one document, or discarding its uncommitted change.

## Excludes
- Committing, fetching, pulling and pushing: `capabilities/repository-source-control`.
- Files outside the open folder.

## Uncertainty
- Read from `src/views/git/`, `src/widgets/atlas-git-panel/` and `src-tauri/crates/git-review/src/document.rs`. Git runs only in the installed app.
- The MCP server offers no Git: `git_status`, `git_history` and `git_snapshot` answer `tool_retired` (`src-tauri/crates/mcp-server/src/surface.rs`).
