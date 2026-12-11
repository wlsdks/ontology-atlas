#!/usr/bin/env bash
# PostToolUse, both hosts: runs `eslint --cache` on an edited code file and the markdown-language
# gate after a Markdown edit, and returns findings as additionalContext; silent when clean, never
# blocks, advisory only (the lanes stay the authority). Codex entry: `.codex/hooks/fast-sensor.sh`.

set -u

INPUT="$(cat)"
# ATLAS_HOOK_ROOT is a test seam; Codex has no project variable and runs from the root.
REPO_ROOT="${ATLAS_HOOK_ROOT:-${CLAUDE_PROJECT_DIR:-$(pwd)}}"

RESULT="$(
  REPO_ROOT="$REPO_ROOT" node --input-type=module -e '
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

let payload;
try {
  payload = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}

const input = payload?.tool_input ?? {};
const paths = [input.file_path, input.path, input.notebook_path]
  .concat(Array.isArray(input.edits) ? input.edits.map((e) => e?.file_path) : [])
  .filter((p) => typeof p === "string" && p.length > 0);
// Codex apply_patch: every file the patch envelope names.
if (typeof input.command === "string" && input.command.length > 0) {
  for (const line of input.command.split("\n")) {
    const named = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/.exec(line);
    if (named) paths.push(named[1].trim());
  }
}
if (paths.length === 0) process.exit(0);

const root = process.env.REPO_ROOT;
// Repository-relative through the real path on both sides: macOS reports /private/tmp/x for a
// root the shell calls /tmp/x, and a plain prefix strip would then find nothing.
const realOf = (p) => { try { return realpathSync(p); } catch { return p; } };
const roots = [...new Set([root, realOf(root)])];
const rel = (p) => {
  for (const candidate of [p, realOf(p)]) {
    for (const base of roots) {
      if (candidate.startsWith(base + "/")) return candidate.slice(base.length + 1);
    }
  }
  return p;
};
const findings = [];

const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const CODE_ROOTS = ["src/", "app/", "mcp/src/", "scripts/", "tests/"];
let ranLanguageGate = false;

for (const p of paths) {
  const r = rel(p);
  // Still absolute after rel(): outside this repository, so not ours to judge.
  if (r.startsWith("/") || r.includes("node_modules/") || r.startsWith(".tmp/")) continue;

  if (CODE_EXT.test(r) && CODE_ROOTS.some((c) => r.startsWith(c))) {
    try {
      // --max-warnings 0 matches the CI lint lane; a warning-only file would exit 0.
      execFileSync("pnpm", ["exec", "eslint", "--max-warnings", "0", "--cache", "--cache-location", ".tmp/harness/eslint-cache", r], {
        cwd: root, encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "ignore"],
      });
    } catch (err) {
      const out = typeof err?.stdout === "string" ? err.stdout.trim() : "";
      // eslint exits 1 with findings on stdout; any other failure shape stays silent.
      if (out) findings.push(`eslint on ${r}:\n${out.split("\n").slice(0, 15).join("\n")}`);
    }
    continue;
  }

  if (r.endsWith(".md")) {
    if (!ranLanguageGate && existsSync(join(root, "scripts/quality/markdown-language/check.mjs"))) {
      ranLanguageGate = true;
      try {
        execFileSync(process.execPath, ["scripts/quality/markdown-language/check.mjs"], {
          cwd: root, encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (err) {
        const out = `${err?.stdout ?? ""}${err?.stderr ?? ""}`.trim();
        if (out) findings.push(`markdown-language gate after editing ${r}:\n${out.split("\n").slice(-6).join("\n")}`);
      }
    }
  }
}

if (findings.length === 0) process.exit(0);

process.stdout.write(
  [
    "Fast sensor findings on the file(s) you just edited:",
    ...findings.map((f) => `- ${f}`),
    "",
    "These same rules are enforced later by lint/contract lanes; fixing them now saves a pre-push round-trip.",
  ].join("\n"),
);
' <<<"$INPUT" 2>/dev/null || true
)"

[ -n "$RESULT" ] || exit 0

node --input-type=module -e '
import { readFileSync } from "node:fs";
const context = readFileSync(0, "utf8");
process.stdout.write(JSON.stringify({
  hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: context },
}));
' <<<"$RESULT"

exit 0
