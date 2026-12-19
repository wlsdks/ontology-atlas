#!/usr/bin/env bash
# PreToolUse, both hosts: refuses opening a site whose terms do not let an agent read it
# (`scripts/data/research-sources.json`), by WebFetch, a web-reading MCP tool or a shell command
# that fetches, and holds the researcher's shell to reading commands. Every session and agent here,
# the built-in web-fetch agent included. Codex entry: `.codex/hooks/block-refused-source.sh`.

here="${BASH_SOURCE[0]%/*}"; [[ "$here" == "${BASH_SOURCE[0]}" ]] && here=.
node "$here/../../scripts/lib/research/guard-tool-call.mjs" && exit 0

# A guard that cannot run refuses instead of letting the call through.
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"source guard: cannot check this call, because node does not run here or the guard is broken. Run `node scripts/lib/research/guard-tool-call.mjs` to see why, fix it and retry."}}\n'
exit 0
