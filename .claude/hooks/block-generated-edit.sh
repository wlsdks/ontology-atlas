#!/usr/bin/env bash
# PreToolUse, both hosts: refuses an editor edit to `pnpm docs-vault:build` output, read from
# Claude's `file_path` or a Codex `apply_patch` envelope (one generated target refuses the patch).
# Bash, and so the build itself, passes. Codex entry: `.codex/hooks/block-generated-edit.sh`.

set -euo pipefail

INPUT="$(cat)"

# A guard that cannot parse its input refuses instead of letting the call through.
if ! python3 -c '' >/dev/null 2>&1; then
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s cannot check this call: python3 does not run here. Fix python3 (for example mise install) and retry."}}\n' "$(basename "$0")"
  exit 0
fi

VERDICT=$(printf '%s' "$INPUT" | python3 -c '
import json, re, sys

GENERATED_PREFIXES = (
    "src/entities/docs-vault/data/",
    "public/docs-vault/",
)

try:
    data = json.load(sys.stdin)
except Exception:
    sys.exit(0)

tool = str(data.get("tool_name") or "")
if tool not in {"Edit", "Write", "NotebookEdit", "MultiEdit", "apply_patch", "functions.apply_patch"}:
    sys.exit(0)

tool_input = data.get("tool_input") or {}
paths = [
    value
    for value in (tool_input.get("file_path"), tool_input.get("path"))
    if isinstance(value, str) and value
]
command = tool_input.get("command")
if isinstance(command, str) and command:
    paths.extend(re.findall(r"^\*\*\* (?:Add|Update|Delete) File: (.+)$", command, re.M))

# An absolute path matches as a repository-relative prefix.
for raw_path in paths:
    normalized = raw_path.strip().replace("\\", "/")
    for prefix in GENERATED_PREFIXES:
        idx = normalized.find(prefix)
        if idx != -1 and (idx == 0 or normalized[idx - 1] == "/"):
            sys.stdout.write(prefix)
            sys.exit(0)
' 2>/dev/null || true)

if [[ -n "$VERDICT" ]]; then
  cat <<JSON
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "Generated-output guard: \`${VERDICT}\` is written by \`pnpm docs-vault:build\`, so it is never hand-edited.\n\nEdit the input instead (\`docs/**/*.md\` for content, \`scripts/docs-vault/build-docs-vault.mjs\` for how it is generated), then run \`pnpm docs-vault:build\`.\n\nThe output is untracked, so a merge does not conflict on it. A branch from before that change runs \`pnpm docs-vault:resolve-conflicts -- --dry-run\`, then its write mode (docs/records/README.md, \"Worktrees and old branches\")."
  }
}
JSON
  exit 0
fi

exit 0
