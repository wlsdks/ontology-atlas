#!/usr/bin/env node
// Writes the `/sample` map's positions, laid out by the app's Rust code ahead of time, so the website
// carries no layout code and its build needs no Rust:
//   node scripts/web/sample-layout/write-sample-layout.mjs           writes every locale's file
//   node scripts/web/sample-layout/write-sample-layout.mjs --check   exits 1 when a file is stale
// For each locale it builds the request the map sends (`sample-map-graph.ts`, the world build's model
// and title blocks, `flat-layout-request.ts`) through Vite, measures the titles as Chromium's canvas
// does from `site-data measure` in the Pretendard file the site ships, and lays out every frame of
// `sample-layout-frames.ts` with `site-data layout`. It reads repository files only and writes only the positions files. `--check`
// needs no program: it compares each file's inputs digest with the one the inputs give now.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { askLayoutProgramSync } from '../../design/look/layout-program.mjs';
import { siteDataProgramPath, siteDataRefusal } from '../../packaging/build-site-data.mjs';

export const SAMPLE_LAYOUT_COMMAND = 'node scripts/web/sample-layout/write-sample-layout.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const LAYOUT_FOLDER = 'src/views/sample-map/lib/layout';
const FONT = 'node_modules/pretendard/dist/public/variable/PretendardVariable.ttf';
/** Where the Flat map's tokens are declared; the first declaration of a name wins, as in the parity test. */
const TOKEN_FILES = ['app/styles/map-graph-tokens.css', 'app/styles/tokens.css', 'app/styles/base-map-tokens.css'];
/** The Rust the positions come from: the layout crate, and the program's measure and layout commands. */
const PROGRAM_SOURCES = ['src-tauri/crates/map-layout', 'src-tauri/crates/site-data/src/measure.rs', 'src-tauri/crates/site-data/src/kerning.rs', 'src-tauri/crates/site-data/src/layout.rs'];
/** The face name a title's font string carries; the widths come from `FONT` whatever it says. */
const FACE = 'Pretendard Variable';
const DIAL_KINDS = new Set(['project', 'domain', 'capability', 'element']);

/** The modules the generator reads, by the path Vite serves them at. */
const SAMPLE_LAYOUT_MODULES = Object.freeze({
  frames: '/src/views/sample-map/lib/layout/sample-layout-frames.ts',
  source: '/src/views/sample-map/lib/layout/sample-flat-layout-source.ts',
  docsVault: '/src/entities/docs-vault/index.ts',
  graph: '/src/views/sample-map/lib/sample-map-graph.ts',
  tree: '/src/widgets/ontology-map/model/containment-tree.ts',
  dialModel: '/src/widgets/ontology-map/dial/dial-model.ts',
  order: '/src/widgets/ontology-map/dial/order.ts',
  titles: '/src/widgets/ontology-map/flat-graph/names/titles.ts',
  tokens: '/src/widgets/ontology-map/flat-graph/tokens.ts',
  request: '/src/widgets/ontology-map/flat-graph/flat-layout-request.ts',
  wire: '/src/shared/lib/open-vault/flat-layout-wire.ts',
});

/** Every module of `SAMPLE_LAYOUT_MODULES`, loaded by `load` (Vite's `ssrLoadModule`, or Vitest's `import`). */
export async function loadSampleLayoutModules(load) {
  const entries = await Promise.all(Object.entries(SAMPLE_LAYOUT_MODULES).map(async ([name, file]) => [name, await load(file)]));
  return Object.fromEntries(entries);
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function* filesUnder(folder, top = true) {
  for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (entry.isDirectory() && top && ['tests', 'examples', 'target'].includes(entry.name)) continue;
    if (entry.isFile() && top && entry.name.endsWith('.md')) continue;
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) yield* filesUnder(full, false);
    else if (entry.isFile()) yield full;
  }
}

/** One digest of the Rust sources the answers come from, each by path and content. */
function programDigest(root) {
  const lines = [];
  for (const source of PROGRAM_SOURCES) {
    const full = path.join(root, source);
    const files = existsSync(full) && !full.endsWith('.rs') ? [...filesUnder(full)] : [full];
    for (const file of files) lines.push(`${path.relative(root, file).split(path.sep).join('/')}\0${sha256(readFileSync(file))}`);
  }
  return sha256(lines.join('\n'));
}

function cssValues(root) {
  const values = new Map();
  for (const file of TOKEN_FILES) {
    const css = readFileSync(path.join(root, file), 'utf8');
    for (const match of css.matchAll(/(--[\w-]+):\s*([^;]+);/g)) if (!values.has(match[1])) values.set(match[1], match[2].trim());
  }
  return values;
}

/** The model the world build makes from the map's nodes and edges (`build-dial-world.ts`). */
function dialModelOf(modules, nodes, edges) {
  const { readContainmentTree, rollDomainDependencies, rollDirectedDomainFlows, rollRelatesDomainPairs, rollRelatesCapabilityPairs, directRelations } = modules.tree;
  const treeNodes = nodes.filter((node) => DIAL_KINDS.has(node.kind)).map((node) => ({ id: node.id, label: node.label, kind: node.kind }));
  const treeEdges = edges.map((edge) => ({ source: edge.source, target: edge.target, kind: edge.kind, relationType: edge.relationType }));
  const tree = readContainmentTree(treeNodes, treeEdges);
  const dependencies = rollDomainDependencies(tree, treeEdges);
  return modules.dialModel.buildDialModel({
    tree,
    dependencies,
    flows: rollDirectedDomainFlows(dependencies, rollRelatesDomainPairs(tree, treeEdges)),
    elementIds: treeNodes.filter((node) => node.kind === 'element').map((node) => node.id),
    relates: rollRelatesCapabilityPairs(tree, treeEdges),
    direct: directRelations(treeEdges),
  });
}

function fontOf(font) {
  const [, weight, px] = /^(\d+) (\d+(?:\.\d+)?)px /.exec(font) ?? [];
  if (weight === undefined || px === undefined) throw new Error(`a title font the measure cannot read: ${font}`);
  return { weight: Number(weight), px: Number(px) };
}

const keyOf = (text, font) => `${font}\u0000${text}`;

/**
 * What one locale's file is written from: the request for each frame given title widths, the texts
 * to measure, and the inputs digest. The digest covers each frame's request with stand-in widths
 * (model, order, tokens, area and the title rule), the measured texts and fonts, the font file, the
 * Rust sources, this writer and the file format, so it changes whenever the written positions could.
 */
export async function planSampleLayout(modules, locale, root = ROOT) {
  const sample = await modules.docsVault.bundledSamples.load('storefront', locale);
  if (!sample) throw new Error(`the storefront sample did not load for ${locale}; run \`pnpm docs-vault:build\``);
  const graph = modules.graph.buildSampleMapGraph(modules.docsVault.deriveOntologyFromVault(sample.manifest), locale);
  if (graph.nodes.length === 0) throw new Error('samples/storefront holds no concept, so /sample would draw an empty map');
  const model = dialModelOf(modules, graph.nodes, graph.edges);
  const { order } = modules.order.circularDomainOrder(model, null);
  const values = cssValues(root);
  const tokens = modules.tokens.resolveFlatGraphTokens((name) => values.get(name) ?? '');
  const hubPx = modules.titles.hubBlockReachPx({ model, tokens: tokens.paint });
  const frames = modules.frames.SAMPLE_LAYOUT_FRAMES[locale];
  if (!frames) throw new Error(`sample-layout-frames.ts lists no frame for ${locale}`);

  const blocks = (measureText) => {
    const input = { model, tokens: tokens.paint, labels: null, measureText, fontFamily: FACE };
    return { titles: modules.titles.domainTitleBlocks(input), compactTitles: modules.titles.domainTitleBlocks(input, 'name') };
  };
  const requestFor = (frame, titled) =>
    modules.request.toFlatLayoutRequest(model, order, tokens.layout, null, { areaPx: frame.areaPx, ...titled, capDiscPx: tokens.paint.capDiscMaxPx, hubPx }, 1);

  const asked = new Map();
  const standIn = blocks((text, font) => {
    asked.set(keyOf(text, font), { text: text.normalize('NFC'), ...fontOf(font) });
    return [...text].length * fontOf(font).px * 0.5;
  });
  const encode = (request) => modules.wire.encodeFlatLayoutRequest(request);
  const inputs = sha256(
    JSON.stringify({
      format: modules.source.SAMPLE_LAYOUT_FORMAT,
      locale,
      frames: frames.map((frame) => [frame.name, sha256(encode(requestFor(frame, standIn)).bytes)]),
      texts: [...asked.values()],
      font: sha256(readFileSync(path.join(root, FONT))),
      program: programDigest(root),
      writer: sha256(readFileSync(fileURLToPath(import.meta.url))),
    }),
  );
  return {
    locale,
    frames,
    inputs,
    modelDigest: modules.source.sampleLayoutModelDigest(requestFor(frames[0], standIn)),
    dialModel: model,
    order,
    texts: [...asked.entries()],
    requestFor: (widthOf) => (frame) => requestFor(frame, blocks((text, font) => widthOf(keyOf(text, font)))),
  };
}

/** Whether the locale's file is missing, unreadable, or written from other inputs than `plan`'s. */
export function isSampleLayoutStale(plan, root = ROOT) {
  const file = path.join(root, LAYOUT_FOLDER, `storefront.${plan.locale}.json`);
  if (!existsSync(file)) return true;
  try {
    return JSON.parse(readFileSync(file, 'utf8')).inputs !== plan.inputs;
  } catch {
    return true;
  }
}

function siteData(root, args, input) {
  const refusal = siteDataRefusal(root);
  if (refusal) throw new Error(`The sample's positions come from the app's Rust code, and ${refusal}`);
  const run = spawnSync(siteDataProgramPath(root), args, { input, maxBuffer: 64 * 1024 * 1024 });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`site-data ${args[0]} exited ${run.status}: ${run.stderr.toString('utf8').trim()}`);
  return run.stdout;
}

/** Chromium's shaper places glyphs in 16.16 fixed point. */
const SHAPER_STEPS_PER_PX = 65536;
const onShaperGrid = (px) => Math.round(px * SHAPER_STEPS_PER_PX) / SHAPER_STEPS_PER_PX;

/**
 * Each text's width as Chromium's canvas `measureText` gives it: every character's advance plus its
 * kerning with the next, each on the shaper's grid, summed in single precision. The force layout
 * carries a width one float apart into a different English map, so `site-data measure`'s exact sum
 * is not enough. Measures each character and neighbour pair once: O(characters).
 */
function widthsAsChromiumMeasures(root, texts) {
  const pieces = new Map();
  const ask = (text, font) => {
    const key = keyOf(text, `${font.weight} ${font.px}`);
    if (!pieces.has(key)) pieces.set(key, { text, weight: font.weight, px: font.px });
    return key;
  };
  const plans = texts.map((font) => {
    const characters = [...font.text];
    return {
      characters: characters.map((character) => ask(character, font)),
      pairs: characters.slice(1).map((character, index) => ask(characters[index] + character, font)),
    };
  });
  const question = JSON.stringify({ texts: [...pieces.values()] });
  const { widths } = JSON.parse(siteData(root, ['measure', '--font', path.join(root, FONT)], question).toString('utf8'));
  const widthOf = new Map([...pieces.keys()].map((key, index) => [key, widths[index]]));
  return plans.map(({ characters, pairs }) => {
    let sum = 0;
    characters.forEach((character, index) => {
      const advance = widthOf.get(character);
      const pair = pairs[index];
      const kerning = pair === undefined ? 0 : widthOf.get(pair) - advance - widthOf.get(characters[index + 1]);
      sum = Math.fround(sum + Math.fround(onShaperGrid(advance) + onShaperGrid(kerning)));
    });
    return sum;
  });
}

/** One frame's reply, ids as strings, in the shape `sample-flat-layout-source.ts` reads. */
function answerOf(reply) {
  if (reply.outcome !== 'settled') throw new Error('Rust answered the sample with its seeded placement, so the layout failed');
  return {
    compactTitles: reply.compactTitles,
    fittedAt: reply.fittedAt,
    extent: reply.extent,
    positions: [...reply.positions].map(([id, at]) => [id, at.x, at.y]),
    clusters: reply.clusters,
    orphanIds: reply.orphanIds,
  };
}

/** The file `plan` describes: titles measured, every frame laid out by the program. */
function writeSampleLayout(modules, plan, root = ROOT) {
  const widths = widthsAsChromiumMeasures(root, plan.texts.map(([, text]) => text));
  const widthByKey = new Map(plan.texts.map(([key], index) => [key, widths[index]]));
  const requestFor = plan.requestFor((key) => widthByKey.get(key));
  const frames = {};
  for (const frame of plan.frames) {
    const { bytes, ids } = modules.wire.encodeFlatLayoutRequest(requestFor(frame));
    frames[frame.name] = answerOf(modules.wire.decodeFlatLayoutReply(askLayoutProgramSync(bytes, root), ids));
  }
  const file = { format: modules.source.SAMPLE_LAYOUT_FORMAT, inputs: plan.inputs, model: plan.modelDigest, frames };
  writeFileSync(path.join(root, LAYOUT_FOLDER, `storefront.${plan.locale}.json`), formatSampleLayoutFile(file));
}

/** JSON with one line per position and per cluster, so a rewritten file reads as a diff of places. */
export function formatSampleLayoutFile(file) {
  const lines = (list) => `[\n${list.map((entry) => JSON.stringify(entry)).join(',\n')}\n]`;
  const frames = Object.entries(file.frames).map(([name, answer]) => {
    const { positions, clusters, ...rest } = answer;
    const head = JSON.stringify(rest).slice(0, -1);
    return `${JSON.stringify(name)}: ${head},\n"positions": ${lines(positions)},\n"clusters": ${lines(clusters)}}`;
  });
  const { frames: _frames, ...top } = file;
  return `${JSON.stringify(top).slice(0, -1)},\n"frames": {\n${frames.join(',\n')}\n}}\n`;
}

async function main(argv) {
  const check = argv.includes('--check');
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
    const modules = await loadSampleLayoutModules((file) => server.ssrLoadModule(file));
    const stale = [];
    for (const locale of Object.keys(modules.frames.SAMPLE_LAYOUT_FRAMES)) {
      const plan = await planSampleLayout(modules, locale);
      if (check) {
        if (isSampleLayoutStale(plan)) stale.push(locale);
        continue;
      }
      writeSampleLayout(modules, plan);
      console.log(`[sample-layout] wrote ${LAYOUT_FOLDER}/storefront.${locale}.json (${plan.frames.length} frames)`);
    }
    if (stale.length > 0) {
      console.error(`[sample-layout] stale positions for ${stale.join(', ')}: run \`${SAMPLE_LAYOUT_COMMAND}\` and commit the files it writes`);
      return 1;
    }
    if (check) console.log('[sample-layout] every positions file matches its inputs');
    return 0;
  } finally {
    await server.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
