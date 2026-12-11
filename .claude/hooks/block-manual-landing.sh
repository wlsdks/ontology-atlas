#!/usr/bin/env bash
# PreToolUse, both hosts: refuses `gh pr merge` (and the REST merge), `gh pr update-branch` and a
# non-draft `gh pr create`; each skips the lock, main merge or single CI run of `pnpm pr:land`.
# Heredoc bodies are data. Codex entry: `.codex/hooks/block-manual-landing.sh`.

set -euo pipefail

INPUT="$(cat)"

# A guard that cannot parse its input refuses instead of letting the call through.
if ! python3 -c '' >/dev/null 2>&1; then
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s cannot check this call: python3 does not run here. Fix python3 (for example mise install) and retry."}}\n' "$(basename "$0")"
  exit 0
fi

TOOL_NAME=$(printf '%s' "$INPUT" | python3 -c '
import json, sys
try:
    data = json.load(sys.stdin)
    sys.stdout.write(str(data.get("tool_name") or ""))
except Exception:
    sys.exit(0)
' 2>/dev/null || true)
if [[ "$TOOL_NAME" != "Bash" && "$TOOL_NAME" != "exec_command" && "$TOOL_NAME" != "functions.exec_command" ]]; then
  exit 0
fi

COMMAND=$(printf '%s' "$INPUT" | python3 -c '
import json, sys
try:
    data = json.load(sys.stdin)
    tool_input = data.get("tool_input") or {}
    sys.stdout.write(tool_input.get("command") or tool_input.get("cmd") or "")
except Exception:
    sys.exit(0)
' 2>/dev/null || echo "")

[[ -z "$COMMAND" ]] && exit 0

# Removes heredoc bodies and drops the statements that *are* the lander, so a PR
# body quoting `gh pr merge` and the sanctioned command itself both pass. The
# heredoc strip is the same reason the publish and git guards carry one.
MATCH=$(COMMAND="$COMMAND" python3 - <<'PY'
import os
import re

command = os.environ.get("COMMAND", "")

# 1. Heredoc bodies are data: a PR description or commit message may quote the
#    very commands this guard refuses.
lines = []
skip_until = None
for line in command.splitlines():
    if skip_until is not None:
        if line.strip() == skip_until:
            skip_until = None
        continue
    lines.append(line)
    match = re.search(r"<<-?\s*['\"]?([A-Za-z_][A-Za-z0-9_]*)['\"]?", line)
    if match:
        skip_until = match.group(1)

# 2. Split into statements and drop the sanctioned lander. It never contains the
#    refused strings, so this is the rule made explicit rather than a loophole.
SANCTIONED = re.compile(
    r"^(?:pnpm(?:\s+run)?\s+pr:(?:land|queue|ci)\b|node\s+scripts/landing/pr-land\.mjs\b)"
)
statements = [
    statement.strip()
    for statement in re.split(r"&&|\|\||;|\|", "\n".join(lines).replace("\n", ";"))
]
print("\n".join(s for s in statements if s and not SANCTIONED.match(s)))
PY
)

REASON=""
RULE=""

# ① gh pr merge — merges without waiting for the landing already in flight.
#    The REST merge endpoint is the same act by another spelling.
if echo "$MATCH" | grep -Eq -- '(^|[^[:alnum:]_-])gh[[:space:]]+pr[[:space:]]+merge([[:space:]]|$)' \
  || echo "$MATCH" | grep -Eq -- '(^|[^[:alnum:]_-])gh[[:space:]]+api([[:space:]]+[^;|&]*)?pulls/[0-9]+/merge([[:space:]]|$|[?])'; then
  RULE="gh-pr-merge"
  REASON="\`gh pr merge\` does not wait for a merge already in flight, so two merges share one window and both pay another CI round. Run \`pnpm pr:land <number>\` instead: it takes the shared merge lock, waits for the merge ahead and the required checks, merges, deletes the branch and prunes."

# ② gh pr update-branch — an unconditional CI round the lander only pays when it must.
elif echo "$MATCH" | grep -Eq -- '(^|[^[:alnum:]_-])gh[[:space:]]+pr[[:space:]]+update-branch([[:space:]]|$)'; then
  RULE="gh-pr-update-branch"
  REASON="\`gh pr update-branch\` by hand buys a CI round every time. \`pnpm pr:land <number>\` pours main into the branch itself, once, while the pull request is still a draft and a push costs nothing."

# ③ gh pr create without --draft — a ready pull request starts CI on a branch that is
#    not yet the thing being merged, which is the round the draft rule exists to save.
elif echo "$MATCH" | grep -Eq -- '(^|[^[:alnum:]_-])gh[[:space:]]+pr[[:space:]]+create([[:space:]]|$)' \
  && ! echo "$MATCH" | grep -Eq -- '(^|[[:space:]])(--draft|-d)([[:space:]]|=|$)'; then
  RULE="gh-pr-create-without-draft"
  REASON="\`gh pr create\` without \`--draft\` fires CI immediately on a branch that is not yet what will be merged. Open it with \`gh pr create --draft\`, then \`pnpm pr:land <number>\`: that merges today's main in, runs the local lanes, and marks it ready, so the one CI run measures exactly the tree that lands."
fi

if [[ -n "$REASON" ]]; then
  cat <<JSON
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "merge guard: ${REASON}\n\nBasis: .claude/rules/git.md, section \"Merging a pull request\".\n\nIf the user explicitly asked for this, have them run it themselves in the terminal, or disable ${ATLAS_HOOK_ENTRY:-.claude/hooks/block-manual-landing.sh} for that one run."
  }
}
JSON
  exit 0
fi

exit 0
