#!/usr/bin/env bash
# SessionStart, both hosts (every source, `compact` included): prints main's red whole browser run,
# registry or Checks runs from `scripts/landing/main-health.mjs`, cached an hour; silent while green,
# never blocks. Codex entry: `.codex/hooks/main-health.sh`.
ROOT="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
SCRIPT="$ROOT/scripts/landing/main-health.mjs"
[ -f "$SCRIPT" ] && command -v node >/dev/null 2>&1 || exit 0
cd "$ROOT" && node "$SCRIPT" --session-start 2>/dev/null
exit 0
