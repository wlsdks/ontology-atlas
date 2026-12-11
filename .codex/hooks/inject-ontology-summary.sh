#!/usr/bin/env bash
# Codex entry for `.claude/hooks/inject-ontology-summary.sh`, the one implementation, which reads both hosts'
# payloads. Codex sets no project variable, so the shared script finds the root itself.
here="${BASH_SOURCE[0]%/*}"; [[ "$here" == "${BASH_SOURCE[0]}" ]] && here=.
unset CLAUDE_PROJECT_DIR
ATLAS_HOOK_ENTRY=.codex/hooks/inject-ontology-summary.sh exec bash "$here/../../.claude/hooks/inject-ontology-summary.sh"
