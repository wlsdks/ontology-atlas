#!/usr/bin/env node
/**
 * Writes `src-tauri/crates/folder-views/tests/recorded/*.json.gz`: the lists the app's TypeScript
 * makes of a folder, which `tests/recorded_lists.rs` asks of Rust. Each file holds its input, so an
 * edit to a sample moves no answer.
 *
 *   node scripts/folder-views/write-recorded-lists.mjs           writes every file
 *   node scripts/folder-views/write-recorded-lists.mjs --check   exits 1 when the TypeScript answers
 *                                                                differently now
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import {
  LANGUAGES, NOW, ROOT, documentAnswers, documentInput, graphAnswers, graphInput, heldFolder, inLanguage,
  sourceAnswers, sourceInput, treeInput, wikiIndex, wikiInput, wikiReasons, withTypeScript,
} from './ask-typescript.mjs';
import { drawnGraphs, generatedNotes, generatedSources, generatedWikiFacts } from './generated-folder.mjs';

const RECORDED = path.join(ROOT, 'src-tauri/crates/folder-views/tests/recorded');
const FIRST_MODIFIED = Date.parse('2026-11-01T00:00:00Z');
/** A note and a folder of one name are one row of the tree, and it carries the note's time. */
const NOTE_BESIDE_ITS_FOLDER = [['topic.md', '# Topic\n', 1], ['topic/inside.md', '# Inside\n', FIRST_MODIFIED], ['topic/deeper/older.md', '# Older\n', 2], ['topic/another.md', '# Another\n', FIRST_MODIFIED + 9]];

function onDisk(folder, prefix = '') {
  return readdirSync(path.join(folder, prefix), { withFileTypes: true }).flatMap((entry) => {
    const file = `${prefix}${entry.name}`;
    if (entry.isDirectory()) return onDisk(folder, `${file}/`);
    return entry.isFile() && file.endsWith('.md') ? [[file, readFileSync(path.join(folder, file), 'utf8')]] : [];
  });
}

/** Files of one folder with modification times that repeat, so ties are met. */
const timed = (files) => files.map(([file, text], at) => [file, text, FIRST_MODIFIED + ((at * 37) % 50) * 3_600_000]);

/** The sample as a screen in `language` reads it: each overlay file over the English one. */
function storefront(language) {
  const files = new Map(onDisk(path.join(ROOT, 'samples/storefront')));
  const overlay = path.join(ROOT, `samples/storefront.${language}`);
  if (existsSync(overlay)) for (const [file, text] of onDisk(overlay)) files.set(file, text);
  return [...files];
}

async function folderLists(modules, files, { wikiFacts = { codes: new Map(), links: [], findings: [] }, sources = [] }) {
  const held = await heldFolder(modules, files);
  const wiki = wikiInput(modules, held.manifest.docs, wikiFacts);
  const asked = (answers) => Object.fromEntries(LANGUAGES.map((language) => [language, inLanguage(language, () => answers(language))]));
  return {
    input: {
      ...graphInput(held.insights),
      documents: documentInput(held),
      folders: treeInput(held.manifest),
      now: NOW,
      wiki: wiki.pages.map((page) => [page.slug, page.title, page.compiledAt, page.sourcePaths.length, wikiFacts.codes.get(page.slug) ?? []]),
      wikiLinks: wikiFacts.links.map(({ slug, behind, unhashed }) => [slug, behind, unhashed]),
      wikiFindings: wikiFacts.findings.map(({ code, pages }) => [code, pages]),
      sources: sourceInput(modules, sources),
    },
    graph: graphAnswers(modules, held.insights.en),
    documents: documentAnswers(modules, held),
    wiki: { reasons: wikiReasons(modules, wiki), groups: asked((language) => wikiIndex(modules, wiki, language)) },
    sources: sourceAnswers(modules, sources),
  };
}

function smallGraphs(modules) {
  return drawnGraphs(41, 400).map((insight) => ({
    input: { concepts: insight.nodes.map((node) => [node.id, node.kind, node.projectIds, ...LANGUAGES.map(() => node.title)]), relations: insight.edges.map(({ from, to, type }) => [from, to, type]) },
    graph: graphAnswers(modules, insight),
  }));
}

/** Every name a screen can list, in the order each language gives; names that collate alike share a rank. */
function titleOrders(folders) {
  const shown = ({ input }) => [...input.concepts.flatMap((concept) => concept.slice(3)), ...input.documents.flatMap(([slug, , title]) => [title, ...slug.split('/')])];
  const ranked = (names) => Object.fromEntries(LANGUAGES.map((language) => {
    const { compare } = new Intl.Collator(language);
    const sorted = names.map((_, at) => at).sort((a, b) => compare(names[a], names[b]) || a - b);
    let rank = 0;
    return [language, sorted.map((at, place) => {
      if (place > 0 && compare(names[sorted[place - 1]], names[at]) !== 0) rank += 1;
      return [at, rank];
    })];
  }));
  const real = new Set(Object.entries(folders).filter(([name]) => name !== 'generated-2000').flatMap(([, folder]) => shown(folder)));
  const made = new Set(shown(folders['generated-2000']).filter((name) => !real.has(name)));
  return Object.fromEntries(Object.entries({ real, made }).map(([name, names]) => [name, { names: [...names], orders: ranked([...names]) }]));
}

async function recordedLists(modules) {
  const generated = generatedNotes(2026, 2000);
  const wikiSlugs = generated.map(([file]) => file.slice(0, -3)).filter((slug) => slug.startsWith('wiki/'));
  const fewer = [...generatedNotes(7, 90), ...NOTE_BESIDE_ITS_FOLDER];
  const folders = {
    'docs-ontology': await folderLists(modules, timed(onDisk(path.join(ROOT, 'docs/ontology'))), {}),
    'storefront-en': await folderLists(modules, timed(storefront('en')), {}),
    'storefront-ko': await folderLists(modules, timed(storefront('ko')), {}),
    'starter-vault-ko': await folderLists(modules, timed(onDisk(path.join(ROOT, 'templates/starter-vault/ko'))), {}),
    'generated-90': await folderLists(modules, fewer, {
      wikiFacts: generatedWikiFacts(3, fewer.map(([file]) => file.slice(0, -3)).filter((slug) => slug.startsWith('wiki/'))),
      sources: generatedSources(5, 60),
    }),
    'generated-2000': await folderLists(modules, generated, { wikiFacts: generatedWikiFacts(11, wikiSlugs), sources: generatedSources(13, 1500) }),
  };
  return { ...folders, 'small-graphs': smallGraphs(modules), titles: titleOrders(folders) };
}

/**
 * The answers of every list whose TypeScript is gone, kept as recorded while their input is the same.
 * A changed input would have no such answer, so the file is kept as it is.
 */
function withRetiredAnswers(recorded, before) {
  if (before === undefined || recorded.input === undefined) return recorded;
  if (JSON.stringify(before.input) !== JSON.stringify(recorded.input)) return null;
  const kept = { ...before, ...recorded, graph: { ...before.graph, ...recorded.graph } };
  return recorded.documents ? { ...kept, documents: { ...before.documents, ...recorded.documents } } : kept;
}

/** The drawn graphs are a list of inputs, each with its answers. */
function withEveryRetiredAnswer(made, before) {
  if (!Array.isArray(made)) return withRetiredAnswers(made, before);
  const graphs = made.map((graph, at) => withRetiredAnswers(graph, before?.[at]));
  return graphs.includes(null) ? null : graphs;
}

await withTypeScript(async (modules) => {
  const check = process.argv.includes('--check');
  if (!check) mkdirSync(RECORDED, { recursive: true });
  const stale = [];
  for (const [name, made] of Object.entries(await recordedLists(modules))) {
    const file = path.join(RECORDED, `${name}.json.gz`);
    const before = existsSync(file) ? gunzipSync(readFileSync(file)).toString('utf8') : null;
    const recorded = withEveryRetiredAnswer(made, before === null ? undefined : JSON.parse(before));
    const text = JSON.stringify(recorded);
    if (check) {
      if (before !== text) stale.push(name);
    } else if (recorded === null) {
      process.stdout.write(`${name}: kept; its input changed and some of its lists have no TypeScript to answer them\n`);
    } else {
      const bytes = gzipSync(text, { level: 9 });
      writeFileSync(file, bytes);
      process.stdout.write(`${name}: ${bytes.length} bytes\n`);
    }
  }
  if (stale.length > 0) {
    process.stderr.write(`folder-views: the TypeScript answers differently now: ${stale.join(', ')}\n`);
    process.exitCode = 1;
  }
});
