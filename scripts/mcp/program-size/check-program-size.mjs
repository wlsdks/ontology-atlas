#!/usr/bin/env node
/**
 * The program-size gate for the Rust MCP server. It measures the release program and fails when it
 * is larger than the ceiling (20 MiB, grammars included); the size without grammars is printed
 * against its 10 MiB goal, never gated.
 *
 *   (in src-tauri) the release build of the `mcp-server` package comes first
 *   node scripts/mcp/program-size/check-program-size.mjs [--rust=<program>]
 *
 * "Without grammars" is the Rust program's size minus what the tree-sitter grammars' compiled
 * objects add, read with `size` from the archives the build left in `src-tauri/target`; it is
 * reported as not measured where `size` is missing (Windows).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { CEILING_MIB, GOAL_WITHOUT_GRAMMARS_MIB, programSizeVerdict, sumSizeOutput } from './program-size-verdict.mjs';

const root = process.cwd();
const argument = process.argv.slice(2).find((value) => value.startsWith('--rust='));
const extension = process.platform === 'win32' ? '.exe' : '';
const rustProgram = path.resolve(
  root,
  argument?.slice('--rust='.length) ??
    path.join('src-tauri', 'target', 'release', `ontology-atlas-mcp-rust${extension}`),
);

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}

if (!existsSync(rustProgram)) {
  fail(`${rustProgram} is missing; build the \`mcp-server\` package in release mode first.`);
}

/** What the grammars' compiled C objects add: the archives each `tree-sitter-<language>` build leaves. */
function grammarObjectBytes(buildFolder) {
  if (!existsSync(buildFolder)) return null;
  const archives = [];
  for (const entry of readdirSync(buildFolder)) {
    if (!/^tree-sitter-[a-z-]+-[0-9a-f]{16}$/.test(entry)) continue;
    const out = path.join(buildFolder, entry, 'out');
    if (!existsSync(out)) continue;
    for (const file of readdirSync(out)) {
      if (/^libtree-sitter-[a-z]+\.a$/.test(file)) archives.push(path.join(out, file));
    }
  }
  if (archives.length === 0) return null;
  let total = 0;
  for (const archive of archives) {
    const result = spawnSync('size', [archive], { encoding: 'utf-8' });
    if (result.status !== 0) return null;
    total += sumSizeOutput(result.stdout);
  }
  return total;
}

const verdict = programSizeVerdict({
  rustBytes: statSync(rustProgram).size,
  grammarBytes: grammarObjectBytes(path.join(root, 'src-tauri', 'target', 'release', 'build')),
});

const mib = (value) => (value === null ? 'not measured' : `${value.toFixed(1)} MiB`);
const goal = (met) => (met === null ? '' : met ? ' (goal met)' : ' (goal missed)');
console.log(`Rust program         ${mib(verdict.rustMib)}, ceiling ${CEILING_MIB} MiB`);
console.log(
  `Rust, no grammars    ${mib(verdict.withoutGrammarsMib)}${goal(verdict.withoutGrammarsGoalMet)}, goal ${GOAL_WITHOUT_GRAMMARS_MIB} MiB`,
);
if (!verdict.passes) fail(`The Rust program is larger than its ${CEILING_MIB} MiB ceiling.`);
console.log(`✔ the Rust program is within its ${CEILING_MIB} MiB ceiling`);
