#!/usr/bin/env node
// Writes the answers `tests/recorded_models.rs` asks of Rust, from the TypeScript this crate takes
// over (`containment-tree.ts`, `dial-model.ts`, `order.ts`, `links.ts`, `sample-map-graph.ts`):
//   node src-tauri/crates/map-model/tools/write-goldens.mjs
// It runs at the commit that added it; each of those files is deleted once Rust answers for it.
// `models.json.gz` holds graphs, each with its rows and its answers; `edits.json.gz` holds one folder
// and 200 edits of it, each with a digest of the model the TypeScript makes of the edited folder.
//   node src-tauri/crates/map-model/tools/write-goldens.mjs --time=2000 --time=20000 --rows=<folder>
// instead prints what the model costs in Node for that many concepts and writes their rows for
// `cargo run --release -p map-model --example model_timing`.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { createServer } from 'vite';

import { generateScaleVault } from '../../../../scripts/perf/gen-scale-vault.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const GOLDENS = path.join(ROOT, 'src-tauri/crates/map-model/tests/goldens');
const KINDS = ['project', 'domain', 'capability', 'element', 'other'];
const MAP_KINDS = new Set(KINDS.slice(0, 4));
const EDITS = 200;

const MODULES = {
  docsVault: '/src/entities/docs-vault/index.ts',
  memory: '/tests/helpers/memory-vault.ts',
  tree: '/src/widgets/ontology-map/model/containment-tree.ts',
  dialModel: '/src/widgets/ontology-map/dial/dial-model.ts',
  links: '/src/widgets/ontology-map/dial/links.ts',
  order: '/src/widgets/ontology-map/dial/order.ts',
  sample: '/src/views/sample-map/lib/sample-map-graph.ts',
};

/** A 32-bit generator (xorshift); the same seed draws the same graph everywhere. */
function createDraws(seed) {
  let state = seed >>> 0 || 1;
  const next = () => {
    state = (state ^ (state << 13)) >>> 0;
    state = (state ^ (state >>> 17)) >>> 0;
    state = (state ^ (state << 5)) >>> 0;
    return state / 2 ** 32;
  };
  const below = (limit) => Math.floor(next() * limit);
  return { below, chance: (share) => next() < share, pick: (items) => items[below(items.length)] };
}

/** The graph as the map reads it: rows `[id, name, kind]` and `[from, to, type]`. */
const asKind = (kind) => (MAP_KINDS.has(kind) ? kind : 'other');

/** The model the world build makes from the map's nodes and edges (`build-dial-world.ts`, `map-adapter.ts`). */
function dialModelOf({ tree: rules, dialModel }, concepts, relations) {
  const nodes = concepts.filter(([, , kind]) => MAP_KINDS.has(kind)).map(([id, label, kind]) => ({ id, label, kind }));
  const ids = new Set(nodes.map((node) => node.id));
  const edges = relations
    .filter(([from, to]) => from !== to && ids.has(from) && ids.has(to))
    .map(([source, target, relationType]) => ({ source, target, relationType, kind: relationType === 'contains' ? 'contains' : 'depends' }));
  const tree = rules.readContainmentTree(nodes, edges);
  const dependencies = rules.rollDomainDependencies(tree, edges);
  return dialModel.buildDialModel({
    tree,
    dependencies,
    flows: rules.rollDirectedDomainFlows(dependencies, rules.rollRelatesDomainPairs(tree, edges)),
    elementIds: nodes.filter((node) => node.kind === 'element').map((node) => node.id),
    relates: rules.rollRelatesCapabilityPairs(tree, edges),
    direct: rules.directRelations(edges),
  });
}

/** A TypeScript model in the shape `MapModel` serialises to. */
function recordedModel(modules, model, order) {
  return {
    project: model.projectId === null ? null : { id: model.projectId, name: model.projectLabel },
    domains: model.domains.map((domain) => ({
      id: domain.id,
      name: domain.label,
      capabilities: domain.capabilityIds,
      elements: domain.directElementIds,
      elementCount: domain.elementCount,
      dependents: model.dependents.get(domain.id),
      ownLinks: modules.links.ownLinkCount(model, domain.id),
    })),
    capabilities: model.domains.flatMap((domain) => domain.capabilityIds.map((id) => {
      const { label, domainId, elementIds, needsAcross, usedAcross } = model.capabilityById.get(id);
      return { id, name: label, domain: domainId, elements: elementIds, needsAcross, usedAcross };
    })),
    flows: model.flows.map(({ a, b, ab, ba }) => ({ a, b, ab, ba })),
    dependencies: model.capabilityDependencies.map(({ from, to }) => ({ from, to })),
    related: model.capabilityRelates.map(({ a, b }) => ({ a, b })),
    loose: model.orphanIds,
    relations: model.conceptRelations.map(({ from, to, kind }) => ({ from, to, kind })),
    order,
  };
}

function modelAnswer(modules, { concepts, relations }) {
  const model = dialModelOf(modules, concepts, relations);
  const { order } = modules.order.circularDomainOrder(model, null);
  return { model, recorded: recordedModel(modules, model, order) };
}

/** What `/sample` reads of the graph; a neighbour is a concept's place in the list. */
function sampleAnswer(modules, { concepts, relations, summaries, sources }) {
  const graph = modules.sample.buildSampleMapGraph({
    nodes: concepts.map(([id, title, kind], at) => ({ id, title, kind, summary: summaries[at] ?? undefined, sourceSlug: 'x', hasOwnDocument: true })),
    edges: relations.map(([from, to, type], at) => ({ id: `${from}--${type}-->${to}`, from, to, type, sourceSlug: sources[at] })),
  }, 'en');
  const place = new Map(graph.nodes.map((node, at) => [node.id, at]));
  return {
    concepts: graph.nodes.map((node) => {
      const { name, summary, connections } = graph.conceptById.get(node.id);
      const places = (role) => (connections[role].length > 0 ? connections[role].map((row) => place.get(row.id)) : undefined);
      return {
        id: node.id,
        name,
        kind: node.kind,
        summary: summary ?? undefined,
        hub: node.isHub || undefined,
        links: node.fullDegree,
        members: node.descendantCount,
        needs: places('dependsOn'),
        neededBy: places('usedBy'),
        contains: places('contains'),
        belongsTo: places('belongsTo'),
        related: places('related'),
      };
    }),
    relations: graph.edges.map((edge) => [place.get(edge.source), place.get(edge.target), edge.relationType, edge.declaredBySlug]),
  };
}

/** A domain's partners on each side, and the domain order a session that drew `previous` keeps. */
function askedAnswers(modules, model, draws) {
  const ids = model.domains.map((domain) => domain.id);
  const previous = ids.filter(() => draws.chance(0.8)).map((id) => [draws.below(1 << 20), id]).sort(([a], [b]) => a - b).map(([, id]) => id);
  previous.splice(draws.below(previous.length + 1), 0, 'domain:gone');
  return {
    partners: ids.map((id) => {
      const { needs, usedBy } = modules.tree.domainPartners(model.flows, id);
      const pairs = (list) => list.map(({ domainId, links }) => ({ domain: domainId, links }));
      return { needs: pairs(needs), usedBy: pairs(usedBy) };
    }),
    previous,
    orderAfter: modules.order.circularDomainOrder(model, previous).order,
  };
}

function filesUnder(folder, prefix = '') {
  return readdirSync(path.join(folder, prefix), { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
    .flatMap((entry) => (entry.isDirectory() ? filesUnder(folder, `${prefix}${entry.name}/`) : entry.name.endsWith('.md') ? [`${prefix}${entry.name}`] : []))
    .sort();
}

/** A folder's graph in `locale`, as the screens hold it; `overlay` files lie over the folder's. */
async function folderGraph(modules, folder, locale, overlay = null) {
  const files = {};
  for (const root of [folder, overlay]) {
    if (root && existsSync(root)) for (const file of filesUnder(root)) files[file] = readFileSync(path.join(root, file), 'utf8');
  }
  const { build } = await modules.docsVault.buildLocalManifestWithEntries(new modules.memory.MemoryVault(files).root());
  const graph = modules.docsVault.deriveOntologyFromVault(build.manifest);
  return {
    concepts: graph.nodes.map((node) => [node.id, (node.displayLocales?.[locale] || node.display) ?? node.title, asKind(node.kind)]),
    summaries: graph.nodes.map((node) => node.summary ?? null),
    relations: graph.edges.map((edge) => [edge.from, edge.to, edge.type]),
    sources: graph.edges.map((edge) => edge.sourceSlug),
  };
}

async function generatedGraph(modules, files) {
  const folder = mkdtempSync(path.join(tmpdir(), 'map-model-'));
  try {
    generateScaleVault(folder, files, 'all');
    return await folderGraph(modules, folder, 'en');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const NAMES = ['결제', 'Order', 'order 2', 'order 10', 'order 010', 'Ångström', '𝒜 (math)', 'Ａ wide', 'cart', 'Cart', 'refund', '환불', 'x2', ' ', 'r-1', 'r_1'];
/** 𝒜 sorts before Ａ by UTF-16 unit and after it by code point. */
const TAILS = ['cart', '결제', '𝒜', 'Ａ', 'order', 'z', 'a-b', 'a', 'a\u0001', 'Ångström'];
const RELATIONS = ['contains', 'contains', 'depends_on', 'depends_on', 'depends_on', 'related_to', 'describes', 'is_a'];

/** A note of a drawn folder: one concept and the relations the note declares. */
function drawnNote(draws, at, ids) {
  const kind = draws.pick(['domain', 'capability', 'capability', 'capability', 'element', 'element', 'element', 'element', 'project', 'other']);
  const note = { concept: [`${kind}:${draws.pick(TAILS)}-${at}`, draws.pick(NAMES), kind], relations: [] };
  redeclare(draws, note, ids);
  return note;
}

/** Draws a note's relations again: ends of any kind, loops, and names no note has. */
function redeclare(draws, note, ids) {
  const [id, , kind] = note.concept;
  const all = [...ids, id, 'element:nowhere'];
  const likely = kind === 'domain' || kind === 'project' ? 'contains' : 'depends_on';
  const seen = new Set();
  note.relations = [];
  for (let count = draws.below(6); count > 0; count -= 1) {
    const type = draws.chance(0.5) ? likely : draws.pick(RELATIONS);
    const other = draws.pick(all);
    const relation = type === 'contains' && draws.chance(0.5) ? [other, id, type] : [id, other, type];
    if (seen.has(relation.join('\0'))) continue;
    seen.add(relation.join('\0'));
    note.relations.push(relation);
  }
}

/** The lists a folder's notes make; a relation two notes declare is the earlier note's, as in a vault. */
function rowsOf(notes) {
  const seen = new Set();
  const relations = notes.flatMap((note) => note.relations.filter((relation) => !seen.has(relation.join('\0')) && seen.add(relation.join('\0'))));
  return { concepts: notes.map((note) => note.concept), relations };
}

function drawnNotes(draws, count) {
  const notes = [];
  for (let at = 0; at < count; at += 1) notes.push(drawnNote(draws, at, notes.map((note) => note.concept[0])));
  return notes;
}

const sameRow = (left, right) => left.length === right.length && left.every((value, at) => value === right[at]);

/** Runs that give way between two lists: `[position, removed, rows]`, positions from before any of them. */
function splicesBetween(before, after) {
  const key = (row) => row.join('\0');
  const at = new Map(after.map((row, index) => [key(row), index]));
  const splices = [];
  let from = 0;
  let to = 0;
  const close = (end, next) => {
    if (end > from || next > to) splices.push([from, end - from, after.slice(to, next)]);
  };
  for (let index = 0; index < before.length; index += 1) {
    const next = at.get(key(before[index]));
    if (next === undefined || next < to || !sameRow(before[index], after[next])) continue;
    close(index, next);
    from = index + 1;
    to = next + 1;
  }
  close(before.length, after.length);
  return splices;
}

/** One save of one to four notes: a new name, other relations, another kind, a note added or removed. */
function editNotes(draws, notes, stamp) {
  const next = notes.map((note) => ({ concept: [...note.concept], relations: note.relations }));
  for (let count = 1 + draws.below(4); count > 0; count -= 1) {
    const ids = next.map((note) => note.concept[0]);
    const at = draws.below(next.length);
    const edit = draws.pick(['name', 'name', 'relations', 'relations', 'relations', 'kind', 'add', 'remove']);
    if (edit === 'name') next[at].concept[1] = draws.pick(NAMES);
    else if (edit === 'relations') redeclare(draws, next[at], ids);
    else if (edit === 'kind') next[at].concept[2] = draws.pick(KINDS);
    else if (edit === 'add') next.splice(at, 0, drawnNote(draws, `${stamp}-${count}`, ids));
    else if (next.length > 1) next.splice(at, 1);
  }
  return next;
}

/** A folder of hand-written edges: what the tests of the TypeScript files ask. */
function handWritten() {
  const c = (id, kind, name = id.toUpperCase()) => [id, name, kind];
  return {
    'empty': { concepts: [], relations: [] },
    'project-alone': { concepts: [c('p', 'project')], relations: [] },
    'no-domain': { concepts: [c('c', 'capability'), c('e', 'element')], relations: [['c', 'e', 'contains']] },
    'two-parents': {
      concepts: [c('q', 'project'), c('p', 'project'), c('d2', 'domain'), c('d1', 'domain'), c('c1', 'capability'), c('c2', 'capability'), c('loose', 'capability'), c('e1', 'element'), c('e2', 'element'), c('e3', 'element'), c('e4', 'element'), c('doc', 'other')],
      relations: [['p', 'd1', 'contains'], ['d2', 'c1', 'contains'], ['d1', 'c1', 'contains'], ['d2', 'c2', 'contains'], ['c2', 'e1', 'contains'], ['c1', 'e1', 'contains'], ['d1', 'e2', 'contains'], ['loose', 'e3', 'contains'], ['d1', 'e3', 'contains'], ['doc', 'e4', 'contains'], ['e1', 'c2', 'depends_on'], ['c2', 'e1', 'depends_on'], ['e2', 'c2', 'depends_on'], ['c1', 'c1', 'depends_on'], ['e3', 'c1', 'depends_on'], ['c1', 'doc', 'depends_on'], ['d1', 'd2', 'depends_on'], ['c1', 'c2', 'related_to'], ['c2', 'c1', 'related_to'], ['e2', 'loose', 'related_to'], ['c1', 'c2', 'is_a'], ['c1', 'c2', 'describes'], ['c1', 'c2', 'depends_on'], ['p', 'c1', 'describes']],
    },
    'contains-cycle': {
      concepts: [c('a', 'capability'), c('b', 'capability'), c('e', 'element'), c('d', 'domain')],
      relations: [['a', 'b', 'contains'], ['b', 'a', 'contains'], ['b', 'e', 'contains'], ['d', 'a', 'contains'], ['a', 'nobody', 'depends_on']],
    },
  };
}

/** Domains joined in a drawn pattern: the search of the order alone, past the count it tries in full. */
function domainRing(draws, domains, share) {
  const concepts = [];
  const relations = [];
  for (let d = 0; d < domains; d += 1) {
    concepts.push([`domain:${d}`, `${draws.pick(NAMES)} ${draws.below(120)}`, 'domain'], [`capability:${d}`, `C ${d}`, 'capability']);
    relations.push([`domain:${d}`, `capability:${d}`, 'contains']);
  }
  for (let from = 0; from < domains; from += 1) {
    for (let to = 0; to < domains; to += 1) {
      if (from === to || !draws.chance(share)) continue;
      relations.push([`capability:${from}`, `capability:${to}`, draws.chance(0.2) ? 'related_to' : 'depends_on']);
      if (draws.chance(0.3)) relations.push([`capability:${from}`, `domain:${to}`, 'depends_on']);
    }
  }
  return { concepts, relations };
}

const write = (name, value) => {
  const bytes = gzipSync(JSON.stringify(value), { level: 9 });
  writeFileSync(path.join(GOLDENS, name), bytes);
  console.log(`${name}: ${bytes.length.toLocaleString('en-US')} bytes`);
};

async function writeModels(modules) {
  const draws = createDraws(20261217);
  const storefront = path.join(ROOT, 'samples/storefront');
  const folders = {
    'docs-ontology': await folderGraph(modules, path.join(ROOT, 'docs/ontology'), 'en'),
    'starter-vault-ko': await folderGraph(modules, path.join(ROOT, 'templates/starter-vault/ko'), 'ko'),
  };
  for (const locale of ['en', 'ko', 'ja', 'zh']) folders[`storefront-${locale}`] = await folderGraph(modules, storefront, locale, `${storefront}.${locale}`);
  const { summaries: _summaries, sources: _sources, ...generated } = await generatedGraph(modules, 2000);
  const graphs = { ...handWritten(), 'generated-2000': generated };
  for (let at = 0; at < 40; at += 1) graphs[`drawn-${at}`] = rowsOf(drawnNotes(draws, 5 + draws.below(90)));
  for (const [domains, share] of [[3, 0.9], [9, 0.4], [10, 0.3], [14, 0.15], [24, 0.5], [40, 0.04], [80, 0.1]]) graphs[`ring-${domains}`] = domainRing(draws, domains, share);
  for (const graph of Object.values(graphs)) {
    if (graph === generated) continue;
    graph.summaries = graph.concepts.map(() => (draws.chance(0.4) ? draws.pick(['  ', ' What it is. ', '무엇인지.', '']) : null));
    graph.sources = graph.relations.map(([from]) => `notes/${from}`);
  }
  write('models.json.gz', Object.entries({ ...folders, ...graphs }).map(([name, graph]) => {
    const { model, recorded } = modelAnswer(modules, graph);
    return { name, ...graph, model: recorded, ...askedAnswers(modules, model, draws), ...(graph.summaries ? { sample: sampleAnswer(modules, graph) } : {}) };
  }));
}

function writeEdits(modules) {
  const draws = createDraws(1217);
  let notes = drawnNotes(draws, 120);
  const start = rowsOf(notes);
  let held = start;
  const edits = [];
  for (let at = 0; at < EDITS; at += 1) {
    notes = editNotes(draws, notes, at);
    const rows = rowsOf(notes);
    edits.push({
      concepts: splicesBetween(held.concepts, rows.concepts),
      relations: splicesBetween(held.relations, rows.relations),
      digest: createHash('sha256').update(JSON.stringify(modelAnswer(modules, rows).recorded)).digest('hex'),
    });
    held = rows;
  }
  write('edits.json.gz', { ...start, edits });
}

/** Files of the `all` shape that hold about `concepts` concepts. */
const filesFor = (concepts) => Math.round(concepts / 0.554);

async function time(modules, concepts, folder) {
  const { concepts: named, relations } = await generatedGraph(modules, filesFor(concepts));
  const took = [];
  for (let run = 0; run < 25; run += 1) {
    const from = performance.now();
    const model = dialModelOf(modules, named, relations);
    const modelled = performance.now();
    modules.order.circularDomainOrder(model, null);
    took.push([modelled - from, performance.now() - modelled]);
  }
  const median = (column) => took.slice(5).map((row) => row[column]).sort((a, b) => a - b)[10].toFixed(2);
  const drawn = named.filter(([, , kind]) => kind !== 'other').length;
  console.log(`Node, ${drawn.toLocaleString('en-US')} concepts, ${relations.length.toLocaleString('en-US')} relations: model ${median(0)} ms, domain order ${median(1)} ms (median of 20)`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, `rows-${concepts}.json`), JSON.stringify({ concepts: named, relations }));
}

const server = await createServer({ root: ROOT, configFile: false, resolve: { tsconfigPaths: true }, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null } });
try {
  const modules = Object.fromEntries(await Promise.all(Object.entries(MODULES).map(async ([name, file]) => [name, await server.ssrLoadModule(file)])));
  const value = (flag) => process.argv.filter((argument) => argument.startsWith(flag)).map((argument) => argument.slice(flag.length));
  const sizes = value('--time=').map(Number);
  const [rows] = value('--rows=');
  if (sizes.length > 0 && !rows) throw new Error('--time needs --rows=<folder>');
  if (sizes.length > 0) for (const size of sizes) await time(modules, size, rows);
  else {
    mkdirSync(GOLDENS, { recursive: true });
    await writeModels(modules);
    writeEdits(modules);
  }
} finally {
  await server.close();
}
