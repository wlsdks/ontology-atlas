#!/usr/bin/env bash
# SessionStart, both hosts (every source, `compact` included): prints main's red whole browser run,
# registry or Checks runs from `scripts/landing/main-health.mjs`, cached an hour; silent while green,
# never blocks. Then names the finished worktrees and idle build folders on this computer, if any
# (`scripts/worktrees/clean-worktrees.mjs`, under a second), and macOS's file-change service when it is
# overgrown (`scripts/worktrees/file-notice-service.mjs`). Codex entry: `.codex/hooks/main-health.sh`.
ROOT="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
command -v node >/dev/null 2>&1 && cd "$ROOT" || exit 0
for SCRIPT in scripts/landing/main-health.mjs scripts/worktrees/clean-worktrees.mjs scripts/worktrees/file-notice-service.mjs; do
  [ -f "$SCRIPT" ] && node "$SCRIPT" --session-start 2>/dev/null
done
exit 0
