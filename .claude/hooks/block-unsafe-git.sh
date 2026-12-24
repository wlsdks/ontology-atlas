#!/usr/bin/env bash
# PreToolUse, both hosts: refuses `--no-verify`/`-n` and another `core.hooksPath`, any force push, a push
# to main or master (also a plain one while it is checked out), and `git reset --hard`, because none can
# be undone and a rule file alone does not stop them. It judges the words Git would get, read through
# quotes, options, wrappers and `bash -c`. Codex entry: `.codex/hooks/block-unsafe-git.sh`.

here="${BASH_SOURCE[0]%/*}"; [[ "$here" == "${BASH_SOURCE[0]}" ]] && here=.
judge=scripts/lib/guards/judge-shell-call.mjs
# An answer ends in a NUL. The host runs a command whose guard is late, so one that takes longer is refused.
if IFS= read -r -d '' -t 5 answer < <(exec 2>/dev/null; ulimit -t 5; node "$here/../../$judge" git && printf '\0'); then
  printf '%s' "$answer"
  exit 0
fi

# A guard that cannot run refuses instead of letting the call through.
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s cannot check this call: node does not run here, the guard is broken, or it took longer than 5 seconds. Split a long command, or run `node %s git </dev/null` to see why."}}\n' "${0##*/}" "$judge"
