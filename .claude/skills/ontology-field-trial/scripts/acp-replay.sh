#!/usr/bin/env bash
#
# Headless replay of the app's "build a first ontology from my code" door.
#
# The door is three things the app puts together: the vault MCP bound to one
# folder, the session's appended handoff, and the first-run instruction sent as
# the person's own turn. This script assembles the same three outside the app so
# a construction-rule change can be measured without a window, a build, or a
# person clicking. What it cannot reproduce is the permission card: a headless
# run replaces it with an allow-list, so every write here is pre-approved. Say
# that in the ledger; do not report the run as proof that the card holds.
#
# The two prompt texts are read out of the app source at run time. Copying them
# into this file would let the trial keep measuring a wording the app no longer
# sends, which is the one failure that makes every number below meaningless.
#
# usage: acp-replay.sh <target-repo> [--model opus] [--out <dir>] [--starter]
set -euo pipefail

die() { printf 'acp-replay: %s\n' "$1" >&2; exit 1; }

target=""
model="opus"
starter=0
out=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --model) [ "$#" -ge 2 ] || die "--model needs a value"; model="$2"; shift 2 ;;
    --out) [ "$#" -ge 2 ] || die "--out needs a value"; out="$2"; shift 2 ;;
    --starter) starter=1; shift ;;
    -h|--help) sed -n '3,18p' "$0"; exit 0 ;;
    --*) die "unknown option $1" ;;
    *) [ -z "$target" ] || die "only one target repository"; target="$1"; shift ;;
  esac
done
[ -n "$target" ] || die "usage: acp-replay.sh <target-repo> [--model opus] [--out <dir>] [--starter]"
[ -d "$target" ] || die "no such folder: $target"
target="$(cd "$target" && pwd)"

# The repository root is found by walking up from this script, so the trial can
# be started from anywhere and still bind the source MCP of this checkout.
repo_root="$(cd "$(dirname "$0")" && pwd)"
while [ "$repo_root" != "/" ] && [ ! -f "$repo_root/mcp/src/index.js" ]; do
  repo_root="$(dirname "$repo_root")"
done
[ -f "$repo_root/mcp/src/index.js" ] || die "could not find mcp/src/index.js above $0"

command -v claude >/dev/null 2>&1 || die "the agent command 'claude' is not on PATH"
command -v node >/dev/null 2>&1 || die "node is not on PATH"

vault="$target/atlas"
# The app's "build from code" door creates an EMPTY atlas folder (it writes no
# starter nodes; `use-build-from-code.ts` only mkdirs). Planting the starter
# example domain, capability and element here let two Opus builds on unfamiliar
# repositories (2026-09-22) leave them in the finished map without a word.
# Pass --starter to reproduce the "start fresh" door instead: the app's starter
# files, each node given a fresh uid as the app does.
if [ ! -d "$vault" ]; then
  if [ "$starter" = "1" ]; then
    node --input-type=module -e '
      import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
      import { dirname, join } from "node:path";
      import { randomUUID } from "node:crypto";
      const [from, to] = process.argv.slice(1);
      for (const relative of readdirSync(from, { recursive: true })) {
        const source = join(from, relative);
        if (!statSync(source).isFile()) continue;
        const text = readFileSync(source, "utf8");
        const target = join(to, relative);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, /^kind:\s*\S/m.test(text) ? text.replace(/^---\n/, `---\nuid: ${randomUUID()}\n`) : text);
      }
    ' "$repo_root/templates/starter-vault/en" "$vault"
  else
    mkdir -p "$vault"
  fi
fi

if [ -z "$out" ]; then
  out="${TMPDIR:-/tmp}/atlas-acp-replay-$(basename "$target")-$(date +%Y%m%d-%H%M%S)"
fi
mkdir -p "$out"
# A reused --out must not lend an earlier run's turns to this one.
rm -f "$out"/turn-one.* "$out"/turn-two.* "$out"/replay.json
printf 'acp-replay: target %s\nacp-replay: vault  %s\nacp-replay: output %s\n' "$target" "$vault" "$out"

node -e '
const [cfg, server, vault, repo] = process.argv.slice(1);
require("node:fs").writeFileSync(cfg, JSON.stringify({
  mcpServers: { "atlas-vault": { command: process.execPath, args: [server], env: { OATLAS_VAULT: vault, OATLAS_REPO_ROOT: repo } } },
}, null, 1));
' "$out/mcp.json" "$repo_root/mcp/src/index.js" "$vault" "$target"

# ---------------------------------------------------------------------------
# The two prompts, read from the app source. A shape change is a hard stop.
# ---------------------------------------------------------------------------
node --input-type=module - "$repo_root" "$target" "$out" <<'EXTRACT'
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [repoRoot, targetRoot, outDir] = process.argv.slice(2);
const { constructionPrompts } = await import(pathToFileURL(join(repoRoot, 'scripts/lib/benchmark/construction-prompts.mjs')));
const { handoff, firstTurn } = constructionPrompts(repoRoot, targetRoot);
writeFileSync(join(outDir, 'handoff.txt'), handoff);
writeFileSync(join(outDir, 'turn-one.txt'), firstTurn);
console.log(`acp-replay: handoff ${handoff.length} characters, door instruction ${firstTurn.length} characters`);
EXTRACT

# ---------------------------------------------------------------------------
# The two turns. The environment variables are cleared because a session
# launched from inside an agent inherits them and reports the wrong entrypoint.
# ---------------------------------------------------------------------------
unset CLAUDECODE CLAUDE_CODE_ENTRYPOINT || true
cd "$target"

# The app's session reaches the vault through Atlas tools only. Built-in tools are
# limited to ToolSearch (it loads the deferred MCP schemas) and anything else that
# would need permission is refused, so a build cannot shell out around a refusal.
allowed="mcp__atlas-vault__*"
builtins="ToolSearch"
started=$(date +%s)

# <prefix>.jsonl -> <prefix>.json (the final result record) and <prefix>.tools.json
# (tool name -> call count, every read_source call's file and mode, every
# analyze_repo_structure sourceReads selector, which is how a build reads code,
# how many finalize_project_meaning calls succeeded, and every call to a tool
# outside Atlas).
extract_result() {
  node -e '
const { readFileSync, writeFileSync } = require("node:fs");
const prefix = process.argv[1];
let result = null;
const calls = {};
const reads = [];
const sourceReads = [];
const foreign = [];
const finalizeIds = new Set();
let finalizeOk = 0;
for (const line of readFileSync(`${prefix}.jsonl`, "utf8").split("\n")) {
  if (!line.trim()) continue;
  let event;
  try { event = JSON.parse(line); } catch { continue; }
  if (event.type === "result") result = event;
  const content = event.type === "assistant" ? event.message?.content : null;
  for (const block of Array.isArray(content) ? content : []) {
    if (block.type !== "tool_use") continue;
    const raw = String(block.name);
    if (!raw.startsWith("mcp__atlas-vault__") && raw !== "ToolSearch") foreign.push(raw);
    if (raw.endsWith("__finalize_project_meaning")) finalizeIds.add(block.id);
    const name = raw.replace(/^mcp__[^_]+(?:_[^_]+)*__/, "");
    calls[name] = (calls[name] ?? 0) + 1;
    if (/read_source$/.test(String(block.name))) {
      reads.push({ path: block.input?.path ?? null, mode: block.input?.mode ?? "text" });
    }
    if (/analyze_repo_structure$/.test(raw)) {
      for (const read of Array.isArray(block.input?.sourceReads) ? block.input.sourceReads : []) {
        sourceReads.push(read?.mode === "outline"
          ? { path: read.path ?? null, mode: "outline" }
          : read?.symbol
            ? { path: read.path ?? null, symbol: read.symbol }
            : { path: read?.path ?? null, startLine: read?.startLine ?? null, maxLines: read?.maxLines ?? null });
      }
    }
  }
  const returned = event.type === "user" ? event.message?.content : null;
  for (const block of Array.isArray(returned) ? returned : []) {
    if (block.type === "tool_result" && finalizeIds.has(block.tool_use_id) && !block.is_error) finalizeOk += 1;
  }
}
writeFileSync(`${prefix}.json`, result ? JSON.stringify(result) : "");
writeFileSync(`${prefix}.tools.json`, JSON.stringify({ calls, reads, sourceReads, finalizeOk, foreign }, null, 2));
' "$1"
}

printf 'acp-replay: turn one (the door instruction)\n'
# stream-json keeps every tool call in turn-<n>.jsonl; the last `result` line is
# the same record --output-format json would have written, saved as turn-<n>.json.
# Kept because the 2026-09-23 Rust row could not say whether the builder had
# outlined a file it cited: the result record alone does not carry tool calls.
claude -p "$(cat "$out/turn-one.txt")" \
  --model "$model" --max-turns 80 --output-format stream-json --verbose \
  --mcp-config "$out/mcp.json" --strict-mcp-config --allowedTools "$allowed" \
  --tools "$builtins" --permission-mode dontAsk \
  --append-system-prompt "$(cat "$out/handoff.txt")" \
  > "$out/turn-one.jsonl" 2> "$out/turn-one.err" || true
extract_result "$out/turn-one"

session=$(node -e '
const data = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
if (!data.session_id) { console.error("acp-replay: turn one returned no session id"); process.exit(1); }
console.log(data.session_id);
' "$out/turn-one.json")

# The door asks for the whole build in one run, so the person's "go ahead" turn is
# sent only when turn one stopped before finalizing (it asked, or ran out).
if node -e '
const { finalizeOk } = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
process.exit(finalizeOk > 0 ? 0 : 1);
' "$out/turn-one.tools.json"; then
  printf 'acp-replay: turn one finalized the map; no second turn\n'
else
  printf 'acp-replay: turn two (the person says go ahead), session %s\n' "$session"
  claude -p "Yes. Go ahead and build all of it exactly as you proposed, and finish the job in this turn: create the nodes and relations, bind the code folder, validate, and tell me what the vault now holds." \
    --resume "$session" \
    --model "$model" --max-turns 120 --output-format stream-json --verbose \
    --mcp-config "$out/mcp.json" --strict-mcp-config --allowedTools "$allowed" \
  --tools "$builtins" --permission-mode dontAsk \
    --append-system-prompt "$(cat "$out/handoff.txt")" \
    > "$out/turn-two.jsonl" 2> "$out/turn-two.err" || true
  extract_result "$out/turn-two"
fi

elapsed=$(( $(date +%s) - started ))

node -e '
const { readFileSync, writeFileSync, readdirSync, existsSync } = require("node:fs");
const [outDir, vault, target, model, elapsed] = process.argv.slice(1);
const turn = (name) => {
  try { return JSON.parse(readFileSync(`${outDir}/${name}.json`, "utf8")); } catch { return null; }
};
const summarise = (data) => data && ({
  session_id: data.session_id ?? null,
  num_turns: data.num_turns ?? null,
  total_cost_usd: data.total_cost_usd ?? null,
  duration_ms: data.duration_ms ?? null,
  is_error: data.is_error ?? null,
});
const one = turn("turn-one");
const two = turn("turn-two");
const byKind = {};
if (existsSync(vault)) {
  for (const entry of readdirSync(vault, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory()) {
      byKind[entry.name] = readdirSync(`${vault}/${entry.name}`).filter((f) => f.endsWith(".md")).length;
      continue;
    }
    // Project and document nodes live at the vault root; count them by their kind.
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const head = readFileSync(`${vault}/${entry.name}`, "utf8").slice(0, 4096);
    const kind = /^---\n[\s\S]*?^kind:\s*"?([\w-]+)/m.exec(head)?.[1];
    if (kind && kind !== "vault-readme") byKind[kind] = (byKind[kind] ?? 0) + 1;
  }
}
const tools = (name) => {
  try { return JSON.parse(readFileSync(`${outDir}/${name}.tools.json`, "utf8")); } catch { return null; }
};
const oneTools = tools("turn-one");
const twoTools = tools("turn-two");
// The calls of both turns, so a build finished in turn one counts as finished.
const allCalls = {};
for (const t of [oneTools, twoTools]) {
  for (const [name, n] of Object.entries(t?.calls ?? {})) allCalls[name] = (allCalls[name] ?? 0) + n;
}
const traced = Boolean(oneTools || twoTools);
// The tool trace decides; the wording of the final answer only stands in when
// the trace is missing (the 2026-09-23 Rust run finalized and said "finalization").
const lastText = typeof two?.result === "string" ? two.result : typeof one?.result === "string" ? one.result : "";
// A refused finalize is not a finished build: only a successful call counts.
const finalized = traced
  ? (oneTools?.finalizeOk ?? 0) + (twoTools?.finalizeOk ?? 0) > 0
  : lastText.includes("finalize_project_meaning") || /finali[sz]/i.test(lastText);
const foreign = [...(oneTools?.foreign ?? []), ...(twoTools?.foreign ?? [])];
const report = {
  target, vault, model,
  wallClockSeconds: Number(elapsed),
  turns: { one: summarise(one), two: summarise(two) },
  nodesByKindFolder: byKind,
  finalized,
  toolCalls: traced ? allCalls : null,
  foreignToolCalls: foreign,
};
writeFileSync(`${outDir}/replay.json`, JSON.stringify(report, null, 1));
const cost = (t) => (t?.total_cost_usd == null ? "?" : `$${t.total_cost_usd.toFixed(2)}`);
const secs = (t) => (t?.duration_ms == null ? "?" : `${Math.round(t.duration_ms / 1000)}s`);
const total = [one, two].reduce((sum, t) => sum + (t?.total_cost_usd ?? 0), 0);
const nodes = Object.values(byKind).reduce((sum, n) => sum + n, 0);
console.log("");
console.log(`  target        ${target}`);
console.log(`  model         ${model}`);
console.log(`  turn one      ${one?.num_turns ?? "?"} agent turns, ${secs(one)}, ${cost(one)}`);
console.log(two ? `  turn two      ${two.num_turns ?? "?"} agent turns, ${secs(two)}, ${cost(two)}` : "  turn two      not sent: turn one finalized");
console.log(`  wall clock    ${elapsed}s      total $${total.toFixed(2)}`);
console.log(`  vault         ${nodes} nodes — ${Object.entries(byKind).map(([k, n]) => `${k} ${n}`).join(", ") || "empty"}`);
console.log(`  finished      ${finalized ? (traced ? "finalize_project_meaning succeeded" : "the final answer speaks of finalizing the project meaning") : (traced ? "finalize_project_meaning never succeeded — the build stopped short" : "the final answer never mentions finalizing — the build stopped short")}`);
if (traced) {
  const reads = [...(oneTools?.reads ?? []), ...(twoTools?.reads ?? [])];
  const outlines = reads.filter((r) => r.mode === "outline").length;
  const surveyReads = [...(oneTools?.sourceReads ?? []), ...(twoTools?.sourceReads ?? [])];
  const surveyOutlines = surveyReads.filter((r) => r.mode === "outline").length;
  console.log(`  reads         ${surveyReads.length} survey source reads (${surveyOutlines} outlines), ${reads.length} read_source calls (${outlines} outlines)`);
}
console.log(`  written to    ${outDir}/replay.json`);
if (foreign.length > 0) {
  console.log("");
  console.log(`  FAIL: the agent called tools outside Atlas: ${[...new Set(foreign)].join(", ")} (${foreign.length} calls). This build is not a measurement of the door.`);
  process.exitCode = 1;
}
console.log("");
console.log("  The permission card was replaced by an allow-list. This run is not evidence that the card holds.");
' "$out" "$vault" "$target" "$model" "$elapsed"
