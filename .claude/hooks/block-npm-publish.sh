#!/usr/bin/env bash
# PreToolUse, both hosts: refuses a registry publish (npm, pnpm, yarn, bun, lerna, changeset) behind
# any wrapper, option or substitution, and `npm pack` without `--dry-run`; read-only npm passes.
# Codex entry: `.codex/hooks/block-npm-publish.sh`.

here="${BASH_SOURCE[0]%/*}"; [[ "$here" == "${BASH_SOURCE[0]}" ]] && here=.
judge=scripts/lib/guards/judge-shell-call.mjs
node "$here/../../$judge" publish && exit 0

# A guard that cannot run refuses instead of letting the call through.
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s cannot check this call: node does not run here, or the guard is broken. Run `node %s publish </dev/null` to see why, fix it and retry."}}\n' "${0##*/}" "$judge"
