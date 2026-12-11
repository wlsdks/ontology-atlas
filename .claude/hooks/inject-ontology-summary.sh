#!/usr/bin/env bash
# SessionStart, both hosts (every source, `compact` included): prints a short census of the vault at
# $OATLAS_VAULT, ./docs/ontology, ./vault or ./ (first with `kind:` notes), or a one-line reason it
# cannot be read; silent with no vault. Codex entry: `.codex/hooks/inject-ontology-summary.sh`.

set -e

# Ask the checkout's own MCP server, from the project root. Outside a checkout there is
# nothing to ask, and the hook stays silent.
ROOT="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
CALL_TOOL="$ROOT/mcp/scripts/call-tool.mjs"
if [ ! -f "$CALL_TOOL" ]; then
  exit 0
fi

# Determine vault
VAULT=""
if [ -n "$OATLAS_VAULT" ] && [ -d "$OATLAS_VAULT" ]; then
  VAULT="$OATLAS_VAULT"
elif [ -d "$(pwd)/docs/ontology" ]; then
  VAULT="$(pwd)/docs/ontology"
elif [ -d "$(pwd)/vault" ]; then
  VAULT="$(pwd)/vault"
elif ls "$(pwd)"/*.md >/dev/null 2>&1 && grep -lq "^kind:" "$(pwd)"/*.md 2>/dev/null; then
  VAULT="$(pwd)"
fi

if [ -z "$VAULT" ]; then
  exit 0
fi

# Keep the runnable argv and the displayed shell command aligned. Quoting is
# required for vaults/checkouts whose paths contain spaces or shell syntax.
printf -v HEALTH_COMMAND '%q ' node "$CALL_TOOL" "$VAULT"
HEALTH_COMMAND+="query_ontology '{\"operation\":\"health\"}'"

# Output reaches every session's context, so it stays short. A failure with stderr is a vault
# that cannot be read and is reported; one without stderr (no tool) stays silent.
TOOL_STDERR="$(mktemp)"
trap 'rm -f "$TOOL_STDERR"' EXIT

if ! JSON=$(node "$CALL_TOOL" "$VAULT" query_ontology '{"operation":"overview"}' 2>"$TOOL_STDERR"); then
  ESC=$(printf '\033')
  REASON=$(
    sed "s/${ESC}\[[0-9;]*m//g" "$TOOL_STDERR" \
      | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' \
      | grep -v '^$' \
      | head -2
  )
  [ -z "$REASON" ] && exit 0

  # A checkout that has not built the MCP program, built it before the last pull, or whose
  # program would not start cannot answer; build it before asking health to read the vault.
  # A build that is still running only needs time.
  FIX="$HEALTH_COMMAND"
  WAIT=0
  HEADLINE="Vault will not compile — no ontology context this session."
  case "$REASON" in
    *"being built after a pull"*)
      HEADLINE="Ontology tools cannot start yet: the MCP program is being built — no ontology context this session."
      WAIT=1
      ;;
    *"does not support"*)
      HEADLINE="Ontology tools are not supported on this platform yet — no ontology context this session."
      WAIT=2
      ;;
    *"Could not start"*)
      if [ -f "$(pwd)/mcp/package.json" ]; then
        FIX="pnpm mcp:build-binary && $HEALTH_COMMAND"
      fi
      HEADLINE="Ontology tools cannot start: the MCP program would not run — no ontology context this session."
      ;;
    *"has not built it"*|*"older than this checkout"*)
      if [ -f "$(pwd)/mcp/package.json" ]; then
        FIX="pnpm mcp:build-binary && $HEALTH_COMMAND"
      fi
      # The vault was never read, so the headline must not blame it.
      HEADLINE="Ontology tools cannot start: the MCP program is not built — no ontology context this session."
      ;;
  esac
  if [ "$WAIT" = 2 ]; then
    # Nothing to run: neither a build nor the health command can help here.
    ADVICE="The MCP server has no build for this platform, so there is nothing to fix in this checkout."
  elif [ "$WAIT" = 1 ]; then
    ADVICE="Wait for the build to finish and restart the agent, then check: \`$FIX\`."
  else
    ADVICE="Fix it before trusting any ontology answer: \`$FIX\`."
  fi

  # No leading `[`: Codex parses stdout that looks like JSON and fails the hook.
  cat <<EOF
ontology vault @ ${VAULT}
$HEADLINE
$REASON
$ADVICE
EOF
  exit 0
fi

# Kind and domain distribution plus top hubs, with the standard library only.
SUMMARY=$(printf '%s' "$JSON" | ATLAS_HEALTH_COMMAND="$HEALTH_COMMAND" python3 -c "$(cat <<'PY'
import json, os, sys
try:
    d = json.load(sys.stdin)
except Exception:
    sys.exit(0)
by_kind = d.get('byKind') or {}
graph = d.get('graph') or {}
total = graph.get('nodes') or sum(by_kind.values())
if not total:
    sys.exit(0)
kinds = ', '.join(f'{k}:{v}' for k, v in sorted(by_kind.items(), key=lambda x: -x[1]))
print(f'Ontology vault: {total} nodes ({kinds}). Load details only when the task changes product/code meaning.')
unresolved = graph.get('unresolvedEdges') or 0
issues = graph.get('issues') or 0
ambiguous = graph.get('ambiguousAliases') or 0
drift = []
if unresolved:
    drift.append(f"{unresolved} unresolved edge{'s' if unresolved != 1 else ''}")
if issues:
    drift.append(f"{issues} compile issue{'s' if issues != 1 else ''}")
if ambiguous:
    drift.append(f"{ambiguous} ambiguous alias{'es' if ambiguous != 1 else ''}")
if drift:
    print('Needs attention: ' + ', '.join(drift) + ' — run `' + os.environ['ATLAS_HEALTH_COMMAND'] + '` before relying on the graph.')
PY
)" 2>/dev/null)

# Silent if empty (e.g., vault has no .md files or only readme without kind)
if [ -z "$SUMMARY" ]; then
  exit 0
fi

cat <<EOF
ontology vault @ ${VAULT}
$SUMMARY
EOF

exit 0
