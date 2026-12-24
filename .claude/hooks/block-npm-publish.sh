#!/usr/bin/env bash
# PreToolUse, both hosts: refuses a registry publish (npm, pnpm, yarn, bun, lerna, changeset) behind
# any wrapper, option or substitution, and `npm pack` without `--dry-run`; read-only npm passes.
# Codex entry: `.codex/hooks/block-npm-publish.sh`.

here="${BASH_SOURCE[0]%/*}"; [[ "$here" == "${BASH_SOURCE[0]}" ]] && here=.
judge=scripts/lib/guards/judge-shell-call.mjs
# An answer ends in a NUL. The host runs a command whose guard is late, so one that takes longer is refused.
if IFS= read -r -d '' -t 5 answer < <(exec 2>/dev/null; ulimit -t 5; node "$here/../../$judge" publish && printf '\0'); then
  printf '%s' "$answer"
  exit 0
fi

# A guard that cannot run refuses instead of letting the call through.
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s cannot check this call: node does not run here, the guard is broken, or it took longer than 5 seconds. Split a long command, or run `node %s publish </dev/null` to see why."}}\n' "${0##*/}" "$judge"
