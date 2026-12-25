#!/usr/bin/env node
/**
 * The differential harness: sends a server the corpus of requests and compares every answer line,
 * the written folders, the server's own messages, stderr and exit with the goldens the Rust server
 * recorded on macOS, or with a second live server.
 *
 *   node scripts/mcp/differential/differential.mjs [--a=rust] [--family=<name>] [--case=<name>]
 *   ... --goldens=write             store the server's answers as the goldens
 *   ... --b=<server>                compare two live servers instead of the goldens
 *   ... --ko-vs-en                  one live server under ko_KR against itself under en_US
 *   ... --corpus-dir=<folder>       replay another corpus than tests/differential/corpus
 *   ... --goldens-dir=<folder>      read or write the goldens elsewhere
 *   ... --stats                     corpus size per family
 *   ... --shard=<index>/<count>     only that share of the selected cases, for parallel CI jobs
 *   ... --file-system-only          only the cases that touch what differs between file systems
 *   ... --record-expected=<file>    write every difference found as declared-entry stubs
 *   ... --record-leaves=<file>      write every differing leaf with both values and whether an entry excuses it
 *   ... --base-ref=<ref>            the branch the ceiling may only shrink against (default origin/main)
 *   ... --assume-file-system=<trait,...>  compare as if the folder also had these traits (`fileSystemTraits`)
 *
 * Servers: rust (the program built with the `differential-inputs` feature), cmd:<command line>.
 * Against the goldens a difference passes only where `known-differences.json` names it; two live
 * servers must be equal. Exit 1 on any other difference, and on a declared entry that no longer
 * differs.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { fileSystemCases, loadCorpus, requestCount, shardCases } from './corpus.mjs';
import { judgeResults, printVerdict } from './declared-entries.mjs';
import { runGoldens } from './goldens.mjs';
import { DEFAULT_BASE_REF, checkManifest, exceptRulesByFamily, loadKnownDifferences, loadLeftOut } from './manifest.mjs';
import { runPairs } from './run-pairs.mjs';
import { LOCALES, resolveServer } from './servers.mjs';
import { reachThroughLink } from './work-folder.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export function parseArguments(argv) {
  const options = { flags: new Set(), values: {} };
  for (const argument of argv) {
    // `pnpm mcp:differential -- --family=x` hands the script the `--` as well.
    if (argument === '--') continue;
    const match = /^--([^=]+)(?:=(.*))?$/.exec(argument);
    if (!match) throw new Error(`unexpected argument "${argument}"`);
    if (match[2] === undefined) options.flags.add(match[1]);
    else options.values[match[1]] = match[2];
  }
  return options;
}

function printSummary(results) {
  const byFamily = new Map();
  for (const result of results) {
    const row = byFamily.get(result.family) ?? { cases: 0, requests: 0, different: 0 };
    row.cases += 1;
    row.requests += result.requests;
    if (result.differences.length > 0) row.different += 1;
    byFamily.set(result.family, row);
  }
  console.log('\nfamily                 cases  requests  differing cases');
  for (const [family, row] of [...byFamily].sort()) {
    console.log(`${family.padEnd(22)} ${String(row.cases).padStart(5)} ${String(row.requests).padStart(9)} ${String(row.different).padStart(16)}`);
  }
}

/** Two live servers, or one under two locales: every difference fails. */
async function comparePair(common, values, flags) {
  const koVsEn = flags.has('ko-vs-en');
  const serverA = resolveServer(values.a ?? 'rust', common);
  const serverB = resolveServer(values.b ?? values.a ?? 'rust', common);
  const results = await runPairs({
    ...common,
    serverA,
    serverB,
    localeA: koVsEn ? LOCALES[0] : LOCALES[1],
    localeB: LOCALES[1],
    except: exceptRulesByFamily(repoRoot),
    onResult: (result) => {
      const name = `${result.family}/${result.name}`;
      console.log(result.differences.length === 0 ? `  same      ${name} (${result.requests} requests, ${result.ms} ms)` : `  DIFFERENT ${name}`);
    },
  });
  const verdict = judgeResults(results, [], common.cases);
  printVerdict(verdict, { reason: '' });
  printSummary(results);
  console.log(`\n${results.length} cases, ${verdict.failures} differing, A=${serverA.label} B=${serverB.label}`);
  if (values['record-expected']) writeFileSync(values['record-expected'], `${JSON.stringify({ differences: verdict.recorded }, null, 2)}\n`);
  if (values['record-leaves']) writeFileSync(values['record-leaves'], `${JSON.stringify({ differences: verdict.leaves }, null, 2)}\n`);
  return verdict.failures > 0 ? 1 : 0;
}

/** `family/case` of every case a file-system or platform entry, or a left-out name, is about. */
function casesWithPlatformEntries(repoRoot) {
  const entries = loadKnownDifferences(repoRoot, { everyPlatform: true }).filter((entry) => entry.fileSystem !== undefined || entry.platform !== undefined);
  return new Set([...entries, ...loadLeftOut(repoRoot, { everyPlatform: true })].map((entry) => entry.case));
}

async function main() {
  const { flags, values } = parseArguments(process.argv.slice(2));
  // Every run reaches its folders through a link, as the goldens' macOS temporary folder was (`work-folder.mjs`).
  const ownFolder = values['work-dir'] === undefined ? mkdtempSync(path.join(os.tmpdir(), 'oatlas-differential-')) : null;
  // Every way out of `main` ends the process, so the folder goes as it does: a run made tens of thousands of files.
  if (ownFolder) process.on('exit', () => rmSync(ownFolder, { recursive: true, force: true }));
  const workRoot = reachThroughLink(values['work-dir'] ?? ownFolder);
  const loaded = loadCorpus(repoRoot, { family: values.family, caseName: values.case, directory: values['corpus-dir'] });
  const selected = flags.has('file-system-only') ? fileSystemCases(loaded, casesWithPlatformEntries(repoRoot)) : loaded;
  // A declared entry is judged stale only for a case that ran, so a shard checks its own cases alone.
  const cases = values.shard === undefined ? selected : shardCases(selected, values.shard);
  if (cases.length === 0) {
    console.error('no corpus cases selected');
    process.exit(2);
  }

  const baseRef = 'base-ref' in values ? values['base-ref'] : DEFAULT_BASE_REF;
  const manifestProblems = checkManifest(repoRoot, { baseRef: baseRef || undefined });
  for (const problem of manifestProblems) console.error(`manifest: ${problem}`);

  if (flags.has('stats')) {
    const stats = new Map();
    for (const c of cases) {
      const row = stats.get(c.family) ?? { cases: 0, requests: 0 };
      row.cases += 1;
      row.requests += requestCount(c);
      stats.set(c.family, row);
    }
    for (const [family, row] of [...stats].sort()) console.log(`${family.padEnd(22)} ${row.cases} cases, ${row.requests} requests`);
    process.exit(manifestProblems.length > 0 ? 1 : 0);
  }

  const common = { repoRoot, workRoot, cases, values, flags, concurrency: Number(values.concurrency ?? Math.min(8, Math.max(4, os.availableParallelism()))) };
  const live = values.b !== undefined || flags.has('ko-vs-en');
  const code = live ? await comparePair(common, values, flags) : await runGoldens(common);
  process.exit(code > 0 || manifestProblems.length > 0 ? 1 : 0);
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error);
    process.exit(2);
  });
}
