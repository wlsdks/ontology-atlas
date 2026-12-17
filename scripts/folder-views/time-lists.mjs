/**
 * Times the app's TypeScript for every list `src-tauri/crates/folder-views` answers, and writes the
 * same input for the crate's own timing:
 *
 *   node scripts/folder-views/time-lists.mjs 20000 <scratch>/input.json
 *   cargo run --release -p folder-views --example list_timing -- <scratch>/input.json
 *
 * Each line is the median of nine runs after two that warm the engine up.
 */
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

import { documentInput, graphInput, heldFolder, inLanguage, NOW, sourceInput, treeInput, wikiInput, withTypeScript } from './ask-typescript.mjs';
import { generatedNotes, generatedSources, generatedWikiFacts } from './generated-folder.mjs';

const [count, file] = [Number(process.argv[2]), process.argv[3]];
if (!Number.isInteger(count) || count < 1 || !file) {
  process.stderr.write('usage: time-lists.mjs <notes> <input file to write>\n');
  process.exit(2);
}
const LANGUAGE = 'ko';
const ASKED = { projectSlug: 'store', projectName: 'Order', aliases: ['second'] };

function timed(name, run) {
  const times = [];
  for (let round = 0; round < 11; round += 1) {
    const start = performance.now();
    run(round);
    times.push(performance.now() - start);
  }
  const [median] = times.slice(2).sort((a, b) => a - b).slice(4, 5);
  process.stdout.write(`${name.padEnd(44)} ${median.toFixed(3).padStart(10)} ms\n`);
}

await withTypeScript(async (modules) => {
  const files = generatedNotes(2026, count);
  const held = await heldFolder(modules, files);
  const { docs, tree } = held.manifest;
  const insight = held.insights[LANGUAGE];
  const { nodes, edges } = insight;
  const wikiFacts = generatedWikiFacts(11, files.map(([name]) => name.slice(0, -3)).filter((slug) => slug.startsWith('wiki/')));
  const wiki = wikiInput(modules, docs, wikiFacts);
  const sources = generatedSources(13, count);
  writeFileSync(file, JSON.stringify({ input: {
    ...graphInput(held.insights),
    documents: documentInput(held),
    folders: treeInput(held.manifest),
    now: NOW,
    wiki: wiki.pages.map((page) => [page.slug, page.title, page.compiledAt, page.sourcePaths.length, wikiFacts.codes.get(page.slug) ?? []]),
    wikiLinks: wikiFacts.links.map(({ slug, behind, unhashed }) => [slug, behind, unhashed]),
    wikiFindings: wikiFacts.findings.map(({ code, pages }) => [code, pages]),
    sources: sourceInput(modules, sources),
  } }));
  process.stdout.write(`${docs.length} notes, ${nodes.length} concepts, ${edges.length} relations, ${wiki.pages.length} wiki pages, ${sources.length} sources\n`);

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const domain = nodes.find((node) => node.kind === 'domain');
  const { tree: index, census, mapCensus, structure, metrics, realm, related, treeOrder, collection, shape } = modules;
  inLanguage(LANGUAGE, () => {
    timed('index tree', () => index.flattenTree(index.buildOntologyTree(nodes, edges).roots));
    timed('domain census', () => census.computeDomainCensusRows(nodes, edges));
    timed('map census', () => mapCensus.computeCanonicalCensus(nodes, edges));
    timed('degrees', () => structure.computeDegreeCentrality(nodes, edges));
    timed('nearest domain of every concept', () => {
      const holders = structure.buildContainmentParents(edges, nodeById);
      for (const node of nodes) structure.nearestDomainId(node, holders, nodeById);
    });
    timed('metrics of one project', () => metrics.buildProjectOntologyMetrics(nodes, edges, 'store'));
    const { roots } = index.buildOntologyTree(nodes, edges);
    timed('ledger of one domain', () => {
      const subtree = realm.findRealmSubtree(roots, domain.id);
      realm.computeRealmCensus(subtree);
      realm.computeRealmBoundary({ edges, memberIds: realm.collectRealmMemberIds(subtree), nodeById });
    });
    timed('related notes', () => related.findRelatedDocs(docs, ASKED, 50));
    timed('folder contents and collections', () => {
      shape.countVaultContents(docs);
      shape.describeVaultShape(docs);
      collection.filterDocsByCollection(docs, 'guides');
      collection.filterDocsByCollection(docs, 'ontology');
    });
    timed('tags of every note', () => Object.entries(collection.buildTagIndexForDocs(docs)));
    const docsBySlug = new Map(docs.map((doc) => [doc.slug, doc]));
    const shownName = (node) => modules.display.resolveLocaleDisplayName(node.slug ? docsBySlug.get(node.slug)?.frontmatter : undefined, LANGUAGE, node.title ?? node.name);
    timed('documents tree, newest first', () => {
      const recency = treeOrder.buildDocsTreeRecencyIndex(tree, docsBySlug);
      const visit = (node) => {
        if (!node.children) return;
        treeOrder.sortDocsTreeNodes(node.children, { sort: 'recent', group: 'folders', locale: LANGUAGE, shownName, recency });
        node.children.forEach(visit);
      };
      visit(tree);
    });
  });
  const built = () => {
    const builder = new modules.wiki.WikiIndexBuilder(LANGUAGE);
    builder.retarget(wiki.pages, wiki.facts);
    builder.advance();
    builder.groups();
    return builder;
  };
  timed('wiki index', built);
  const builder = built();
  timed('wiki index, one page saved', (round) => {
    const pages = [...wiki.pages];
    pages[round] = { ...pages[round], title: `Saved ${round}` };
    builder.retarget(pages, wiki.facts);
    builder.advance();
    builder.groups();
  });
  const counted = () => {
    const groups = new modules.groups.SourceGroupIndex();
    groups.sync(sources);
    return groups;
  };
  timed('source groups', counted);
  const groups = counted();
  timed('source groups, one source changed', (round) => {
    const changed = [...sources];
    changed[round] = { ...changed[round], state: round % 2 ? 'stale' : 'compiled' };
    groups.sync(changed);
  });
  timed('sources table', () => {
    const rows = new modules.table.AlikeFolds().fold(groups.list('folder'), new Set());
    modules.table.sortTableRows(rows, { column: 'waiting', direction: 'descending' }, () => 0);
  });
});
