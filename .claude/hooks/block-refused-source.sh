#!/usr/bin/env bash
# PreToolUse, both hosts: refuses opening a site whose terms do not let an agent read it
# (`scripts/data/research-sources.json`), by WebFetch, a web-reading MCP tool or a shell command
# that fetches, and holds the web-researcher's shell to reading commands. Every session and agent here,
# the built-in web-fetch agent included. Codex entry: `.codex/hooks/block-refused-source.sh`.

here="${BASH_SOURCE[0]%/*}"; [[ "$here" == "${BASH_SOURCE[0]}" ]] && here=.
call="$(cat)"
node "$here/../../scripts/lib/research/guard-tool-call.mjs" <<<"$call" && exit 0

# A guard that cannot run refuses what could reach the web. Any other shell command still runs, or a
# half-merged guard would take away the shell that repairs it.
if [[ "$call" =~ \"tool_name\":[[:space:]]*\"(Bash|Monitor|exec_command|functions\.exec_command)\" && ! "$call" =~ \"agent_type\":[[:space:]]*\"web-researcher\" ]] \
  && ! grep -qiE 'https?|www|curl|wget|yt[-_]dlp|lynx|urllib|requests|fetch' <<<"$call"; then
  exit 0
fi
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"source guard: cannot check this call, because node does not run here or the guard is broken. Run `node scripts/lib/research/guard-tool-call.mjs` to see why, fix it and retry."}}\n'
exit 0
