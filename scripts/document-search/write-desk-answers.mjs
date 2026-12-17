#!/usr/bin/env node
/**
 * Writes `src-tauri/crates/name-match/tests/recorded/desk-*.json.gz`: the question desk's search as
 * the app's TypeScript gave it (`searchDesk`, `planDeskSourceReads`), which `tests/desk.rs` asks of
 * Rust. Each file holds its input: the wiki pages' text, the sources' listing and the units the
 * app's reader gives them (asked of `site-data serve`), and every question with the passages search
 * by meaning handed it, or none. The desk's TypeScript is deleted after the commit that adds this, so
 * this runs from a checkout of that commit.
 *
 *   node scripts/document-search/write-desk-answers.mjs           writes every file
 *   node scripts/document-search/write-desk-answers.mjs --check   exits 1 when the TypeScript
 *                                                                 answers differently now
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import { askServeProgram } from '../design/look/source-text-program.mjs';
import { ROOT } from '../folder-views/ask-typescript.mjs';
import { createDraws } from '../folder-views/generated-folder.mjs';
import { recordCalls } from './record-test-calls.mjs';

const RECORDED = path.join(ROOT, 'src-tauri/crates/name-match/tests/recorded');
const FIXTURE = path.join(ROOT, 'tests/fixtures/meaning-search');
/** Passages the desk asks search by meaning for (`VECTOR_SEARCH_LIMIT`). */
const MEANING_LIMIT = 24;
const FIRST_MODIFIED = Date.parse('2026-11-01T00:00:00Z');
/** Questions no reader would type, each aimed at one rule of the search. */
const EDGE_QUESTIONS = [
  '', '   ', '?', 'a', 'the and of', 'what is it', 'x y z', '어떻게 왜', 'ＲＥＦＵＮＤ ｓｔｏｃｋ', 'ΣΊΣΥΦΟΣ',
  'delivery delivery DELIVERY', 'src sources l5', 'md', '배송은', '배송지연을', '냉동화물의 온도는', '오류코드',
  'é', 'café', '2026', '09:00–12:00', 'Pro.', '[[src:sources', '😀 alarm', 'ﬁle', 'Ⅻ',
];

async function withDesk(run) {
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
    return await run(await server.ssrLoadModule('/src/features/library/lib/questions/desk-search.ts'));
  } finally {
    await server.close();
  }
}

/** Ties among slugs and paths collate as Rust collates them: in English, whatever this process's locale. */
function inEnglish(run) {
  const own = String.prototype.localeCompare;
  const { compare } = new Intl.Collator('en');
  String.prototype.localeCompare = function localeCompare(that) {
    return compare(String(this), String(that));
  };
  try {
    return run();
  } finally {
    String.prototype.localeCompare = own;
  }
}

/** Each source's units as the app's reader gives them; `null` for one it cannot read. */
async function unitsOf(files, sources) {
  const units = {};
  for (const source of sources) {
    const content = files.get(source.path);
    if (content === undefined) continue;
    const answer = await askServeProgram({ command: 'read_source_units', relativePath: source.path, mtimeMs: source.mtime, content });
    units[source.path] = 'ok' in answer ? answer.ok.units.map((unit) => [unit.anchor, unit.text, unit.kind]) : null;
  }
  return units;
}

/** Passages search by meaning might hand back, drawn among the folder's files and some it does not search. */
function meaningHits(draws, pagePaths, sourcePaths) {
  const count = draws.below(MEANING_LIMIT + 1);
  const scores = [0.81, 0.62, 0.62, 0.5];
  return Array.from({ length: count }, () => {
    const roll = draws.below(20);
    let file = roll < 9 ? draws.pick(pagePaths) : roll < 18 ? draws.pick(sourcePaths) : draws.pick(['notes/elsewhere.md', 'wiki/_drafts/hidden.md', 'sources/unlisted.md']);
    if (draws.chance(0.1)) file = file.normalize('NFD');
    const lineStart = 1 + draws.below(40);
    return {
      path: file, lineStart, lineEnd: lineStart + draws.below(9),
      score: draws.chance(0.2) ? draws.pick(scores) : Math.round(draws.below(1_000_000)) / 1_000_000,
    };
  });
}

/** Words the pages and units hold, as a person might ask with them. */
function drawnQuestions(draws, texts, count) {
  const words = [...new Set(texts.flatMap((text) => text.match(/[\p{L}\p{N}]+/gu) ?? []))].filter((word) => word.length > 1);
  return Array.from({ length: count }, () => Array.from({ length: 1 + draws.below(5) }, () => {
    const word = draws.pick(words);
    // A Hangul word with a particle, or cut short, as people type them.
    if (/^[가-힣]{2,}$/u.test(word) && draws.chance(0.5)) return draws.chance(0.5) ? `${word}${draws.pick(['은', '를', '에서', '으로'])}` : word.slice(0, -1);
    return draws.chance(0.2) ? word.toUpperCase() : word;
  }).join(' '));
}

/**
 * The desk over one folder: `pages` as `[slug, title, hasKind, text | null]` (null: the Library has
 * not read it), `sources` as `[path, listed bytes, listed mtime]`, `units` by path. Every question
 * is asked by words alone and again with drawn passages found by meaning.
 */
function deskAnswers(desk, { pages, sources, units }, questions, seed) {
  const draws = createDraws(seed);
  return inEnglish(() => {
    const docs = pages.map(([slug, title, hasKind]) => ({ slug, path: `${slug}.md`, title, frontmatter: hasKind ? { kind: 'capability' } : {}, tags: [], updatedAt: '', linksOut: [] }));
    const claimsBySlug = new Map(pages.flatMap(([slug, , , text]) => (text === null ? [] : [[slug, desk.deskPageClaims(text)]])));
    const listing = sources.map(([path, bytes, mtime]) => ({ path, bytes, mtime }));
    const plan = desk.planDeskSourceReads(listing).map((source) => source.path);
    const sourceUnitsByPath = new Map(plan.flatMap((path) => {
      const read = units[path];
      return read?.length ? [[path, read.map(([anchor, text, kind]) => ({ anchor, text, kind }))]] : [];
    }));
    const pagePaths = docs.map((doc) => doc.path);
    const asked = questions.flatMap((question) => [null, meaningHits(draws, pagePaths, sources.map(([path]) => path))].map((hits) => [
      question, hits,
      desk.searchDesk({ question, docs, claimsBySlug, searchedSources: new Set(plan), sourceUnitsByPath, meaningHits: hits }),
    ]));
    return { pages, sources, units, plan, asked };
  });
}

/** The labelled meaning-search fixture: 220 wiki pages, 125 sources, its 60 questions and more. */
async function fixtureFolder() {
  const { files } = JSON.parse(readFileSync(path.join(FIXTURE, 'vault.json'), 'utf8'));
  const { questions } = JSON.parse(readFileSync(path.join(FIXTURE, 'questions.json'), 'utf8'));
  const byPath = new Map(Object.entries(files));
  const draws = createDraws(7);
  const pages = [];
  const sources = [];
  for (const [file, text] of byPath) {
    if (file.startsWith('wiki/')) pages.push([file.replace(/\.md$/u, ''), text.match(/^title: (.*)$/mu)?.[1] ?? file, false, draws.chance(0.05) ? null : text]);
    else if (file.startsWith('sources/')) sources.push([file, Buffer.byteLength(text), FIRST_MODIFIED + sources.length * 60_000]);
  }
  // Pages the desk leaves out: a kind, a folder that starts with `_`, a page outside `wiki/`.
  const [first] = pages;
  pages.push(['wiki/_drafts/hidden', 'Hidden', false, first[3]], ['wiki/typed', 'Typed', true, first[3]], ['notes/outside', 'Outside', false, first[3]]);
  // A source the reader cannot read, and one listed but absent.
  sources.push(['sources/blank.md', 0, FIRST_MODIFIED], ['sources/absent.md', 10, FIRST_MODIFIED]);
  byPath.set('sources/blank.md', '');
  const folder = { pages, sources, units: await unitsOf(byPath, sources.map(([p, bytes, mtime]) => ({ path: p, bytes, mtime }))) };
  const texts = pages.flatMap(([, , , text]) => (text ? [text] : []));
  return { folder, questions: [...questions.map((q) => q.question), ...EDGE_QUESTIONS, ...drawnQuestions(draws, texts, 80)] };
}

/**
 * The fixture's pages and sources copied `pageCount` pages over, each copy under its own folder, with
 * more sources listed than a search reads and some listed larger than its byte budget.
 */
async function generatedFolder(pageCount, sourceCount, seed) {
  const { files } = JSON.parse(readFileSync(path.join(FIXTURE, 'vault.json'), 'utf8'));
  const wiki = Object.entries(files).filter(([file]) => file.startsWith('wiki/'));
  const originals = Object.entries(files).filter(([file]) => file.startsWith('sources/'));
  const draws = createDraws(seed);
  const pages = Array.from({ length: pageCount }, (_, at) => {
    const [file, text] = wiki[at % wiki.length];
    const copy = Math.floor(at / wiki.length);
    const slug = copy === 0 ? file.replace(/\.md$/u, '') : `wiki/copy-${copy}/${file.slice('wiki/'.length).replace(/\.md$/u, '')}`;
    return [slug, `${text.match(/^title: (.*)$/mu)?.[1] ?? slug}${copy ? ` ${copy}` : ''}`, draws.chance(0.01), draws.chance(0.02) ? null : text];
  });
  const byPath = new Map();
  const sources = Array.from({ length: sourceCount }, (_, at) => {
    const [file, text] = originals[at % originals.length];
    const copy = Math.floor(at / originals.length);
    const sourcePath = copy === 0 ? file : `sources/copy-${copy}/${file.slice('sources/'.length)}`;
    byPath.set(sourcePath, text);
    const listed = draws.chance(0.03) ? 3 * 1024 * 1024 : Buffer.byteLength(text);
    return [sourcePath, listed, FIRST_MODIFIED + at * 1000];
  });
  const folder = { pages, sources, units: await unitsOf(byPath, sources.map(([p, bytes, mtime]) => ({ path: p, bytes, mtime }))) };
  const texts = pages.slice(0, wiki.length).flatMap(([, , , text]) => (text ? [text] : []));
  return { folder, questions: [...EDGE_QUESTIONS.slice(0, 8), ...drawnQuestions(draws, texts, 60)] };
}

async function recordedAnswers(desk) {
  const fixture = await fixtureFolder();
  const generated = await generatedFolder(2000, 400, 11);
  return {
    'desk-meaning-fixture': deskAnswers(desk, fixture.folder, fixture.questions, 3),
    'desk-generated-2000': deskAnswers(desk, generated.folder, generated.questions, 5),
  };
}

const recorded = await withDesk(recordedAnswers);
recorded['desk-test-calls'] = await recordCalls(ROOT, [
  'src/views/library/ui/questions/LibraryQuestionDesk.test.tsx',
  'src/views/library/model/reader/reader-landing.viewer.test.tsx',
]);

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
  process.stderr.write(`desk: the TypeScript answers differently now: ${stale.join(', ')}\n`);
  process.exit(1);
}
process.exit(0);
