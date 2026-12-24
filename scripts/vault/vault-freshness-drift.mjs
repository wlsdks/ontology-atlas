#!/usr/bin/env node
// Finds vault nodes whose source files changed in a diff while their own `.md` did not. Exit 0
// always (informational). On GitHub it also leaves a notice on the run. Usage: node
// scripts/vault/vault-freshness-drift.mjs --base <ref> --head <ref> [--vault dir] [--json]

import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import {
  computeVaultFreshnessDrift,
  readVaultDocs,
  oneLine,
  staleNodeLines,
} from "../lib/vault/vault-freshness-drift.mjs";

function usage() {
  return [
    "Usage: node scripts/vault/vault-freshness-drift.mjs [--vault docs/ontology] [--repo .] --base <ref> --head <ref> [--json]",
    "       node scripts/vault/vault-freshness-drift.mjs --changed-files a.ts,b.ts [--vault docs/ontology] [--json]",
    "",
    "Finds vault capability/element nodes whose referenced source changed in a diff",
    "but whose own .md was not updated in the same diff (PR freshness check).",
    "",
    "Options:",
    "  --vault DIR            Vault folder, repo-relative. Default docs/ontology.",
    "  --repo DIR             Repo root paths resolve against. Default cwd.",
    "  --base REF             git diff base (e.g. origin/main, a commit SHA).",
    "  --head REF             git diff head. Default HEAD.",
    "  --changed-files LIST   Comma-separated changed files instead of running git diff",
    "                         (dry-run / testing without a real diff range).",
    "  --json                 Machine-readable output.",
    "  -h, --help             Show this help text.",
  ].join("\n");
}

function getChangedFiles({ repoRoot, base, head }) {
  const range = `${base}...${head}`;
  const out = execFileSync("git", ["diff", "--name-only", "--diff-filter=ACMR", range], {
    cwd: repoRoot,
    encoding: "utf-8",
  });
  return out.split("\n").map((line) => line.trim()).filter(Boolean);
}

function parseArgs(argv) {
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  if (args.includes("--help") || args.includes("-h")) return { help: true };
  const flags = { vault: "docs/ontology", repo: ".", base: null, head: "HEAD", json: false, changedFiles: null };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === "--vault") flags.vault = args[++i];
    else if (a.startsWith("--vault=")) flags.vault = a.slice("--vault=".length);
    else if (a === "--repo") flags.repo = args[++i];
    else if (a.startsWith("--repo=")) flags.repo = a.slice("--repo=".length);
    else if (a === "--base") flags.base = args[++i];
    else if (a.startsWith("--base=")) flags.base = a.slice("--base=".length);
    else if (a === "--head") flags.head = args[++i];
    else if (a.startsWith("--head=")) flags.head = a.slice("--head=".length);
    else if (a === "--changed-files") flags.changedFiles = args[++i];
    else if (a.startsWith("--changed-files=")) flags.changedFiles = a.slice("--changed-files=".length);
    else if (a === "--json") flags.json = true;
    else return { error: `Unknown option: ${a}` };
  }
  if (!flags.changedFiles && !flags.base) {
    return { error: "Either --base <ref> or --changed-files <list> is required." };
  }
  return flags;
}

const parsed = parseArgs(process.argv.slice(2));
if (parsed.help) {
  console.log(usage());
  process.exit(0);
}
if (parsed.error) {
  process.stderr.write(`${parsed.error}\n${usage()}\n`);
  process.exit(2);
}

const repoRoot = resolve(parsed.repo);
const vaultDir = resolve(repoRoot, parsed.vault);

if (!existsSync(repoRoot) || !statSync(repoRoot).isDirectory()) {
  process.stderr.write(`Repo path does not exist: ${repoRoot}\n`);
  process.exit(2);
}

// Vault missing — nothing to check. Silent (exit 0, empty-shaped result),
// same "no vault → no noise" principle as the pre-commit preflight command.
const docs = readVaultDocs(vaultDir, repoRoot);

let changedFiles;
if (parsed.changedFiles !== null) {
  changedFiles = parsed.changedFiles.split(",").map((f) => f.trim()).filter(Boolean);
} else {
  try {
    changedFiles = getChangedFiles({ repoRoot, base: parsed.base, head: parsed.head });
  } catch (error) {
    process.stderr.write(`git diff failed: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  }
}

const result = computeVaultFreshnessDrift({
  docs,
  changedFiles,
  vaultDir: parsed.vault,
});

const payload = {
  vaultDir: parsed.vault,
  repoRoot,
  changedFilesCount: changedFiles.length,
  matchedTotal: result.matchedTotal,
  staleNodes: result.staleNodes,
  touchedNodeSlugs: result.touchedNodeSlugs,
  hasDrift: result.staleNodes.length > 0,
};

if (parsed.json) {
  console.log(JSON.stringify(payload, null, 2));
  process.exit(0);
}

if (!payload.hasDrift) {
  console.log(`[vault-freshness] ${changedFiles.length} changed file(s) · 0 node(s) at risk of going stale ✓`);
  process.exit(0);
}

console.log(`[vault-freshness] ${payload.staleNodes.length} node(s) may go stale:\n`);
for (const node of payload.staleNodes) {
  console.log(oneLine(`  ${node.kind.padEnd(11)} ${node.slug}`));
  for (const file of node.matchedFiles) console.log(oneLine(`    - ${file}`));
}
console.log(`\nfix: update the node's .md in this change if its text is no longer true — nothing blocks the change.`);
if (process.env.GITHUB_ACTIONS === "true") {
  const lines = staleNodeLines(payload.staleNodes).join("\n").replaceAll("%", "%25").replaceAll("\n", "%0A");
  console.log(`::notice title=${payload.staleNodes.length} vault node(s) may go stale::${lines}`);
}
process.exit(0);
