/**
 * Asks the app's TypeScript for every list `src-tauri/crates/folder-views` answers, in the compact
 * form the Rust tests read: concepts, relations and documents by position, text only as input.
 * Vite loads the modules as the app does; the folder itself is read by the app's Rust open.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startOpenFolder } from '../design/look/open-folder-program.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const LANGUAGES = ['ko', 'en', 'ja', 'zh'];
/** The reader's clock and zone: Korea has no summer time, so one offset holds for every date. */
export const NOW = Date.parse('2026-12-17T03:00:00Z');
process.env.TZ = 'Asia/Seoul';
const TODAY = 20804;

const FILES = {
  vault: '/src/entities/docs-vault/index.ts',
  stream: '/src/entities/vault-session/model/held-folder/folder-stream.ts',
  mirror: '/src/entities/vault-session/model/held-folder/folder-mirror.ts',
  insight: '/src/features/vault-ontology/model/use-ontology-insight.ts',
  tree: '/src/entities/knowledge-graph/lib/ontology-tree/build-tree.ts',
  census: '/src/entities/knowledge-graph/lib/ontology-tree/census/domain-census.ts',
  mapCensus: '/src/entities/knowledge-graph/lib/ontology-tree/census/canonical-census.ts',
  structure: '/src/entities/knowledge-graph/lib/ontology-tree/graph-structure.ts',
  metrics: '/src/entities/knowledge-graph/lib/project-ontology-metrics.ts',
  realm: '/src/views/home/lib/index-panel/realm-ledger.ts',
  related: '/src/entities/docs-vault/lib/doc-navigation/related-docs.ts',
  display: '/src/shared/lib/locale-text/locale-display-name.ts',
  treeOrder: '/src/widgets/docs-vault/lib/tree-order.ts',
  collection: '/src/views/docs-vault/lib/docs-vault-collection.ts',
  shape: '/src/shared/lib/vault-folder/vault-shape.ts',
  wikiFacts: '/src/entities/docs-vault/lib/library/wiki-page-facts.ts',
  wiki: '/src/views/library/lib/wiki/wiki-index.ts',
  groups: '/src/widgets/library-sources-overview/model/source-group-index.ts',
  table: '/src/widgets/library-sources-overview/model/table-rows.ts',
  states: '/src/widgets/library-sources-overview/model/source-states.ts',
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

/** A call that names no language collates in `language`, as it does in an app running in it. */
export function inLanguage(language, run) {
  const own = String.prototype.localeCompare;
  const { compare } = new Intl.Collator(language);
  String.prototype.localeCompare = function localeCompare(that, locales, options) {
    return locales === undefined ? compare(String(this), that) : own.call(this, that, locales, options);
  };
  try {
    return run();
  } finally {
    String.prototype.localeCompare = own;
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

function indexTree(modules, { nodes, edges }) {
  const at = positions(nodes, (node) => node.id);
  return modules.tree.flattenTree(modules.tree.buildOntologyTree(nodes, edges).roots).map(({ node, depth }) => [at.get(node.id), depth]);
}

/** One domain or project's ledger: its counts, every relation that leaves it, and the first crossings. */
function realmOf(modules, { edges }, roots, nodeById, at, relationAt, id) {
  const { findRealmSubtree, computeRealmCensus, computeRealmBoundary, collectRealmMemberIds } = modules.realm;
  const subtree = findRealmSubtree(roots, id);
  if (!subtree) return [at.get(id), null];
  const census = computeRealmCensus(subtree);
  const boundary = computeRealmBoundary({ edges, memberIds: collectRealmMemberIds(subtree), nodeById });
  return [at.get(id), [census.elementCount, census.capabilityCount, census.domainCount, census.descendantCount, census.depth, boundary.total],
    boundary.crossings.slice(0, 12).map((row) => [relationAt.get(row.edgeId), at.get(row.outsideId), at.get(row.jumpRealmId)])];
}

export function graphAnswers(modules, insight, realmLimit = Infinity) {
  const { nodes, edges } = insight;
  const at = positions(nodes, (node) => node.id);
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const holders = modules.structure.buildContainmentParents(edges, nodeById);
  const degrees = modules.structure.computeDegreeCentrality(nodes, edges);
  const census = modules.mapCensus.computeCanonicalCensus(nodes, edges);
  const projects = [...new Set(nodes.flatMap((node) => node.projectIds))];
  const { roots } = modules.tree.buildOntologyTree(nodes, edges);
  const relationAt = positions(edges, (edge) => edge.id);
  return {
    mapCensus: [census.conceptCount, census.relationCount],
    containers: nodes.map((node) => at.get(holders.get(node.id)) ?? -1),
    nearestDomains: nodes.map((node) => at.get(modules.structure.nearestDomainId(node, holders, nodeById)) ?? -1),
    degrees: nodes.map((node) => degrees.get(node.id)),
    capabilitiesUnder: modules.census.computeDomainCensusRows(nodes, edges, ['domain', 'project', 'capability'], { collectCapabilityIds: true })
      .map((row) => [at.get(row.id), row.capabilityIds.map((id) => at.get(id))])
      .filter(([, ids]) => ids.length > 0)
      .sort(([a], [b]) => a - b),
    projects: [...projects, 'nobody'].map((slug) => {
      const metrics = modules.metrics.buildProjectOntologyMetrics(nodes, edges, slug);
      return [slug, metrics.domains, metrics.capabilities, metrics.elements, metrics.documents, metrics.relations];
    }),
    realms: nodes.filter((node) => node.kind === 'domain' || node.kind === 'project').slice(0, realmLimit)
      .map((node) => realmOf(modules, insight, roots, nodeById, at, relationAt, node.id)),
  };
}

/** The lists whose order follows the reader's language. */
export function orderedGraphAnswers(modules, insight) {
  const at = positions(insight.nodes, (node) => node.id);
  return {
    index: indexTree(modules, insight),
    census: modules.census.computeDomainCensusRows(insight.nodes, insight.edges).map((row) => [at.get(row.id), row.capabilityCount, row.elementCount]),
  };
}

const TREE_ORDERS = ['name', 'recent'].flatMap((sort) => ['folders', 'docs'].map((group) => ({ sort, group })));

/** Every folder's entries in the order a sidebar shows them, as positions in the manifest's own order. */
export function treeOrders(modules, { docs, tree }, language) {
  const docsBySlug = new Map(docs.map((doc) => [doc.slug, doc]));
  const named = (node) => modules.display.resolveLocaleDisplayName(node.slug ? docsBySlug.get(node.slug)?.frontmatter : undefined, language, node.title ?? node.name);
  const recency = modules.treeOrder.buildDocsTreeRecencyIndex(tree, docsBySlug);
  return TREE_ORDERS.map(({ sort, group }) => {
    const lists = [];
    const visit = (node) => {
      if (!node.children) return;
      const at = new Map(node.children.map((child, index) => [child, index]));
      lists.push(modules.treeOrder.sortDocsTreeNodes(node.children, { sort, group, locale: language, shownName: named, recency: sort === 'recent' ? recency : undefined }).map((child) => at.get(child)));
      node.children.forEach(visit);
    };
    visit(tree);
    return lists;
  });
}

const KOREAN_NAME = JSON.parse(readFileSync(new URL('names.json', import.meta.url), 'utf8')).askedInKorean;
const RELATED_ASKED = [
  { projectSlug: 'store', projectName: 'Order', aliases: ['second'] },
  { projectSlug: KOREAN_NAME, projectName: KOREAN_NAME },
];

function relatedDocuments(modules, docs, asked, limit) {
  const at = positions(docs, (doc) => doc.slug);
  return modules.related.findRelatedDocs(docs, asked, limit).map((match) => [at.get(match.doc.slug), match.score, match.reasons]);
}

export function documentAnswers(modules, { manifest, insights }) {
  const { docs } = manifest;
  const c = modules.collection;
  const at = positions(docs, (doc) => doc.slug);
  const projects = insights.en.nodes.filter((node) => node.kind === 'project').slice(0, 5);
  const asked = [...projects.map((node) => ({ projectSlug: node.id.slice('project:'.length), projectName: node.title })), ...RELATED_ASKED];
  const contents = modules.shape.countVaultContents(docs);
  const shape = modules.shape.describeVaultShape(docs);
  return {
    collections: docs.map((doc) => (c.resolveDocsVaultCollection(doc) === 'ontology' ? 1 : 0) + (c.isAuthorableOntologyDocument(doc) ? 2 : 0) + (c.isArchitectureProfile(doc) ? 4 : 0)),
    firstReadable: at.get(c.firstReadableSlug(docs)) ?? -1,
    initial: ['guides', 'ontology'].map((preferred) => c.resolveInitialDocsCollection(docs, preferred)),
    tags: ['all', 'guides', 'ontology'].map((name) => Object.entries(c.buildTagIndexForDocs(c.filterDocsByCollection(docs, name))).map(([tag, slugs]) => [tag, slugs.map((slug) => at.get(slug))])),
    contents: [contents.docCount, contents.conceptCount, contents.folderKind, shape.map, shape.wiki, shape.organization, shape.organizationDocuments],
    related: asked.map((ask) => [ask, relatedDocuments(modules, docs, ask, 50)]),
  };
}

/** The wiki pages of a folder with what its checks said: the index's input. */
export function wikiInput(modules, docs, { codes, links, findings }) {
  const pages = modules.wikiFacts.selectWikiPages(docs);
  return { pages, facts: {
    verdicts: new Map([...codes].map(([slug, found]) => [slug, { problems: found.map((code) => ({ code })) }])),
    writeUpsBySource: new Map([['sources/any.pdf', links.map(({ slug, behind, unhashed }) => ({ slug, title: slug, freshness: behind ? 'behind' : 'current', ...(unhashed ? { unhashed: true } : {}) }))]]),
    findings: findings.map((finding) => ({ ...finding, summary: '' })),
    nowMs: NOW,
  } };
}

export function wikiIndex(modules, { pages, facts }, language) {
  const at = positions(pages, (page) => page.slug);
  const builder = new modules.wiki.WikiIndexBuilder(language);
  builder.retarget(pages, facts);
  builder.advance();
  return builder.groups().map(({ key, count, entries }) => [key, count, entries.length, builder.group(key).entries.map((entry) => at.get(entry.page.slug))]);
}

export function wikiReasons(modules, { pages, facts }) {
  const builder = new modules.wiki.WikiIndexBuilder('ko');
  builder.retarget(pages, facts);
  builder.advance();
  return pages.map((page) => {
    const entry = builder.entry(page.slug);
    return [Number.isNaN(entry.writtenAtMs) ? null : entry.writtenAtMs, entry.reasons.map((reason) => (reason.kind === 'rule' ? reason.code : reason.kind))];
  });
}

const SORTS = ['name', 'sources', 'withPage', 'waiting', 'latest'].flatMap((column) => ['ascending', 'descending'].map((direction) => ({ column, direction })));

function foldedTable(modules, index, grouping, writing, sort) {
  const rows = new modules.table.AlikeFolds().fold(index.list(grouping), writing);
  return modules.table.sortTableRows(rows, sort, (row) => modules.table.rowLatestDay(row, (group) => index.latestDay(group, TODAY)));
}

export function sourceAnswers(modules, sources) {
  const index = new modules.groups.SourceGroupIndex();
  index.sync(sources);
  const shape = index.shape;
  const writing = new Set(index.list('folder').slice(0, 2).map((group) => group.key));
  return {
    today: TODAY,
    writing: [...writing],
    shape: [shape.folders, shape.firstLevel, shape.types, modules.groups.automaticGrouping(shape, null), modules.groups.automaticGrouping(shape, 3)],
    groups: ['folder', 'type'].map((grouping) => index.list(grouping).map((group) => [group.key, group.name, group.total, [...group.byState], group.waiting, index.latestDay(group, TODAY)]).sort(([a], [b]) => (a < b ? -1 : 1))),
    tables: ['folder', 'type'].map((grouping) => SORTS.map((sort) => foldedTable(modules, index, grouping, writing, sort).map((row) => [row.key, row.group.total, row.group.waiting, row.members?.length ?? 0, row.range?.first.key ?? '', row.range?.last.key ?? '']))),
  };
}

export const sourceInput = (modules, sources) => sources.map((row) => [row.path, row.format, row.state, modules.vault.sourceNeedsCompile(row) ? 1 : 0, row.compiledDay ?? -1]);
