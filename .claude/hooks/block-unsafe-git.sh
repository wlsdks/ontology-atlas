#!/usr/bin/env bash
# PreToolUse, both hosts: refuses `--no-verify`/`-n`, any force push, a push to main or master, and
# `git reset --hard`, because none can be undone and a rule file alone does not stop them.
# Heredoc bodies are data. Codex entry: `.codex/hooks/block-unsafe-git.sh`.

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

# A heredoc body is data: a commit message may quote `--no-verify`.
COMMAND_FOR_MATCH=$(COMMAND="$COMMAND" python3 - <<'PY'
import os
import re

command = os.environ.get("COMMAND", "")
out = []
skip_until = None
for line in command.splitlines():
    if skip_until is not None:
        if line.strip() == skip_until:
            skip_until = None
        continue
    out.append(line)
    match = re.search(r"<<-?\s*['\"]?([A-Za-z_][A-Za-z0-9_]*)['\"]?", line)
    if match:
        skip_until = match.group(1)
print("\n".join(out))
PY
)

START='(^|(&&|\|\||;|\|)[[:space:]]+)'
# `git -C <dir>` and `git -c key=value` come before the subcommand; without this
# the guard read `git -C ../wt push --force` as something other than a push.
GIT='git([[:space:]]+-[Cc][[:space:]]+[^[:space:];|&]+)*'
REASON=""

# ① Hook bypass — --no-verify and its shorthand -n for commit/push.
#    `-n` has different meanings in other commands, so we only look in git commit/push context.
if echo "$COMMAND_FOR_MATCH" | grep -Eq -- '--no-verify'; then
  REASON="\`--no-verify\` bypasses git hooks. A gate you can bypass is not a gate — if a hook blocks you, fix what it blocks."
elif echo "$COMMAND_FOR_MATCH" | grep -Eq "${START}${GIT}[[:space:]]+(commit|push)([[:space:]]+[^;|&]*)?[[:space:]]-n([[:space:]]|$)"; then
  REASON="\`git commit -n\` / \`git push -n\` is shorthand for \`--no-verify\`."

# ② Force push, lease included: both can delete others' commits.
elif echo "$COMMAND_FOR_MATCH" | grep -Eq "${START}${GIT}[[:space:]]+push([[:space:]]+[^;|&]*)?[[:space:]](--force|--force-with-lease|-f)([[:space:]]|=|$)"; then
  REASON="A force push deletes other people's commits. Run it only when the user explicitly asked, and never on main."

# ③ Direct push to main/master — This repo always uses PRs.
elif echo "$COMMAND_FOR_MATCH" | grep -Eq "${START}${GIT}[[:space:]]+push([[:space:]]+[^;|&]*)?([[:space:]](main|master)([[:space:]]|:|$)|:(refs/heads/)?(main|master)([[:space:]]|$))"; then
  REASON="This pushes straight to main/master. This repository always goes through a pull request — create a branch and open a PR."

# ④ reset --hard — Uncommitted work in the working tree disappears.
elif echo "$COMMAND_FOR_MATCH" | grep -Eq "${START}${GIT}[[:space:]]+reset([[:space:]]+[^;|&]*)?[[:space:]]--hard([[:space:]]|$)"; then
  REASON="\`git reset --hard\` irreversibly discards uncommitted work. Run it only when the user explicitly asked."
fi

if [[ -n "$REASON" ]]; then
  cat <<JSON
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "git safety guard: ${REASON}\n\nBasis: AGENTS.md, \"Documentation, merging, and instruction integrity\", and .claude/rules/git.md, \"Do not\".\n\nIf the user explicitly asked for this, have them run it themselves in the terminal, or disable ${ATLAS_HOOK_ENTRY:-.claude/hooks/block-unsafe-git.sh} for that one run."
  }
}
JSON
  exit 0
fi

exit 0
