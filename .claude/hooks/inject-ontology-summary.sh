#!/usr/bin/env bash
# SessionStart hook — injects a summary of the ontology vault in the current
# directory into the agent context.
#
# **Compaction is covered by this same wiring, and not by PreCompact.** A
# SessionStart entry with no matcher fires for every source, including
# `compact`, and its stdout is one of the few that Claude Code adds to context
# (documented exceptions: UserPromptSubmit, UserPromptExpansion, SessionStart,
# PostModelSwitch). A PreCompact hook was wired here for one day (2026-09-01)
# on the assumption that its stdout followed the same convention; it does not.
# Its output reached the terminal transcript only, while the census the model
# actually saw after compaction came from this SessionStart entry (observed
# 2026-09-02). The duplicate was removed so the wiring says what it does.
#
# User intent (R14 rounds): "Read ontology during work and automatically record via MCP upon completion". This ensures
# the agent recognizes the vault from the very first moment of work without the user needing to say "use ontology" for every prompt.
#
# Sources, read 2026-09-02: https://code.claude.com/docs/en/hooks (exit-0
# stdout reaches context only for UserPromptSubmit, UserPromptExpansion,
# SessionStart, PostModelSwitch; SessionStart matchers include `compact`).
#
# Output convention (Claude Code hooks):
#   - exit 0 + empty stdout → silent (blocks noise in repos without vault)
#   - exit 0 + stdout content → added to agent system context (this is our path)
#   - exit ≥ 1                 → correctly ignored (not blocked)
#
# Vault location priority:
#   1. OATLAS_VAULT environment variable (explicit user setting)
#   2. <cwd>/docs/ontology  (dogfood pattern like this repo)
#   3. <cwd>/vault
#   4. If cwd itself has .md files with frontmatter `kind:`, use cwd
#   ↳ If no candidate is found, remain silent.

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

# Compact census only. Keep SessionStart output short because it is injected
# into agent context on every new session.
#
# ⚠️ **Must not remain silent when the vault is broken** (2026-08-17 observation). Previously, this line was
# `... 2>/dev/null) || exit 0` — failing to invoke the tool and **failing to read the vault** were both collapsed into silence. But the latter is the moment the session needs to know most: if a human manually adds one node (a normal path),
# it lacks a `uid:`, causing the entire graph compilation to fail, and that session **starts without receiving any ontology context**. They don't even know why it's silent.
#
# So we separate them: **if stderr exists, it means failure while reading the vault**, so speak in one line. If there is no stderr (the tool itself failed to run), remain silent as before — preserving the original convention of not adding noise to repos without a vault.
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
      # The vault was never read, so saying it will not compile blames it for
      # a missing build (observed 2026-09-26 on a vault that compiles).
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

  # The first output line is deliberately not bracketed. Codex reads a hook's
  # stdout as JSON when it looks like JSON, and a line starting with `[` looks
  # like an array: the earlier `[ontology vault @ …]` header made codex-cli
  # 0.151.0 mark this hook "SessionStart Failed" on every session (measured
  # 2026-09-02 by tracing the hook to a clean exit 0 and then removing the
  # bracket, after which the same run reported Completed). Claude Code never
  # minded, but one census format for both runtimes is cheaper than two.
  cat <<EOF
ontology vault @ ${VAULT}
$HEADLINE
$REASON
$ADVICE
EOF
  exit 0
fi

# Quick summary via Python (kind distribution + domain distribution + top hubs). Standard python3.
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
