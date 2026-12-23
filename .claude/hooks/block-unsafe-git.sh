#!/usr/bin/env bash
# PreToolUse, both hosts: refuses `--no-verify`/`-n` and another `core.hooksPath`, any force push, a push
# to main or master (also a plain one while it is checked out), and `git reset --hard`, because none can
# be undone and a rule file alone does not stop them. It judges the words Git would get, read through
# quotes, options, wrappers and `bash -c`. Codex entry: `.codex/hooks/block-unsafe-git.sh`.

here="${BASH_SOURCE[0]%/*}"; [[ "$here" == "${BASH_SOURCE[0]}" ]] && here=.
judge=scripts/lib/guards/judge-shell-call.mjs
node "$here/../../$judge" git && exit 0

# A guard that cannot run refuses instead of letting the call through.
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s cannot check this call: node does not run here, or the guard is broken. Run `node %s git </dev/null` to see why, fix it and retry."}}\n' "${0##*/}" "$judge"
