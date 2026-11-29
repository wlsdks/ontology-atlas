#!/usr/bin/env bash
# SessionStart hook: puts main's health in front of the agent before it starts work.
#
# The Codex adaptation of `.claude/hooks/main-health.sh`, whose header says why. Codex runs hooks
# from the session's working directory, so the checkout root comes from Git rather than
# `CLAUDE_PROJECT_DIR`. Codex adds SessionStart stdout to the model's developer context, as it does
# for the vault census in `inject-ontology-summary.sh`.
#
# Never blocks a session: no checkout, no node or no GitHub answer all mean silence and exit 0.
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
SCRIPT="$ROOT/scripts/landing/main-health.mjs"
[ -f "$SCRIPT" ] && command -v node >/dev/null 2>&1 || exit 0
cd "$ROOT" && node "$SCRIPT" --session-start 2>/dev/null
exit 0
