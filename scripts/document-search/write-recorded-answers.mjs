#!/usr/bin/env node
/**
 * Writes `src-tauri/crates/name-match/tests/recorded/*.json.gz`: the documents palette's ranked rows
 * and the question desk's leads as the app's TypeScript gave them, which `tests/document_rank.rs`
 * asks of Rust (the desk's calls wait in `test-calls.json.gz` for its port). Each file holds its
 * input, so an edit to a sample moves no answer. The palette's TypeScript is deleted after commit
 * 907e3cc61e, so this runs from a checkout of that commit.
 *
 *   node scripts/document-search/write-recorded-answers.mjs           writes every file
 *   node scripts/document-search/write-recorded-answers.mjs --check   exits 1 when the TypeScript
 *                                                                     answers differently now
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import { ROOT, heldFolder } from '../folder-views/ask-typescript.mjs';
import { generatedNotes } from '../folder-views/generated-folder.mjs';
import { paletteQueries } from './palette-queries.mjs';
import { recordTestCalls } from './record-test-calls.mjs';

const RECORDED = path.join(ROOT, 'src-tauri/crates/name-match/tests/recorded');
const QUERIES_PER_FOLDER = 400;
/** The rows the palette lists, and a larger page every tenth query asks. */
const PALETTE_ROWS = 15;
const LARGE_PAGE = 200;
/** As many hit files as the palette reads for one query (`TEXT_SEARCH_HITS`). */
const BODY_HITS = 15;
const FIRST_MODIFIED = Date.parse('2026-11-01T00:00:00Z');

const FILES = {
  vault: '/src/entities/docs-vault/index.ts',
  insight: '/src/features/vault-ontology/model/use-ontology-insight.ts',
  display: '/src/shared/lib/locale-text/locale-display-name.ts',
  search: '/src/widgets/docs-vault/lib/search.ts',
  textSearch: '/src/widgets/docs-vault/lib/use-vault-text-search.ts',
};

async function withTypeScript(run) {
  const { createServer } = await import('vite');
  const server = await createServer({
    root: ROOT,
    configFile: false,
    resolve: { tsconfigPaths: true },
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  try {
    const loaded = await Promise.all(Object.entries(FILES).map(async ([name, file]) => [name, await server.ssrLoadModule(file)]));
    return await run(Object.fromEntries(loaded));
  } finally {
    await server.close();
  }
}

function onDisk(folder, prefix = '') {
  return readdirSync(path.join(folder, prefix), { withFileTypes: true }).flatMap((entry) => {
    const file = `${prefix}${entry.name}`;
    if (entry.isDirectory()) return onDisk(folder, `${file}/`);
    return entry.isFile() && file.endsWith('.md') ? [[file, readFileSync(path.join(folder, file), 'utf8')]] : [];
  });
}

const timed = (files) => files.map(([file, text], at) => [file, text, FIRST_MODIFIED + at * 60_000]);

function storefront(language) {
  const files = new Map(onDisk(path.join(ROOT, 'samples/storefront')));
  const overlay = path.join(ROOT, `samples/storefront.${language}`);
  if (existsSync(overlay)) for (const [file, text] of onDisk(overlay)) files.set(file, text);
  return [...files];
}

const hit = (range) => (range ? [range.start, range.end] : null);

/** One answer as the Rust test compares it: position, score, and each mark. */
function rowsOf(matches, at) {
  return matches.map((match) => [
    at.get(match.doc), match.score, hit(match.titleHit), hit(match.summaryHit),
    match.bodyHit ? [match.bodyHit.text, match.bodyHit.hit.start, match.bodyHit.hit.end] : null,
  ]);
}

/** The palette over one folder: every query by names alone, and again with the files an index would hand it. */
async function paletteAnswers(modules, files, seed) {
  const { manifest } = await heldFolder(modules, files);
  const { docs } = manifest;
  const textAt = new Map(files.map(([file, text]) => [file.normalize('NFC'), text]));
  const fileText = docs.map((doc) => textAt.get(doc.path.normalize('NFC')) ?? '');
  const lowerText = fileText.map((text) => text.toLowerCase());
  const at = new Map(docs.map((doc, position) => [doc, position]));
  const documents = docs.map((doc) => [
    doc.slug, doc.path, doc.title, Object.values(modules.display.readDisplayLocales(doc.frontmatter) ?? {}),
    doc.description || doc.definitionPreview || '', doc.tags,
  ]);
  const texts = [...docs.flatMap((doc) => [doc.title, doc.description ?? '', ...doc.tags]), ...fileText];
  const read = new Set();
  const asked = paletteQueries(seed, texts, QUERIES_PER_FOLDER).map((query, index) => {
    const limit = index % 10 === 9 ? LARGE_PAGE : PALETTE_ROWS;
    const trimmed = query.trim();
    const terms = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
    const bodies = terms.length === 0 ? [] : docs.flatMap((_, position) => (terms.every((term) => lowerText[position].includes(term)) ? [position] : [])).slice(0, BODY_HITS);
    for (const position of bodies) read.add(position);
    const bodyIndex = new Map(bodies.map((position) => [docs[position].slug, modules.textSearch.hitEntry(fileText[position], docs[position].slug, trimmed)]));
    return [
      query, limit, bodies,
      rowsOf(modules.search.searchDocs(query, docs, limit), at),
      bodies.length > 0 ? rowsOf(modules.search.searchDocs(query, docs, limit, bodyIndex), at) : null,
    ];
  });
  return { documents, files: Object.fromEntries([...read].sort((a, b) => a - b).map((position) => [position, fileText[position]])), asked };
}

async function recordedAnswers(modules) {
  return {
    'documents-docs-ontology': await paletteAnswers(modules, timed(onDisk(path.join(ROOT, 'docs/ontology'))), 1),
    'documents-storefront-en': await paletteAnswers(modules, timed(storefront('en')), 2),
    'documents-storefront-ko': await paletteAnswers(modules, timed(storefront('ko')), 3),
    'documents-starter-vault-ko': await paletteAnswers(modules, timed(onDisk(path.join(ROOT, 'templates/starter-vault/ko'))), 4),
    'documents-generated-2000': await paletteAnswers(modules, generatedNotes(2026, 2000), 5),
  };
}

const recorded = await withTypeScript(recordedAnswers);
recorded['test-calls'] = await recordTestCalls(ROOT);

const check = process.argv.includes('--check');
if (!check) mkdirSync(RECORDED, { recursive: true });
const stale = [];
for (const [name, answers] of Object.entries(recorded)) {
  const file = path.join(RECORDED, `${name}.json.gz`);
  const text = JSON.stringify(answers);
  if (check) {
    if (!existsSync(file) || gunzipSync(readFileSync(file)).toString('utf8') !== text) stale.push(name);
  } else {
    const bytes = gzipSync(text, { level: 9 });
    writeFileSync(file, bytes);
    process.stdout.write(`${name}: ${bytes.length} bytes\n`);
  }
}
if (stale.length > 0) {
  process.stderr.write(`document-search: the TypeScript answers differently now: ${stale.join(', ')}\n`);
  process.exitCode = 1;
}
