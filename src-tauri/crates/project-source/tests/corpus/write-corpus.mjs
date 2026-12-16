#!/usr/bin/env node
/**
 * Records what the app's TypeScript answers for a project's connected code folder, the documents a
 * folder walk offers and a project's share on the map, so the Rust that takes these over is
 * compared with it.
 *
 *   node src-tauri/crates/project-source/tests/corpus/write-corpus.mjs              writes the committed fixtures
 *   node src-tauri/crates/project-source/tests/corpus/write-corpus.mjs --full=<dir> writes every corpus there
 *
 * A vault case holds its notes as files and, per project, what the page scopes today plus the hash
 * and claims computed from it. A sidecar case holds one `project-sources.json`, one probe or none,
 * and the screen's whole answer.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const CRATE_FIXTURES = join(ROOT, 'src-tauri/crates/project-source/tests/fixtures');
const APP_FIXTURES = join(ROOT, 'src-tauri/src/library/source_discovery/fixtures');

const src = `${join(ROOT, 'src')}/`;
register(`data:text/javascript,${encodeURIComponent(`
  import { existsSync, readFileSync, statSync } from 'node:fs';
  import { createRequire } from 'node:module';
  import { fileURLToPath, pathToFileURL } from 'node:url';
  const ts = createRequire(${JSON.stringify(join(ROOT, 'package.json'))})('typescript');
  const SRC = ${JSON.stringify(src)};
  const isFile = (path) => existsSync(path) && statSync(path).isFile();
  export async function resolve(specifier, context, next) {
    let target = null;
    if (specifier.startsWith('@/')) target = SRC + specifier.slice(2);
    else if (/^\\.\\.?\\//.test(specifier) && /\\.tsx?$/.test(context.parentURL ?? '')) target = fileURLToPath(new URL(specifier, context.parentURL));
    if (target) for (const candidate of [target, target + '.ts', target + '.tsx', target + '/index.ts']) {
      if (isFile(candidate)) return next(pathToFileURL(candidate).href, context);
    }
    return next(specifier, context);
  }
  export async function load(url, context, next) {
    if (/node_modules/.test(url)) return next(url, context);
    if (/\\.json$/.test(url)) return { format: 'module', shortCircuit: true, source: 'export default ' + readFileSync(fileURLToPath(url), 'utf8') };
    if (/\\.(md|css|svg|txt)(\\?|$)|\\?/.test(url)) return { format: 'module', shortCircuit: true, source: 'export default ""' };
    if (!/\\.tsx?$/.test(url)) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), { fileName: url, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX, verbatimModuleSyntax: false } });
    return { format: 'module', shortCircuit: true, source: 'import.meta.env = {}; import.meta.glob = () => ({});' + outputText };
  }`)}`);

const load = (path) => import(pathToFileURL(join(ROOT, path)).href);
const { MemoryVault } = await load('tests/helpers/memory-vault.ts');
const { buildLocalManifestWithEntries } = await load('src/entities/docs-vault/lib/local-manifest/build-local-manifest.ts');
const { deriveOntologyFromVault } = await load('src/entities/docs-vault/lib/derive-ontology-from-vault.ts');
const { derivationToInsight } = await load('src/features/vault-ontology/model/use-ontology-insight.ts');
const receipts = await load('src/shared/lib/project-source/project-source-receipt.ts');
const { proposeProjectSourceFromInspection } = await load('src/shared/lib/project-source/project-source-proposal.ts');
const { createProjectSourceStore } = await load('src/shared/lib/project-source/project-source-store.ts');
const { deriveProjectSourceWitnesses } = await load('src/features/project-source-binding/lib/project-source-witnesses.ts');
const { resolveProjectSourceRepair } = await load('src/features/project-source-binding/model/project-source-repair.ts');
const { readProjectSourceSnapshot, projectSlugForSource } = await load('src/features/project-source-binding/model/use-project-source-model.ts');
const candidates = await load('src/entities/docs-vault/lib/library/source-candidate.ts');
const { mappingShare, widestProjectLine } = await load('src/shared/lib/vault-document/mapping-share.ts');
const { notMappedAreas } = await load('src/shared/lib/vault-document/not-mapped-areas.ts');
const cases = await load('tests/fixtures/project-source-cases.mjs');
const { NOT_MAPPED_LINE_CASES, notMappedCaseBody } = await load('tests/fixtures/not-mapped-line-cases.mjs');
const rules = await load('tests/e2e/source-discovery-rules.ts');

function folderNotes(folder) {
  const notes = {};
  const walk = (at, prefix) => {
    for (const entry of readdirSync(join(ROOT, at), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) walk(`${at}/${entry.name}`, path);
      else if (entry.name.endsWith('.md')) notes[path] = readFileSync(join(ROOT, at, entry.name), 'utf8');
    }
  };
  walk(folder, '');
  return notes;
}

const yaml = (value) => (Array.isArray(value) ? `\n${value.map((item) => `  - ${JSON.stringify(item)}`).join('\n')}` : ` ${JSON.stringify(value)}`);
/** A note's text from the document shape the module tests use. */
const noteOf = ({ frontmatter, body = '' }) =>
  `---\n${Object.entries(frontmatter).map(([key, value]) => `${key}:${yaml(value)}`).join('\n')}\n---\n\n${body}\n`;
const notesOf = (docs) => Object.fromEntries(docs.map((doc) => [`${doc.slug}.md`, noteOf(doc)]));

/** Every edge the hash, the claims and the repair rule name, in one folder. */
const EDGE_NOTES = {
  'shop.md': noteOf({
    frontmatter: { kind: 'project', title: 'Shop', path: './src\\app', capabilities: ['capabilities/pay', 'capabilities/refund', 'capabilities/pay'], domains: ['domains/b', ' domains/a ', ''] },
    body: '## Competency answers\n\n### scope — answered\n\nQ\n\nA\n\n- Evidence: `README.md`, `docs/plan.md`\n- Paths: `src/pay/charge.ts:L3-L9`, `src/pay`\n\n## Uncertainty\n\n- Not mapped yet: 3 of 9 areas, 101 of 200 abilities.',
  }),
  'capabilities/pay.md': noteOf({ frontmatter: { kind: 'capability', title: 'Pay', path: 'src/pay', elements: ['src/pay/charge.ts', './src/pay/charge.ts', 'elements/card', 'src/pay/no-note.ts', 'has space/x.ts'] } }),
  'capabilities/refund.md': noteOf({ frontmatter: { kind: 'capability', title: 'Refund', path: '/absolute/refund.ts' } }),
  'capabilities/up.md': noteOf({ frontmatter: { kind: 'capability', title: 'Up', path: '../outside.ts', domain: 'domains/a' } }),
  'elements/card.md': noteOf({ frontmatter: { kind: 'element', title: 'src/pay/card.ts', path: 'src/pay/card.ts' } }),
  'elements/raw.md': noteOf({ frontmatter: { kind: 'element', title: 'src/raw/reader.ts', domain: 'domains/a' } }),
  'domains/a.md': noteOf({ frontmatter: { kind: 'domain', title: 'A', capabilities: ['capabilities/up'], elements: ['elements/raw'] } }),
  'domains/b.md': noteOf({ frontmatter: { kind: 'domain', title: 'B', relates: ['domains/가', 'domains/a'], path: '   ' } }),
  'domains/가.md': noteOf({ frontmatter: { kind: 'domain', name: '가나다 😀', describes: ['capabilities/pay'] } }),
  'second.md': noteOf({ frontmatter: { kind: 'project', slug: 'renamed', title: 'Second', capabilities: ['capabilities/pay'] } }),
  'notes/plain.md': '# No kind\n',
};

function generatedNotes(count) {
  const notes = {};
  const perProject = 400;
  const projects = Math.ceil(count / perProject);
  for (let p = 0; p < projects; p += 1) {
    const size = Math.min(perProject, count - p * perProject) - 1;
    const domains = Array.from({ length: 8 }, (_, d) => `domains/p${p}-d${d}`);
    notes[`p${p}.md`] = noteOf({ frontmatter: { kind: 'project', title: `Project ${p}`, domains, path: `apps/p${p}` } });
    for (let index = 0; index < size; index += 1) {
      if (index < 8) {
        notes[`${domains[index]}.md`] = noteOf({ frontmatter: { kind: 'domain', title: `Domain ${p}.${index}` } });
        continue;
      }
      const capability = index % 3 === 0;
      const slug = `${capability ? 'capabilities' : 'elements'}/p${p}-n${index}`;
      notes[`${slug}.md`] = noteOf({
        frontmatter: {
          kind: capability ? 'capability' : 'element',
          title: index % 11 === 0 ? `src/p${p}/raw${index}.ts` : `Concept ${index}`,
          domain: domains[index % 8],
          path: `apps/p${p}/src/m${index % 40}/f${index}.ts`,
          ...(capability ? { elements: [`elements/p${p}-n${index + 1}`, `apps/p${p}/src/loose${index}.ts`] } : { relates: [`elements/p${p}-n${(index * 7) % size}`] }),
        },
      });
    }
  }
  return notes;
}

async function graphOf(notes) {
  const vault = new MemoryVault(notes);
  const { build } = await buildLocalManifestWithEntries(vault.root());
  return { docs: build.manifest.docs, nodes: derivationToInsight(deriveOntologyFromVault(build.manifest), 'en').nodes };
}

const inProject = (node, slug) => node.projectIds.includes(slug)
  || (node.kind === 'project' && (node.id === slug || node.id.endsWith(`:${slug}`) || node.agentSlug === slug));

/** What the page knows of a project: its documents in folder order, and its concepts without one. */
function scopeOf({ docs, nodes }, projectSlug) {
  const scoped = nodes.filter((node) => inProject(node, projectSlug));
  const drawn = new Map();
  for (const node of scoped) if (node.agentSlug) drawn.set(node.agentSlug, (drawn.get(node.agentSlug) ?? 0) + 1);
  for (const doc of docs) {
    if (doc.frontmatter.kind === 'project' && (doc.slug === projectSlug || doc.frontmatter.slug === projectSlug) && !drawn.has(doc.slug)) drawn.set(doc.slug, 0);
  }
  return {
    documents: docs.filter((doc) => drawn.has(doc.slug)).map((doc) => ({ slug: doc.slug, nodes: drawn.get(doc.slug) })),
    loose: scoped.filter((node) => !node.agentSlug && node.kind === 'element').map((node) => ({ id: node.id, title: node.title })),
  };
}

function projectAnswers(graph, projectSlug) {
  const input = { projectSlug, nodes: graph.nodes, docs: graph.docs };
  return { projectSlug, scope: scopeOf(graph, projectSlug), graphHash: receipts.buildProjectGraphHash(input), claims: deriveProjectSourceWitnesses(input) };
}

async function vaultCase(name, notes) {
  const graph = await graphOf(notes);
  const slugs = [...new Set(graph.nodes.map(projectSlugForSource).filter(Boolean))];
  return { name, notes, projects: slugs.map((slug) => projectAnswers(graph, slug)) };
}

const ROOT_PATH = '/work/shop';
const inspectionOf = (files, over = {}) => ({
  rootPath: ROOT_PATH, sourceId: 'sha256:source', kind: 'git', revision: 'rev-1', fingerprint: 'fp-1', dirty: false, truncated: false, files, ...over,
});
const MEASURED_AT = '2026-12-17T01:02:03.000Z';
const probeOf = ({ rootPath: _root, ...probe }) => probe;

async function sidecarCases() {
  const notes = EDGE_NOTES;
  const graph = await graphOf(notes);
  const projectSlug = 'shop';
  const { graphHash, claims } = projectAnswers(graph, projectSlug);
  const every = [...new Set(claims.map((claim) => claim.path))].map((path) => (/\.\w+$/.test(path) ? path : `${path}/index.ts`));
  const good = inspectionOf(every);
  const partial = inspectionOf(every.filter((path) => path !== 'src/pay/card.ts'));
  const mint = (inspection, hash = graphHash, witnesses = claims) =>
    receipts.buildProjectSourceReceipt({ projectSlug, graphHash: hash, probe: probeOf(inspection), witnesses, measuredAt: MEASURED_AT });
  const bind = (receipt, over = {}) => ({ projectSlug, sourceId: good.sourceId, rootPath: ROOT_PATH, kind: 'git', boundAt: MEASURED_AT, ...(receipt ? { receipt } : {}), ...over });
  const state = (...bindings) => JSON.stringify({ contractVersion: 1, bindings });
  const withReceipt = (change) => {
    const receipt = structuredClone(mint(partial));
    change(receipt);
    return state(bind(receipt));
  };
  const other = { projectSlug: 'other', sourceId: 'sha256:o', rootPath: '/work/other', kind: 'folder', boundAt: MEASURED_AT };
  const files = {
    'no-file': null,
    'empty-file': '',
    'not-json': '{',
    'a-list': '[]',
    'null': 'null',
    'next-version': JSON.stringify({ contractVersion: 2, bindings: [] }),
    'no-bindings': JSON.stringify({ contractVersion: 1 }),
    'bound-to-nothing': state(),
    'other-project-only': state(other),
    'no-receipt': state(bind(null)),
    'null-receipt': state({ ...bind(null), receipt: null }),
    'two-bindings': state(bind(mint(good)), bind(null, { rootPath: '/work/second' })),
    'verified': state(other, bind(mint(good))),
    'missing-path': state(bind(mint(partial))),
    'no-claims': state(bind(mint(good, graphHash, []))),
    'truncated': state(bind(mint({ ...partial, truncated: true }))),
    'outdated-graph': state(bind(mint(partial, 'project-graph-v1:00000000'))),
    'dirty-unknown': state(bind(mint({ ...good, dirty: null }))),
    'folder-kind-mismatch': state(bind(mint(good), { kind: 'folder' })),
    'source-id-mismatch': state(bind(mint(good), { sourceId: 'sha256:else' })),
    'one-bad-binding-of-another-project': state({ ...other, kind: 'svn' }, bind(mint(good))),
    'one-bad-receipt-of-another-project': state({ ...other, receipt: {} }, bind(mint(good))),
    'empty-texts': state({ projectSlug: '', sourceId: '', rootPath: '', kind: 'git', boundAt: '' }, bind(mint(good))),
    'extra-fields': state({ ...bind({ ...mint(good), secret: ROOT_PATH }), note: 'kept' }),
    'receipt-without-gap-key': withReceipt((receipt) => { delete receipt.topGap; }),
    'receipt-unknown-gap': withReceipt((receipt) => { receipt.topGap = { id: 'made_up' }; }),
    'receipt-unknown-action': withReceipt((receipt) => { receipt.nextAction = { id: 'made_up' }; }),
    'receipt-blank-revision': withReceipt((receipt) => { receipt.sourceRevision = '  '; }),
    'receipt-counts-do-not-add-up': withReceipt((receipt) => { receipt.witnessSummary.total += 1; }),
    'receipt-counts-are-fractions': withReceipt((receipt) => { receipt.witnessSummary = { total: 1.5, supported: 1.5, missing: 0 }; }),
    'receipt-supported-disagrees': withReceipt((receipt) => { receipt.witnesses[0].supported = !receipt.witnesses[0].supported; }),
    'receipt-absolute-witness': withReceipt((receipt) => { receipt.witnesses[0].path = '/etc/hosts'; }),
    'receipt-drive-witness': withReceipt((receipt) => { receipt.witnesses[0].path = 'C:\\x\\y'; }),
    'receipt-climbing-witness': withReceipt((receipt) => { receipt.witnesses[0].path = 'a/../b'; }),
    'receipt-blank-witness-role': withReceipt((receipt) => { receipt.witnesses[0].role = ' '; }),
    'receipt-dirty-text': withReceipt((receipt) => { receipt.diagnostics.dirty = 'yes'; }),
    'receipt-stale-currentness': withReceipt((receipt) => { receipt.currentness = 'stale'; }),
    'receipt-not-measured-status': withReceipt((receipt) => { receipt.status = 'not_measured'; }),
    'repair-target-differs': withReceipt((receipt) => { receipt.nextAction.target = 'capabilities/pay'; }),
    'repair-path-not-portable': withReceipt((receipt) => {
      for (const witness of receipt.witnesses) if (!witness.supported) witness.path = '~/card.ts';
    }),
    'repair-role-gone': withReceipt((receipt) => {
      for (const witness of receipt.witnesses) if (!witness.supported) witness.role = 'entrypoint';
    }),
    'repair-node-gone': withReceipt((receipt) => {
      for (const witness of receipt.witnesses) if (!witness.supported) witness.nodeSlug = 'elements/removed';
      receipt.topGap.nodeSlug = 'elements/removed';
      receipt.nextAction.target = 'elements/removed';
    }),
  };
  const probes = {
    none: null,
    same: partial,
    'same-complete': good,
    'new-revision': { ...partial, revision: 'rev-2' },
    'new-fingerprint': { ...partial, fingerprint: 'fp-2' },
    'other-source': { ...partial, sourceId: 'sha256:moved' },
    'other-kind': { ...partial, kind: 'folder' },
  };
  const answers = [];
  for (const [name, text] of Object.entries(files)) {
    for (const [probeName, inspection] of Object.entries(probes)) {
      let asked = 0;
      const snapshot = await readProjectSourceSnapshot({
        store: createProjectSourceStore({ read: async () => text, write: async () => {} }),
        projectSlug,
        graphHash,
        inspect: async () => { asked += 1; return inspection; },
      });
      const repair = resolveProjectSourceRepair({ view: snapshot.view, projectSlug, graphHash, nodes: graph.nodes, witnesses: claims });
      const unavailable = snapshot.view.nextAction.id === 'repair_source_path' && !repair;
      const view = unavailable
        ? { ...snapshot.view, status: 'review_required', currentness: 'stale', topGap: { id: snapshot.view.receipt?.graphHash === graphHash ? 'receipt_malformed' : 'ontology_changed' }, nextAction: { id: 'remeasure_source' } }
        : snapshot.view;
      answers.push({
        sidecar: name, probe: probeName, asked: asked === 1, readStatus: snapshot.readStatus, view,
        repair: repair && { nodeSlug: repair.nodeSlug, path: repair.path },
        repairUnavailable: unavailable,
        handoff: receipts.formatProjectSourceHandoff(view),
        bindings: snapshot.bindings.length,
      });
      // A probe the rule did not ask for changes nothing, so one row says it for all.
      if (asked === 0) break;
    }
  }
  const proposals = [];
  const VAULT = '/work/shop/docs/vault';
  const half = inspectionOf(every.slice(0, Math.ceil(every.length * 0.6)));
  const inspections = {
    unavailable: null, good, partial, half, empty: inspectionOf([]), folder: { ...good, kind: 'folder' },
    'the-vault-itself': { ...good, rootPath: VAULT },
  };
  for (const [name, inspection] of Object.entries(inspections)) {
    for (const witnesses of [claims, []]) {
      const witnessSummary = inspection && inspection.kind === 'git'
        ? receipts.buildProjectSourceReceipt({ projectSlug, graphHash, probe: probeOf(inspection), witnesses, measuredAt: MEASURED_AT }).witnessSummary
        : null;
      const inferred = proposeProjectSourceFromInspection({ vaultRootPath: VAULT, inspection, witnessSummary });
      const proposed = inferred.status === 'proposed' && inferred.candidate?.marker === 'enclosing_git_repository' && inferred.confidence !== 'low';
      proposals.push({
        name, claims: witnesses.length > 0, inspection,
        answer: proposed ? { rootPath: inferred.candidate.rootPath, marker: 'enclosing_git_repository', confidence: inferred.confidence, witnessSummary } : null,
      });
    }
  }
  const measured = [];
  for (const [name, text] of Object.entries({ 'no-file': null, malformed: '{', 'other-kept': state({ ...other, note: 'kept' }), replaced: state(bind(mint(partial)), other) })) {
    for (const [probeName, inspection] of Object.entries({ good, partial, truncated: { ...partial, truncated: true } })) {
      let written = null;
      const store = createProjectSourceStore({ read: async () => written ?? text, write: async (next) => { written = next; } });
      const result = await store.replaceAfterMeasurement(
        projectSlug,
        { projectSlug, sourceId: inspection.sourceId, rootPath: inspection.rootPath, kind: inspection.kind, boundAt: MEASURED_AT },
        async () => mint(inspection),
      );
      measured.push({
        sidecar: name, before: text, probe: probeName, status: result.status, written,
        view: result.status === 'replaced'
          ? receipts.deriveProjectSourceView({ projectSlug, bindings: result.bindings, graphHash, probe: probeOf(inspection) })
          : null,
      });
    }
  }
  // Most rows carry the same receipt, so a row names it by its place in one list.
  const listed = [];
  const byPlace = (row) => {
    if (!row.view?.receipt) return row;
    const text = JSON.stringify(row.view.receipt);
    if (!listed.includes(text)) listed.push(text);
    return { ...row, view: { ...row.view, receipt: listed.indexOf(text) } };
  };
  const rows = { answers: answers.map(byPlace), measured: measured.map(byPlace) };
  return { projectSlug, graphHash, measuredAt: MEASURED_AT, files, probes, proposals, ...rows, receipts: listed.map((text) => JSON.parse(text)) };
}

/** One folder of every name and place the two filters tell apart, walked as the native walk does. */
function discoveryCase() {
  const long = (text) => `${text}\n${'x'.repeat(80)}\n`;
  const open = {
    'plan.md': long('---\nkind:\n---\n'), 'blank.md': long('---\nkind: "  "\n---\n'), 'node.md': long('---\nkind: domain\ntitle: Node\n---\n'),
    'plain.md': long('# Plain'), 'old.markdown': long('# Old'), 'Upper.MD': long('# Upper'), 'README.md': long('# Guide'), 'deck.pdf': long('%PDF'),
    'page.html': long('<p>'), 'notes/inner.md': long('# Inner'), 'notes/typed.md': long('---\nkind: element\ntitle: Typed\n---\n'),
    'notes/한글 계획.docx': long('PK'), 'sources/imported.pdf': long('%PDF'), 'wiki/page.md': long('# Page'), 'imported.txt': long('imported'),
    'tiny.txt': 'x', '.hidden/secret.pdf': long('%PDF'), 'credentials.csv': long('a,b'), 'number.md': long('---\nkind: 7\n---\n'),
  };
  const code = { 'manual.docx': long('PK'), 'guide.md': long('# Guide'), 'tests/plan.pdf': long('%PDF'), 'site/index.html': long('<p>'), 'docs/spec.pdf': long('%PDF'), 'imported.txt': long('same name') };
  return { open, code, imported: ['imported.txt'] };
}

async function discoveryAnswers() {
  const { open, code, imported } = discoveryCase();
  const { docs } = await graphOf(Object.fromEntries(Object.entries(open).filter(([path]) => path.endsWith('.md'))));
  const walk = (files, rootPath, rootLabel, openFolder) => Object.entries(files)
    .filter(([path, text]) => {
      const parts = path.split('/');
      const name = parts.at(-1);
      const pageOnly = ['md', 'markdown', 'html', 'htm'].includes(candidates.discoveryExtension(name));
      return Buffer.byteLength(text) >= rules.DISCOVERY_MIN_FILE_BYTES
        && rules.discoveryAcceptsFile(name)
        && parts.slice(0, -1).every((_, at) => rules.discoveryAcceptsDirectory(parts.slice(0, at + 1).join('/')))
        && (openFolder ? !rules.discoveryVaultOwns(path) : !pageOnly && !parts.slice(0, -1).some((part) => ['test', 'tests', '__tests__'].includes(part)));
    })
    .map(([path, text]) => ({ rootPath, rootLabel, relativePath: path, name: path.split('/').at(-1), extension: candidates.discoveryExtension(path.split('/').at(-1)), size: Buffer.byteLength(text), mtime: 0 }));
  const walked = [...walk(open, '/open', 'open', true), ...walk(code, '/code', 'code', false)];
  const unowned = candidates.withoutVaultOwnedMarkdown(walked, { openRootPath: '/open', docs });
  const offered = unowned.filter((candidate) => !imported.includes(candidate.name));
  return {
    open, code, imported,
    walked: walked.map((candidate) => candidates.candidateKey(candidate)).sort(),
    offered: offered.map((candidate) => candidates.candidateKey(candidate)).sort(),
  };
}

function shareAnswers() {
  const shares = [];
  for (let total = 1; total <= 40; total += 1) for (let uncovered = 0; uncovered <= total; uncovered += 1) shares.push([total, uncovered, mappingShare({ abilitiesTotal: total, abilitiesUncovered: uncovered }).percent]);
  for (const [total, uncovered] of [[200, 101], [200, 99], [1000, 1], [1000, 995], [1000, 996], [4096, 2048], [100000, 1], [Number.MAX_SAFE_INTEGER, 1]]) {
    shares.push([total, uncovered, mappingShare({ abilitiesTotal: total, abilitiesUncovered: uncovered }).percent]);
  }
  const lines = NOT_MAPPED_LINE_CASES.map((entry) => {
    const body = notMappedCaseBody(entry);
    const figures = notMappedAreas(body);
    return { name: entry.name, body, figures, share: mappingShare(figures) };
  });
  const rows = [['a', 3, 10], ['b', 7, 10], ['c', 7, 90], ['d', null, null]].map(([project, abilitiesUncovered, abilitiesTotal]) => ({ project, figures: abilitiesTotal === null ? null : { abilitiesUncovered, abilitiesTotal } }));
  return { shares, lines, widest: widestProjectLine(rows)?.project };
}

const full = process.argv.find((argument) => argument.startsWith('--full='))?.slice('--full='.length);
const write = (folder, name, value) => {
  mkdirSync(folder, { recursive: true });
  const text = `${JSON.stringify(value)}\n`;
  writeFileSync(join(folder, name), text);
  process.stdout.write(`${join(folder, name)} ${Buffer.byteLength(text)} bytes\n`);
};
const committed = [
  await vaultCase('edge', EDGE_NOTES),
  await vaultCase('music', notesOf(cases.MUSIC_DOCS)),
  await vaultCase('root-claim', notesOf(cases.ROOT_CLAIM_DOCS)),
  await vaultCase('locale', notesOf(cases.LOCALE_DOCS)),
  await vaultCase('starter-vault/ko', folderNotes('templates/starter-vault/ko')),
];
if (full) {
  write(full, 'vaults.json', [
    ...committed,
    await vaultCase('docs/ontology', folderNotes('docs/ontology')),
    await vaultCase('samples/storefront', folderNotes('samples/storefront')),
    await vaultCase('samples/storefront.ko', folderNotes('samples/storefront.ko')),
    await vaultCase('starter-vault/en', folderNotes('templates/starter-vault/en')),
    await vaultCase('generated-2000', generatedNotes(2000)),
  ]);
} else {
  write(CRATE_FIXTURES, 'screen-source-vaults.json', [...committed, await vaultCase('samples/storefront.ko', folderNotes('samples/storefront.ko'))]);
  write(CRATE_FIXTURES, 'screen-source-states.json', { notes: EDGE_NOTES, ...(await sidecarCases()) });
  write(APP_FIXTURES, 'offered-sources.json', await discoveryAnswers());
  write(join(ROOT, 'src-tauri/crates/build-depth/tests/fixtures'), 'mapping-share.json', shareAnswers());
}
