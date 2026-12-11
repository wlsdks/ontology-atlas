#!/usr/bin/env bash
# PreToolUse, Codex only (Claude uses `permissions.deny`): refuses shell reads of the `.env` names
# `.gitignore` lists and the key files `.claude/settings.json` denies; `.env.example` stays readable.
# A reader that opens the file itself (`node -e`) is invisible to it; only an OS sandbox closes that.

set -euo pipefail

INPUT="$(cat)"

# A guard that cannot parse its input refuses instead of letting the call through.
if ! python3 -c '' >/dev/null 2>&1; then
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s cannot check this call: python3 does not run here. Fix python3 (for example mise install) and retry."}}\n' "$(basename "$0")"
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

[[ -n "$COMMAND" ]] || exit 0

REPO_ROOT="${CODEX_PROJECT_DIR:-$(pwd)}"
GITIGNORE="$REPO_ROOT/.gitignore"
[[ -f "$GITIGNORE" ]] || exit 0

VERDICT=$(COMMAND="$COMMAND" GITIGNORE="$GITIGNORE" python3 - <<'PY'
import os
import re
import sys

command = os.environ.get("COMMAND", "")

# A heredoc body is data, not a command. The publish and Git guards strip it the
# same way; without this a commit message quoting `cat .env` would be refused.
lines = []
skip_until = None
for line in command.splitlines():
    if skip_until is not None:
        if line.strip() == skip_until:
            skip_until = None
        continue
    lines.append(line)
    opened = re.search(r"<<-?\s*['\"]?([A-Za-z_][A-Za-z0-9_]*)['\"]?", line)
    if opened:
        skip_until = opened.group(1)
command = "\n".join(lines)

secrets = []
with open(os.environ["GITIGNORE"], encoding="utf-8") as handle:
    for raw in handle:
        entry = raw.strip()
        if re.fullmatch(r"\.env(\.[A-Za-z0-9._-]+)?", entry):
            secrets.append(entry)

# Readers only: the harm is a value reaching the transcript, and `cp .env.example .env.local`
# is a setup step, so `cp`, `tee` and `install` pass.
READERS = (
    "cat", "bat", "head", "tail", "less", "more", "sed", "awk", "strings",
    "xxd", "od", "grep", "rg", "nl", "cut", "sort", "uniq", "base64", "openssl",
)
reader = "|".join(READERS)
# \x60 is a backtick. Written as an escape because this heredoc sits inside a
# command substitution, where a literal backtick derails the shell parser.
start = r"(?:^|(?:&&|\|\||;|\||\$\(|\x60)[ \t]*)"

for name in secrets:
    quoted = re.escape(name)
    # The name must appear as its own path argument: `.env`, `./.env`,
    # `some/dir/.env`. `.env.example` therefore never matches `.env`.
    target = rf"(?:[^\s'\"]*/)?{quoted}(?=$|[\s'\";|&)])"
    if re.search(rf"{start}(?:{reader})\b[^\n;|&]*?{target}", command):
        print(name)
        sys.exit(0)

# The key material and credential stores Claude's permissions.deny names;
# scripts/harness/claude-hooks.test.mjs holds the two lists to each other.
home = r"(?:~|\$HOME|\$\{HOME\}|/Users/[^/\s'\"]+|/home/[^/\s'\"]+)"
KEY_FILES = (
    r"[^\s'\";|&)]*\.(?:p8|p12|key|pem)",
    r"(?:[^\s'\";|&)]*/)?id_(?:rsa|ed25519|ecdsa)[^\s'\";|&)]*",
    rf"{home}/\.(?:ontology-atlas-signing|config/gh|aws|ssh)(?:/[^\s'\";|&)]*)?",
    rf"{home}/\.(?:npmrc|netrc)",
)
for target in KEY_FILES:
    found = re.search(rf"{start}(?:{reader})\b[^\n;|&]*?({target})(?=$|[\s'\";|&)])", command)
    if found:
        print(re.sub(r"[^A-Za-z0-9._/~$@+{}-]", "", found.group(1)))
        sys.exit(0)
PY
) || VERDICT=""

[[ -n "$VERDICT" ]] || exit 0

cat <<JSON
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "secret read guard: this command reads \`${VERDICT}\`, which this repository treats as a secret (an env file .gitignore names, key material, or a credential store).\n\nBasis: .claude/rules/local-first.md, section \"Security\" — never scan password, credential or key files. A value read into a transcript has left the machine.\n\nIf you need the shape of the configuration rather than its values, read \`.env.example\`, which is tracked for exactly that. If the user explicitly asked for this, have them run it themselves in the terminal."
  }
}
JSON
exit 0
