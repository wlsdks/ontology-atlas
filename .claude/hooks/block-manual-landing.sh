#!/usr/bin/env bash
# PreToolUse, both hosts: refuses `gh pr merge` (and the REST merge), `gh pr update-branch` and a
# non-draft `gh pr create`; each skips the lock, main merge or single CI run of `pnpm pr:land`.
# Codex entry: `.codex/hooks/block-manual-landing.sh`.

here="${BASH_SOURCE[0]%/*}"; [[ "$here" == "${BASH_SOURCE[0]}" ]] && here=.
judge=scripts/lib/guards/judge-shell-call.mjs
node "$here/../../$judge" landing && exit 0

# A guard that cannot run refuses instead of letting the call through.
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s cannot check this call: node does not run here, or the guard is broken. Run `node %s landing </dev/null` to see why, fix it and retry."}}\n' "${0##*/}" "$judge"
