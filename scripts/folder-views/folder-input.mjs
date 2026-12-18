/**
 * A folder as the holder of an open folder hands it to `src-tauri/crates/folder-views`: concepts,
 * relations and documents by position. The app's Rust reads the folder, and Vite loads the page's
 * own mirror of what it sends.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startOpenFolder } from '../design/look/open-folder-program.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LANGUAGES = ['ko', 'en', 'ja', 'zh'];
export const NOW = Date.parse('2026-12-17T03:00:00Z');

const FILES = {
  stream: '/src/entities/vault-session/model/held-folder/folder-stream.ts',
  mirror: '/src/entities/vault-session/model/held-folder/folder-mirror.ts',
  insight: '/src/features/vault-ontology/model/use-ontology-insight.ts',
};

export async function withTypeScript(run) {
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

/** The folder `files` as the app's Rust opens it and the page's mirror holds it. */
async function mirrorThroughRust(modules, files) {
  let lists = null;
  const stream = new modules.stream.FolderStream(
    {
      progress() {},
      arriving() {},
      settled(settled) {
        lists = settled;
      },
      failed(error) {
        throw new Error(`Rust could not read the folder: ${error}`);
      },
    },
    () => {
      throw new Error('a message of the folder was missed');
    },
  );
  const answered = await startOpenFolder(files.map(([relativePath, text, mtimeMs]) => ({ relativePath, mtimeMs, content: text })));
  if ('error' in answered) throw new Error(answered.error);
  for (const message of answered.ok.messages) stream.take(message);
  if (!lists) throw new Error('Rust sent no whole folder');
  return modules.mirror.mirrorOf(lists, 'vault', modules.mirror.createMirrorMemory());
}

const frontmatterText = (text) => /^\uFEFF?(---\r?\n[\s\S]*?\r?\n---)(?:\r?\n|$)/.exec(text)?.[1] ?? '';

/** The lists' input: what the app holds of a folder once it has read it. */
export async function heldFolder(modules, files) {
  const textAt = new Map(files.map(([file, text]) => [file.normalize('NFC'), text]));
  const { manifest, ontology } = await mirrorThroughRust(modules, files);
  const insights = Object.fromEntries(LANGUAGES.map((language) => [language, modules.insight.derivationToInsight(ontology, language)]));
  return { manifest, insights, frontmatter: manifest.docs.map((doc) => frontmatterText(textAt.get(doc.path) ?? '')) };
}

const positions = (items, key) => new Map(items.map((item, at) => [key(item), at]));
const shownName = ({ display, title }) => display ?? title;

/** The concepts and relations as the crate is handed them. */
export function graphInput(insights) {
  const { nodes, edges } = insights.en;
  return {
    concepts: nodes.map((node, at) => [node.id, node.kind, node.projectIds, ...LANGUAGES.map((language) => shownName(insights[language].nodes[at]))]),
    relations: edges.map(({ from, to, type }) => [from, to, type]),
  };
}

export function documentInput({ manifest, frontmatter }) {
  return manifest.docs.map((doc, at) => [doc.slug, doc.path, doc.title, doc.description || doc.definitionPreview || '', doc.tags, doc.linksOut, doc.mtime, frontmatter[at]]);
}

/** Each folder's entries as the manifest lists them: `[is a folder, path, name shown without a display name, position of its note]`. */
export function treeInput({ docs, tree }) {
  const at = positions(docs, (doc) => doc.slug);
  const folders = [];
  const visit = (node) => {
    if (!node.children) return;
    folders.push([node.path, node.children.map((child) => [child.type === 'dir' ? 1 : 0, child.path, child.title ?? child.name, at.get(child.slug) ?? -1])]);
    node.children.forEach(visit);
  };
  visit(tree);
  return folders;
}

/** Each listed wiki page: slug, title, the date it records, how many sources it names, the codes its check found. */
export function wikiInput({ docs }, codes) {
  const pages = docs.filter(({ slug, frontmatter }) => slug.startsWith('wiki/') && !String(frontmatter.kind ?? '').trim());
  return pages.map(({ slug, title, frontmatter }) => [slug, title, frontmatter.compiled_at ?? null, [frontmatter.sources ?? []].flat().length, codes.get(slug) ?? []]);
}

const WAITING_STATES = new Set(['not-compiled', 'stale', 'partial']);
export const sourceInput = (sources) => sources.map((row) => [
  row.path, row.format, row.state, (WAITING_STATES.has(row.state) && row.bytes > 0) || row.reviewPages?.length > 0 ? 1 : 0, row.compiledDay ?? -1,
]);
