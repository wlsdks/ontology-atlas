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

Shows the open vault folder's own Git status and history, and takes snapshot commits of it, so a change to recorded meaning stays inspectable as an ordinary diff.

## Includes
- Status and history for the vault folder, and snapshot commits scoped to it.
- Reading a past version of a meaning file as it stood at a commit.

## Excludes
- The analyzed product repository's own history; this is the meaning record's history, not the code's.
- Branching, merging, pushing, or any remote operation.

## Uncertainty
- Read from `src/views/git/`, `src/widgets/atlas-git-panel/` and `src-tauri/src/git.rs` with its `src-tauri/src/git/` modules by name. Git runs only in the installed app, through the native bridge. No commit or snapshot was taken during this scan.
- The MCP server no longer offers Git: `git_status`, `git_history` and `git_snapshot` answer `tool_retired` since the server moved to Rust (`src-tauri/crates/mcp-server/src/surface.rs`), so this capability is the app's alone.
- Re-read 2026-12-12 where `AtlasGitPanel.tsx` took the shared page frame, so its body edges match the page title's; what it shows and writes is unchanged.