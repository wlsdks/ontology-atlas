#!/usr/bin/env node
// Writes the graph `/sample` draws, one committed file per language, read from `samples/storefront` by
// the app's Rust code ahead of time, so the website carries no vault reader and its build needs no Rust:
//   node scripts/web/sample-graph/write-sample-graph.mjs           writes every locale's file
//   node scripts/web/sample-graph/write-sample-graph.mjs --check   exits 1 when a file is stale
// The positions in `lib/layout/` are laid out from these files, so run `pnpm sample:layout` after it.
// `--check` needs no program: it compares each file's inputs digest with the one the inputs give now.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { siteDataProgramPath, siteDataRefusal } from '../../packaging/build-site-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SAMPLE = 'samples/storefront';
const GRAPH_FOLDER = 'src/views/sample-map/lib/graph';
/**
 * The Rust that decides what a file holds. The crates that read a note's lines are left out: the
 * `site-data` test `sample_graph` holds the committed files to what they give.
 */
const PROGRAM_SOURCES = ['src-tauri/crates/map-model/src/sample.rs', 'src-tauri/crates/site-data/src/graph.rs'];

export const SAMPLE_GRAPH_COMMAND = 'pnpm sample:graph';
export const SAMPLE_GRAPH_LOCALES = Object.freeze(['en', 'ko', 'ja', 'zh']);

const graphFile = (root, locale) => path.join(root, GRAPH_FOLDER, `storefront.${locale}.json`);

/** The notes translated into `locale`, when the sample has some; a name comes from `display_<locale>`. */
function translationOf(root, locale) {
  const folder = `${SAMPLE}.${locale}`;
  return existsSync(path.join(root, folder)) ? folder : null;
}

/** A file's text with the line ends Git keeps, so a Windows checkout gives the same digest. */
const textOf = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

/** One digest of the notes, the Rust and this writer, each by path and content. */
function inputsDigest(root, locale) {
  const folders = [SAMPLE, translationOf(root, locale)].filter(Boolean);
  const notes = folders.flatMap((folder) =>
    readdirSync(path.join(root, folder), { recursive: true })
      .filter((file) => file.endsWith('.md'))
      .map((file) => path.join(folder, file)),
  );
  const digest = createHash('sha256').update(locale).update(textOf(fileURLToPath(import.meta.url)));
  for (const file of [...notes, ...PROGRAM_SOURCES].map((name) => name.split(path.sep).join('/')).sort()) {
    digest.update(`\0${file}\0`).update(textOf(path.join(root, file)));
  }
  return digest.digest('hex');
}

/** The locales whose file is missing, unreadable, or written from other inputs. */
export function staleSampleGraphs(root = ROOT) {
  return SAMPLE_GRAPH_LOCALES.filter((locale) => {
    try {
      return JSON.parse(readFileSync(graphFile(root, locale), 'utf8')).inputs !== inputsDigest(root, locale);
    } catch {
      return true;
    }
  });
}

/** Asks the program for `args`' graph; throws its reason when it refuses the sample. */
function askProgram(root, args) {
  const refusal = siteDataRefusal(root);
  if (refusal) throw new Error(`The sample's graph comes from the app's Rust code, and ${refusal}`);
  const run = spawnSync(siteDataProgramPath(root), args, { cwd: root, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(run.stderr.trim());
  return run.stdout;
}

/** JSON with one line per concept and per relation, so a rewritten file reads as a diff of the sample. */
function formatGraph(inputs, { concepts, relations }) {
  const lines = (rows) => `[\n${rows.map((row) => JSON.stringify(row)).join(',\n')}\n]`;
  return `{"inputs":${JSON.stringify(inputs)},\n"concepts":${lines(concepts)},\n"relations":${lines(relations)}}\n`;
}

/** Writes every locale's file, or none: each graph is asked for before the first file is written. */
export function writeSampleGraphs({ root = ROOT, ask = askProgram } = {}) {
  const files = SAMPLE_GRAPH_LOCALES.map((locale) => {
    const translation = translationOf(root, locale);
    const args = ['graph', '--vault', SAMPLE, '--locale', locale, ...(translation ? ['--translation', translation] : [])];
    return [graphFile(root, locale), formatGraph(inputsDigest(root, locale), JSON.parse(ask(root, args)))];
  });
  mkdirSync(path.join(root, GRAPH_FOLDER), { recursive: true });
  for (const [file, text] of files) writeFileSync(file, text);
  return files.map(([file]) => path.relative(root, file));
}

function main(argv) {
  if (!argv.includes('--check')) {
    for (const file of writeSampleGraphs()) console.log(`[sample-graph] wrote ${file}`);
    return 0;
  }
  const stale = staleSampleGraphs();
  if (stale.length === 0) {
    console.log('[sample-graph] every graph file matches its inputs');
    return 0;
  }
  console.error(`[sample-graph] stale graph for ${stale.join(', ')}: run \`${SAMPLE_GRAPH_COMMAND}\` and commit the files it writes`);
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`[sample-graph] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
