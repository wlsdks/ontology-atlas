#!/usr/bin/env bash
# PreToolUse, both hosts: refuses `gh pr merge` (and the REST merge), `gh pr update-branch` and a
# non-draft `gh pr create`; each skips the checks on the trial merge or the single CI run of `pnpm pr:land`.
# Codex entry: `.codex/hooks/block-manual-landing.sh`.

here="${BASH_SOURCE[0]%/*}"; [[ "$here" == "${BASH_SOURCE[0]}" ]] && here=.
judge=scripts/lib/guards/judge-shell-call.mjs
# An answer ends in a NUL. The host runs a command whose guard is late, so one that takes longer is refused.
if IFS= read -r -d '' -t 5 answer < <(exec 2>/dev/null; ulimit -t 5; node "$here/../../$judge" landing && printf '\0'); then
  printf '%s' "$answer"
  exit 0
fi

# A guard that cannot run refuses instead of letting the call through.
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s cannot check this call: node does not run here, the guard is broken, or it took longer than 5 seconds. Split a long command, or run `node %s landing </dev/null` to see why."}}\n' "${0##*/}" "$judge"
