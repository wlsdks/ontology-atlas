#!/usr/bin/env bash
# SessionStart hook: puts main's health in front of the agent before it starts work.
#
# The newest whole browser run, the post-merge ACP registry check and the post-merge Checks run report
# only on GitHub, and their warnings reached nothing but a landing log and a train body. A red whole
# run on 2026-11-29 went unread until the 2.8.0 release needed a green whole run, and a day of failures
# had piled up behind it. `scripts/landing/main-health.mjs --session-start` keeps the answer for an
# hour, so parallel sessions ask GitHub once, and prints nothing while main is green. Like the
# vault census, it runs for every source, `compact` included, so the warning survives compaction.
#
# Never blocks a session: no checkout, no node or no GitHub answer all mean silence and exit 0.
ROOT="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
SCRIPT="$ROOT/scripts/landing/main-health.mjs"
[ -f "$SCRIPT" ] && command -v node >/dev/null 2>&1 || exit 0
cd "$ROOT" && node "$SCRIPT" --session-start 2>/dev/null
exit 0
