#!/usr/bin/env node
// Writes the answers the Rust hex board and tree are compared against, from the TypeScript they
// replace (`hex-board.ts`, `hex-router.ts`, `tree-model.ts`, `tree-layout.ts`):
//   node src-tauri/crates/map-layout/tools/write-view-goldens.mjs
// Per case: `<case>.json` holds the graph, the tree sphere and, for each board, the prior record, the
// aspect and the board; `<case>.tree.i32` and `<case>.tree.f32` hold the tree's arrays, in the order
// `tests/golden_views.rs` reads them. The lattice is held as a digest. It reads repository files only.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createServer } from 'vite';

import { generateScaleVault } from '../../../../scripts/perf/gen-scale-vault.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const GOLDENS = path.join(ROOT, 'src-tauri/crates/map-layout/tests/goldens/views');
const MODEL = '/src/widgets/ontology-map/model';
const CROSSING = new Set(['contains', 'belongs_to', 'depends_on']);
const KINDS = ['project', 'domain', 'capability', 'element', 'fork'];

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function readFolder(root) {
  const files = {};
  const walk = (folder) => {
    for (const name of readdirSync(folder).sort()) {
      if (name.startsWith('.')) continue;
      const full = path.join(folder, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.md')) files[path.relative(root, full).split(path.sep).join('/')] = readFileSync(full, 'utf8');
    }
  };
  walk(root);
  return files;
}

/** FNV-1a over 64-bit words, the digest the Flat goldens use. */
function digestOf(words) {
  const float = new DataView(new ArrayBuffer(8));
  let hash = 0xcbf29ce484222325n;
  for (const [kind, value] of words) {
    let word = BigInt(value === -1 ? 0xffffffff : kind === 'u' ? value : 0);
    if (kind === 'f') {
      float.setFloat64(0, value);
      word = float.getBigUint64(0);
    }
    hash = BigInt.asUintN(64, (hash ^ word) * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
}

/** A graph written by hand. */
class Graph {
  nodes = [];
  edges = [];
  add(kind, id, parent = null) {
    this.nodes.push({ id, label: id, kind });
    if (parent !== null) this.edges.push({ source: parent, target: id, kind: 'contains', relationType: 'contains' });
    return id;
  }
  belongs(child, parent) {
    this.edges.push({ source: child, target: parent, kind: 'contains', relationType: 'belongs_to' });
  }
  depends(source, target) {
    this.edges.push({ source, target, kind: 'depends', relationType: 'depends_on' });
  }
}

function boardGraph(domains, capabilitiesOf, { project = true } = {}) {
  const g = new Graph();
  const root = project ? g.add('project', 'project:p') : null;
  const all = [];
  for (let d = 0; d < domains; d += 1) {
    const domain = g.add('domain', `domain:d${String(d).padStart(2, '0')}`, root);
    for (let c = 0; c < capabilitiesOf(d); c += 1) {
      const capability = g.add('capability', `capability:d${d}-c${String(c).padStart(3, '0')}`, domain);
      for (let e = 0; e < (d + c) % 9; e += 1) g.add('element', `element:d${d}-c${c}-e${e}`, capability);
      all.push(capability);
    }
    for (let e = 0; e < d % 3; e += 1) g.add('element', `element:d${d}-own${e}`, domain);
  }
  all.forEach((capability, i) => {
    if (i % 2 === 0) g.depends(capability, all[(i * 7 + 3) % all.length]);
    if (i % 5 === 0) g.depends(capability, all[(i * 3 + 1) % all.length]);
  });
  return g;
}

function nonAscii() {
  const g = new Graph();
  const p = g.add('project', 'project:아틀라스');
  const map = g.add('domain', 'domain:지도', p);
  const signs = g.add('domain', 'domain:기호-𝒜', p);
  const wide = g.add('domain', 'domain:Ａ-전각', p);
  const caps = ['지도-그리기', 'Ａ-전각', '𝒜-수학', 'map-ascii'].map((s) => g.add('capability', `capability:${s}`, map));
  const others = ['𝒜𝒝', 'Ａ', '가'].map((s) => g.add('capability', `capability:기호-${s}`, signs));
  g.add('capability', 'capability:전각', wide);
  for (const s of ['𝒜', 'Ａ', 'a', '각']) g.add('element', `element:${s}`, caps[0]);
  g.add('element', 'element:기호-직접', signs);
  g.depends(caps[1], others[0]);
  g.depends(caps[2], others[1]);
  g.depends(caps[2], caps[1]);
  g.depends('element:𝒜', others[2]);
  g.add('capability', 'capability:떠돌이');
  return g;
}

/** Several projects, parents, no domain, loose concepts, self and repeated relations. */
function looseEnds() {
  const g = new Graph();
  g.add('project', 'project:b');
  g.add('project', 'project:a');
  const x = g.add('domain', 'domain:x', 'project:a');
  const y = g.add('domain', 'domain:y', 'project:b');
  const shared = g.add('capability', 'capability:shared', y);
  g.belongs(shared, x);
  const only = g.add('capability', 'capability:only');
  g.belongs(only, y);
  const loose = g.add('capability', 'capability:loose');
  for (let i = 0; i < 14; i += 1) g.add('capability', `capability:loose-${i}`);
  g.add('element', 'element:two-parents', shared);
  g.belongs('element:two-parents', loose);
  g.add('element', 'element:under-loose', loose);
  g.add('element', 'element:of-domain', x);
  for (let i = 0; i < 5; i += 1) g.add('element', `element:stray-${i}`);
  g.depends(shared, only);
  g.depends(only, shared);
  g.depends(shared, only);
  g.depends(loose, loose);
  g.depends('element:two-parents', 'element:under-loose');
  g.depends('element:of-domain', only);
  g.depends('element:stray-0', loose);
  g.depends(shared, 'element:missing');
  return g;
}

const only = (build) => {
  const g = new Graph();
  build(g);
  return g;
};

/** The graph without the concepts `drop` names, so a board can be asked with a record from before or after. */
const without = (g, drop) => ({
  nodes: g.nodes.filter((node) => !drop(node.id)),
  edges: g.edges.filter((edge) => !drop(edge.source) && !drop(edge.target)),
});

function latticeGolden(modules, board) {
  const lattice = modules.router.buildHexLattice(board);
  const at = new Map(board.tiles.map((tile, i) => [tile.id, i]));
  const words = [];
  const n = lattice.xs.length;
  for (let i = 0; i < n; i += 1) words.push(['f', lattice.xs[i]], ['f', lattice.ys[i]], ['u', 'vcm'.indexOf(lattice.kind[i])]);
  for (let i = 0; i < n; i += 1) {
    words.push(['u', lattice.adj[i].length]);
    for (const [to, cost, edge] of lattice.adj[i]) words.push(['u', to], ['f', cost], ['u', edge]);
  }
  lattice.terminalOwners.forEach((owners) => {
    if (owners) words.push(['u', at.get(owners[0])], ['u', owners.length > 1 ? at.get(owners[1]) : -1]);
  });
  for (const tile of board.tiles) {
    const list = lattice.terminalsOf.get(tile.id) ?? [];
    words.push(['u', list.length], ...list.map((node) => ['u', node]));
  }
  return { nodes: n, edges: lattice.edgeCount, digest: digestOf(words) };
}

const cellsOf = (cells) => Object.entries(cells).map(([id, [q, r]]) => [id, q, r]).sort((a, b) => byText(a[0], b[0]));

function boardGolden(modules, graph, { aspect = 1.35, prior = null }) {
  const board = modules.board.computeHexBoard(graph.nodes, graph.edges, { aspect, prior });
  const node = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const tile = new Map(board.tiles.map((t, i) => [t.id, i]));
  return {
    aspect,
    prior: prior && { reg: prior.reg, seeds: cellsOf(prior.seeds), cells: cellsOf(prior.cells) },
    expected: {
      tiles: board.tiles.map((t) => ({
        node: node.get(t.id), kind: t.kind, q: t.q, r: t.r, x: t.x, y: t.y, ring: t.ring, bucket: t.bucket,
        domain: t.domainId === null ? null : tile.get(t.domainId), elements: t.elementIds.map((id) => node.get(id)),
      })),
      regions: board.regions.map((r) => ({ domain: tile.get(r.domainId), capabilities: r.capabilityIds.map((id) => tile.get(id)), elementCount: r.elementCount })),
      dependencies: board.dependencies.map((d) => [tile.get(d.from), tile.get(d.to)]),
      canals: board.canals.map((c) => ({ from: tile.get(c.fromDomain), to: tile.get(c.toDomain), count: c.count, twoWay: c.twoWay })),
      bounds: [board.bounds.minX, board.bounds.maxX, board.bounds.minY, board.bounds.maxY],
      reg: board.reg,
      reflowed: board.reflowed,
      record: { reg: board.record.reg, seeds: cellsOf(board.record.seeds), cells: cellsOf(board.record.cells) },
      lattice: board.tiles.length ? latticeGolden(modules, board) : null,
    },
  };
}

function writeCase(modules, name, graph, boards = [{}]) {
  const node = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const model = modules.treeModel.buildTreeModel(graph.nodes, graph.edges);
  const tree = modules.treeLayout.layoutTree(model);
  const ints = [
    model.count, model.looseRoot, model.needs.length,
    ...model.ids.map((id) => (id === null ? -1 : node.get(id))), ...model.kinds.map((kind) => KINDS.indexOf(kind)),
    ...model.parent, ...model.subtreeEnd, ...model.concepts, ...model.capabilities, ...model.elements,
    ...model.needsStart, ...model.needs, ...model.usedByStart, ...model.usedBy,
  ];
  const floats = [tree.position, tree.control, tree.widthStart, tree.widthEnd, tree.bound, tree.childPitch, tree.reach];
  const known = (edge) => node.has(edge.source) && node.has(edge.target) && CROSSING.has(edge.relationType);
  const file = {
    nodes: graph.nodes.map((n) => [n.id, n.kind]),
    edges: graph.edges.filter(known).map((e) => [node.get(e.source), node.get(e.target), e.relationType]),
    tree: { centre: tree.centre, radius: tree.radius },
    boards: boards.map((board) => boardGolden(modules, graph, board)),
  };
  writeFileSync(path.join(GOLDENS, `${name}.json`), `${JSON.stringify(file)}\n`);
  writeFileSync(path.join(GOLDENS, `${name}.tree.i32`), Buffer.from(Int32Array.from(ints).buffer));
  writeFileSync(path.join(GOLDENS, `${name}.tree.f32`), Buffer.concat(floats.map((f) => Buffer.from(f.buffer, f.byteOffset, f.byteLength))));
  console.log(`${name}: ${graph.nodes.length} concepts, ${file.boards.length} boards, ${model.count} tree nodes`);
}

async function main() {
  const server = await createServer({
    root: ROOT, configFile: false, resolve: { tsconfigPaths: true }, appType: 'custom', logLevel: 'error',
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  const scratch = mkdtempSync(path.join(tmpdir(), 'view-goldens-'));
  try {
    const files = {
      board: `${MODEL}/board/hex-board.ts`, router: `${MODEL}/board/hex-router.ts`,
      treeModel: `${MODEL}/tree-view/tree-model.ts`, treeLayout: `${MODEL}/tree-view/tree-layout.ts`,
      adapter: '/src/views/sample-map/lib/sample-map-graph.ts', docsVault: '/src/entities/docs-vault/index.ts',
      derive: '/src/entities/docs-vault/lib/derive-ontology-from-vault.ts', build: '/src/entities/docs-vault/lib/local-manifest/build-local-manifest.ts',
      memory: '/tests/helpers/memory-vault.ts',
    };
    const modules = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([key, file]) => [key, await server.ssrLoadModule(file)])));
    rmSync(GOLDENS, { recursive: true, force: true });
    mkdirSync(GOLDENS, { recursive: true });

    const graphOf = (derived) => {
      const graph = modules.adapter.buildSampleMapGraph(derived, 'en');
      return { nodes: graph.nodes.map(({ id, label, kind }) => ({ id, label, kind })), edges: graph.edges };
    };
    const folder = async (files) => {
      const { build: { manifest } } = await modules.build.buildLocalManifestWithEntries(new modules.memory.MemoryVault(files).root('vault'));
      return graphOf(modules.derive.deriveOntologyFromVault(manifest));
    };
    const recordOf = (graph, options = {}) => modules.board.computeHexBoard(graph.nodes, graph.edges, options).record;
    const aspects = [{}, { aspect: 0.6 }, { aspect: 2.8 }];

    const repo = await folder(readFolder(path.join(ROOT, 'docs/ontology')));
    const some = repo.nodes.filter((n) => n.kind === 'capability').map((n) => n.id).filter((_, i) => i % 6 === 0);
    const aDomain = repo.nodes.find((n) => n.kind === 'domain').id;
    writeCase(modules, 'repo-vault', repo, [
      ...aspects,
      { prior: recordOf(repo) },
      { prior: recordOf(without(repo, (id) => some.includes(id))) },
      { prior: recordOf(without(repo, (id) => id === aDomain)) },
    ]);
    // Only labels differ between the sample's locales, and no label is read, so one case stands for four.
    const storefronts = await Promise.all(['en', 'ko', 'ja', 'zh'].map(async (locale) => {
      const sample = await modules.docsVault.bundledSamples.load('storefront', locale);
      return graphOf(modules.derive.deriveOntologyFromVault(sample.manifest));
    }));
    const ids = (graph) => JSON.stringify([graph.nodes.map((n) => [n.id, n.kind]), graph.edges.map((e) => [e.source, e.target, e.relationType])]);
    if (storefronts.some((graph) => ids(graph) !== ids(storefronts[0]))) throw new Error('a storefront locale holds other concepts: write it as its own case');
    writeCase(modules, 'storefront', storefronts[0], aspects);
    writeCase(modules, 'starter-ko', await folder(readFolder(path.join(ROOT, 'templates/starter-vault/ko'))));
    generateScaleVault(scratch, 2000, 'all');
    writeCase(modules, 'synth-2000', await folder(readFolder(scratch)));

    writeCase(modules, 'empty', new Graph());
    writeCase(modules, 'project-alone', only((g) => g.add('project', 'project:p')));
    writeCase(modules, 'domain-alone', only((g) => g.add('domain', 'domain:d')));
    writeCase(modules, 'elements-alone', only((g) => Array.from({ length: 15 }, (_, i) => g.add('element', `element:${i}`))));
    writeCase(modules, 'non-ascii', nonAscii());
    writeCase(modules, 'loose-ends', looseEnds());
    writeCase(modules, 'no-project', boardGraph(4, (d) => 3 + d, { project: false }));
    writeCase(modules, 'one-head', only((g) => {
      const c = g.add('capability', 'capability:head', g.add('domain', 'domain:d', g.add('project', 'project:p')));
      for (let i = 0; i < 300; i += 1) g.add('element', `element:${String(i).padStart(3, '0')}`, c);
    }));
    const ring = boardGraph(5, (d) => 4 + ((d * 5) % 11));
    const last = ring.nodes.filter((n) => n.kind === 'capability').slice(-3).map((n) => n.id);
    writeCase(modules, 'ring', ring, [
      ...aspects,
      { prior: recordOf(without(ring, (id) => last.includes(id))) },
      { prior: recordOf(without(ring, (id) => id.startsWith('domain:d01') || id.startsWith('capability:d1-'))) },
    ]);
    // The record spaced for small regions, then a region that no longer fits: the one reflow.
    const small = boardGraph(5, () => 3);
    writeCase(modules, 'overflow', boardGraph(5, (d) => (d === 2 ? 40 : 3)), [{}, { prior: recordOf(small) }]);
    const spiral = boardGraph(11, (d) => (d * 3) % 8);
    writeCase(modules, 'spiral', spiral, [{}, { prior: recordOf(boardGraph(8, (d) => (d * 3) % 8)) }, { prior: recordOf(boardGraph(14, (d) => (d * 3) % 8)) }]);
    writeCase(modules, 'many-domains', boardGraph(70, (d) => 1 + (d % 5)));
    writeCase(modules, 'wide-domain', boardGraph(2, (d) => (d === 0 ? 260 : 9)));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    await server.close();
  }
}

await main();
