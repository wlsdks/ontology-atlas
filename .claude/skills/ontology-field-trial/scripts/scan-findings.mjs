/**
 * What the Rust MCP program says about a finished vault: every finding `validate_vault` reports
 * (all pages), tallied by code with up to three example slugs, and how many nodes of each kind
 * carry a doubt section. The program checks the vault against the repository, so whole-vault
 * findings (`starter-example-node`, `dependency-unwitnessed`) come with the per-node ones.
 * usage: node scan-findings.mjs <vault> <repo-root>
 */
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readVaultNotes, validationProblems } from './vault-notes.mjs';

/** The checkout this script lives in: `.claude/skills/ontology-field-trial/scripts/` is four levels down. */
const checkout = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

const [vaultArg, repoRootArg] = process.argv.slice(2);
if (!vaultArg || !repoRootArg) {
  console.error('usage: node scan-findings.mjs <vault> <repo-root>');
  process.exit(2);
}
const vault = resolve(vaultArg);
const repoRoot = resolve(repoRootArg);
if (!existsSync(vault)) {
  console.error(`scan-findings: no such vault: ${vault}`);
  process.exit(2);
}
if (!existsSync(join(checkout, 'mcp', 'scripts', 'call-tool.mjs'))) {
  console.error(`scan-findings: no mcp/scripts/call-tool.mjs under ${checkout}`);
  process.exit(2);
}

// A body may name its doubt under any of these headings; the writers accept all three.
const DOUBT_HEADINGS = /^##\s+(Uncertainty|Open questions|Confidence)\s*$/im;

const notes = readVaultNotes(vault);
const byKind = {};
for (const { fields, body } of notes) {
  const kind = fields.kind.trim();
  byKind[kind] ??= { nodes: 0, withDoubtSection: 0 };
  byKind[kind].nodes += 1;
  if (DOUBT_HEADINGS.test(body)) byKind[kind].withDoubtSection += 1;
}

const tally = {};
const examples = {};
const { problems } = await validationProblems(checkout, vault, repoRoot);
for (const { slug, issues } of problems) {
  for (const { code } of issues) {
    tally[code] = (tally[code] ?? 0) + 1;
    examples[code] ??= [];
    if (examples[code].length < 3) examples[code].push(slug);
  }
}

console.log(JSON.stringify({ vault, repoRoot, nodes: notes.length, tally, examples, uncertaintyByKind: byKind }, null, 1));
