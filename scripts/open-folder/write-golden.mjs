#!/usr/bin/env node
/**
 * Writes `src-tauri/crates/open-folder/tests/goldens/*.json.gz`: what the WebView's TypeScript makes
 * of a folder, in the shape Rust sends it (`src-tauri/crates/open-folder/src/rows/`), so
 * `tests/recorded_answers.rs` asks the same folders of Rust. The TypeScript asked is
 * `buildLocalManifestWithEntries`, `deriveOntologyFromVault`, `derivationToInsight` and
 * `deriveProjectsFromVault`, run by Vite as the app runs them.
 *
 * Each file holds its input (every path, text and modification time), so an edit to a sample or to
 * this repository's own ontology does not move the answer. `saved-batches.json.gz` holds one folder
 * and fifty watcher batches; after each one the folder is read again from nothing, and a digest of
 * each list is kept.
 *
 *   node scripts/open-folder/write-golden.mjs           writes every file
 *   node scripts/open-folder/write-golden.mjs --check   exits 1 when the TypeScript answers the
 *                                                       recorded input differently now
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

import { edgeCaseFiles } from './edge-cases.mjs';
import { createDraws, drawnNote, generatedNotes } from './generated-vault.mjs';

// A date without a zone is local time to JavaScript; the answers must not depend on the machine.
process.env.TZ = 'UTC';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GOLDENS = path.join(ROOT, 'src-tauri/crates/open-folder/tests/goldens');
const FIRST_MTIME = 1_750_000_000_000;
const BATCHES = 50;

const MODULES = {
  docsVault: '/src/entities/docs-vault/index.ts',
  insight: '/src/features/vault-ontology/model/use-ontology-insight.ts',
  order: '/src/entities/docs-vault/lib/local-manifest/collated-order.ts',
};

/** A folder in memory: `files` is path → `{ bytes, mtime }`, read through the browser's file API. */
function folderHandle(files, name, prefix = '') {
  const children = new Map();
  for (const [file, { bytes, mtime }] of files) {
    if (!file.startsWith(prefix)) continue;
    const rest = file.slice(prefix.length);
    const slash = rest.indexOf('/');
    const child = slash < 0 ? rest : rest.slice(0, slash);
    if (children.has(child)) continue;
    children.set(child, slash < 0
      ? { kind: 'file', name: child, getFile: async () => new File([bytes], child, { lastModified: mtime }) }
      : folderHandle(files, child, `${prefix}${child}/`));
  }
  return { kind: 'directory', name, entries: async function* entries() { yield* children; } };
}

/** The rows `buildLocalManifestWithEntries` and the graph hold, as `open-folder` writes them. */
async function heldFolder(modules, files) {
  const { compareCollated } = modules.order;
  const { build } = await modules.docsVault.buildLocalManifestWithEntries(folderHandle(files, 'vault'));
  const { manifest } = build;
  const insight = modules.insight.derivationToInsight(modules.docsVault.deriveOntologyFromVault(manifest));
  const tree = {};
  const list = (node) => {
    if (!node.children) return;
    tree[node.path] = node.children.map(({ name, path: at, type, slug, title }) => ({ name, path: at, type, slug, title }));
    node.children.forEach(list);
  };
  list(manifest.tree);
  return JSON.parse(JSON.stringify({
    documents: manifest.docs.map(({ updatedAt, ...doc }) => {
      if (updatedAt !== new Date(doc.mtime).toISOString()) throw new Error(`${doc.slug}: updatedAt is not its mtime`);
      return doc;
    }),
    concepts: insight.nodes.map((node) => ({
      id: node.id,
      title: node.title,
      display: node.display === node.title ? undefined : node.display,
      displayLocales: node.displayLocales,
      kind: node.kind,
      projectIds: node.projectIds,
      source: node.evidenceIds[0],
      hasOwnDocument: node.hasOwnDocument,
      summary: node.summary,
      summaryUnread: node.summaryUnread,
      ref: node.ref,
      createdBy: node.createdBy,
    })),
    relations: insight.edges.map(({ from, to, type, label, evidenceIds }) => ({ from, to, type, label, source: evidenceIds[0] })),
    projects: modules.docsVault.deriveProjectsFromVault(manifest).map(({ links: _links, screenshots: _screenshots, timeline, createdAt, updatedAt, ...project }) => ({
      ...project,
      timeline: timeline && { startedAt: timeline.startedAt?.getTime(), launchedAt: timeline.launchedAt?.getTime() },
      createdAt: createdAt.getTime(),
      updatedAt: updatedAt.getTime(),
    })),
    sources: manifest.sources ?? [],
    images: [...build.imageHandles.keys()].sort(compareCollated),
    tree,
    backlinks: manifest.backlinkSources,
    tags: manifest.tags,
    census: { sourceConceptCount: insight.sourceConceptCount, sourceKindCounts: insight.sourceKindCounts },
    walk: {
      walkTruncated: manifest.walkTruncated ?? false,
      prunedDirs: manifest.prunedDirs ?? [],
      skippedNoteDirs: manifest.skippedNoteDirs ?? [],
      unreadNotes: [],
    },
  }));
}

/** JSON with every object's keys in code unit order, so two languages write the same text. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

const digestsOf = (held) => Object.fromEntries(Object.entries(held).map(([name, list]) => [name, createHash('sha256').update(canonicalJson(list)).digest('hex').slice(0, 16)]));

const recordedBytes = (bytes) => {
  const text = bytes.toString('utf8');
  return Buffer.from(text, 'utf8').equals(bytes) ? { text } : { base64: bytes.toString('base64') };
};
const bytesOf = ({ text, base64 }) => (base64 === undefined ? Buffer.from(text, 'utf8') : Buffer.from(base64, 'base64'));
const filesOf = (input) => new Map(input.map(({ path: file, mtime, ...bytes }) => [file, { bytes: bytesOf(bytes), mtime }]));
const inputOf = (files) => [...files].map(([file, { bytes, mtime }]) => ({ path: file, mtime, ...recordedBytes(bytes) }));
const timed = (pairs) => new Map(pairs.map(([file, content], at) => [file, { bytes: Buffer.from(content), mtime: FIRST_MTIME + at * 1234 }]));

function onDisk(folder, prefix = '') {
  return readdirSync(path.join(folder, prefix), { withFileTypes: true }).flatMap((entry) => {
    const file = `${prefix}${entry.name}`;
    if (entry.isDirectory()) return onDisk(folder, `${file}/`);
    return entry.isFile() ? [[file, readFileSync(path.join(folder, file))]] : [];
  }).sort(([a], [b]) => (a < b ? -1 : 1));
}

/** The sample as a screen in `locale` reads it: each overlay file over the English one. */
function storefront(locale) {
  const files = new Map(onDisk(path.join(ROOT, 'samples/storefront')));
  const overlay = path.join(ROOT, `samples/storefront.${locale}`);
  if (existsSync(overlay)) for (const [file, bytes] of onDisk(overlay)) files.set(file, bytes);
  return [...files];
}

/** Fifty batches of one to six saves, new notes, deletions, renames and whole folders that leave or arrive. */
function savedBatches(files) {
  const draws = createDraws(77);
  const held = new Map(files);
  let mtime = FIRST_MTIME + 10_000_000;
  return Array.from({ length: BATCHES }, (_, batch) => {
    const writes = new Map();
    const put = (file, text) => {
      mtime += 1000;
      held.set(file, { bytes: Buffer.from(text), mtime });
      writes.set(file, { path: file, mtime, text });
    };
    const drop = (file) => {
      held.delete(file);
      writes.set(file, { path: file });
    };
    const notes = () => [...held.keys()].filter((file) => file.endsWith('.md')).sort();
    const slugs = () => notes().map((file) => file.slice(0, -3));
    const kindAt = (slug) => ({ domains: 'domain', capabilities: 'capability', elements: 'element', projects: 'project' })[slug.split('/')[0]] ?? null;
    for (let edits = 1 + draws.below(6); edits > 0; edits -= 1) {
      const file = draws.pick(notes());
      const slug = file.slice(0, -3);
      const step = draws.below(10);
      if (step < 2) put(file, `${held.get(file).bytes.toString('utf8')}\nOne more line.\n`);
      else if (step < 5) put(file, drawnNote(draws, slug, kindAt(slug), slugs()));
      else if (step < 7) {
        const made = `${draws.pick(['capabilities', 'domains', 'elements', 'elements/made', 'projects'])}/made-${batch}-${edits}`;
        put(`${made}.md`, drawnNote(draws, made, kindAt(made), slugs()));
      } else if (step < 8) drop(file);
      else if (step < 9) {
        const text = held.get(file).bytes.toString('utf8');
        drop(file);
        put(`${slug.split('/').slice(0, -1).concat(`moved-${batch}-${edits}`).join('/')}.md`, text);
      } else put(draws.pick(['sources/plan.pdf', 'sources/notes.md', 'assets/a.png']), `bytes ${mtime}`);
    }
    if (batch % 10 === 9) {
      const folder = draws.pick(slugs().filter((slug) => slug.includes('/'))).split('/')[0];
      const under = [...held.keys()].filter((file) => file.startsWith(`${folder}/`)).slice(0, 12);
      for (const file of under) {
        const text = held.get(file).bytes.toString('utf8');
        drop(file);
        put(`archive-${batch}/${file}`, text);
      }
    }
    return [...writes.values()];
  });
}

async function recordedSaves(modules, input, batches) {
  const files = filesOf(input);
  const after = [];
  for (const batch of batches) {
    for (const { path: file, mtime, ...bytes } of batch) {
      if (mtime === undefined) files.delete(file);
      else files.set(file, { bytes: bytesOf(bytes), mtime });
    }
    after.push(digestsOf(await heldFolder(modules, files)));
  }
  return after;
}

function goldenInputs() {
  const pairs = (entries) => ({ input: inputOf(timed(entries)) });
  const saved = inputOf(timed([...generatedNotes(5, 240), ['sources/plan.pdf', 'one'], ['assets/a.png', 'png']]));
  return {
    'docs-ontology': pairs(onDisk(path.join(ROOT, 'docs/ontology'))),
    'storefront-en': pairs(storefront('en')),
    'storefront-ko': pairs(storefront('ko')),
    'starter-vault-ko': pairs(onDisk(path.join(ROOT, 'templates/starter-vault/ko'))),
    'edge-cases': pairs(edgeCaseFiles()),
    'generated-2000': { ...pairs(generatedNotes(2026, 2000)), digestsOnly: true },
    'saved-batches': { input: saved, batches: savedBatches(filesOf(saved)) },
  };
}

/** The recorded input with the answer the TypeScript gives now. */
async function answered(modules, { input, batches, digestsOnly }) {
  if (batches) return { input, batches, after: await recordedSaves(modules, input, batches) };
  const held = await heldFolder(modules, filesOf(input));
  return digestsOnly ? { input, digestsOnly, digests: digestsOf(held) } : { input, held };
}

async function main(argv) {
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
    const modules = Object.fromEntries(await Promise.all(Object.entries(MODULES).map(async ([name, file]) => [name, await server.ssrLoadModule(file)])));
    const dump = argv.find((arg) => arg.startsWith('--dump='))?.slice('--dump='.length);
    if (argv.includes('--check')) {
      const stale = [];
      for (const file of readdirSync(GOLDENS).filter((name) => name.endsWith('.json.gz'))) {
        const recorded = JSON.parse(gunzipSync(readFileSync(path.join(GOLDENS, file))));
        if (canonicalJson(await answered(modules, recorded)) !== canonicalJson(recorded)) stale.push(file);
      }
      if (stale.length > 0) {
        process.stderr.write(`open-folder goldens: TypeScript answers differently now: ${stale.join(', ')}\n`);
        process.exitCode = 1;
      }
      return;
    }
    mkdirSync(GOLDENS, { recursive: true });
    for (const [name, golden] of Object.entries(goldenInputs())) {
      if (dump) {
        if (!golden.batches) writeFileSync(path.join(dump, `${name}.json`), JSON.stringify(await heldFolder(modules, filesOf(golden.input))));
        continue;
      }
      const bytes = gzipSync(JSON.stringify(await answered(modules, golden)), { level: 9 });
      writeFileSync(path.join(GOLDENS, `${name}.json.gz`), bytes);
      process.stdout.write(`${name}: ${golden.input.length} files, ${bytes.length} bytes\n`);
    }
  } finally {
    await server.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
