#!/usr/bin/env node
/**
 * Writes `tests/fixtures/editor-save-golden.json`: the exact bytes today's TypeScript editors
 * save, so `src-tauri/crates/vault-edit/tests/editor_saves.rs` can replay each case through
 * `vault-edit` and name every way the two writers differ.
 *
 * Editors: `applyFrontmatterUpdates`, `replaceVaultBody`, `buildVaultMarkdown`, and the relation
 * edit and removal plans of `ontology-relation-edit.ts` saved through `applyFrontmatterUpdates`.
 *
 * Sampling rule: every Markdown note under `docs/ontology/` and `templates/` is read and given a
 * shape signature (byte-order mark, line ending, frontmatter closed, open or absent, the value
 * styles its frontmatter uses, its `kind`, the blank lines before and after the body, an empty
 * body). The shortest note of each signature (the first by path among equals) is a case input;
 * the others add no shape. The body operations, and the frontmatter operations that only add new
 * keys, read no existing frontmatter value, so they run only on the first input of each frame
 * signature (`frameSignature`: the signature without the frontmatter's value styles and kind).
 * A sampled note keeps its frontmatter whole and the first `BODY_LINES_KEPT` body lines with its
 * own run of final newlines, since the editors read a body only at its two ends. Synthetic
 * shapes then cover what no note has: BOM, CRLF, no frontmatter, an unclosed block, multi-line
 * values, an empty body and an empty file.
 *
 * Usage: node scripts/vault/write-editor-save-golden.mjs [--check]
 *   --check  exits 1 when the committed fixture differs from a fresh run, writing nothing.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const FIXTURE_PATH = join(ROOT, 'tests/fixtures/editor-save-golden.json');
const NOTE_FOLDERS = ['docs/ontology', 'templates'];
const BODY_LINES_KEPT = 4;
const FIXED_UID = '0f1e2d3c-4b5a-4678-9abc-def012345678';

/** Lets plain Node import the app's TypeScript editors: `@/` aliases and extensionless imports. */
function registerAppSourceResolver() {
  const src = `${join(ROOT, 'src')}/`;
  const srcUrl = pathToFileURL(src).href;
  const hooks = `
    import { existsSync, statSync } from 'node:fs';
    import { fileURLToPath, pathToFileURL } from 'node:url';
    const SRC = ${JSON.stringify(src)};
    const isFile = (path) => existsSync(path) && statSync(path).isFile();
    export async function resolve(specifier, context, next) {
      let target = null;
      if (specifier.startsWith('@/')) target = SRC + specifier.slice(2);
      else if (/^\\.\\.?\\//.test(specifier) && context.parentURL?.endsWith('.ts')) target = fileURLToPath(new URL(specifier, context.parentURL));
      if (target) for (const candidate of [target, target + '.ts', target + '/index.ts']) {
        if (isFile(candidate)) return next(pathToFileURL(candidate).href, context);
      }
      return next(specifier, context);
    }
    export async function load(url, context, next) {
      if (url.startsWith(${JSON.stringify(srcUrl)}) && url.endsWith('.ts')) return next(url, { ...context, format: 'module-typescript' });
      return next(url, context);
    }`;
  register(`data:text/javascript,${encodeURIComponent(hooks)}`);
}

async function importEditors() {
  registerAppSourceResolver();
  const load = (path) => import(pathToFileURL(join(ROOT, path)).href);
  const [frontmatterUpdates, body, markdown, relationEdit, parse] = await Promise.all([
    load('src/entities/docs-vault/lib/authoring/frontmatter-updates.ts'),
    load('src/shared/lib/vault-document/replace-vault-body.ts'),
    load('src/entities/docs-vault/lib/authoring/build-vault-markdown.ts'),
    load('src/entities/knowledge-graph/lib/ontology-relation-edit.ts'),
    load('src/shared/lib/vault-document/parse-frontmatter.ts'),
  ]);
  return {
    applyFrontmatterUpdates: frontmatterUpdates.applyFrontmatterUpdates,
    replaceVaultBody: body.replaceVaultBody,
    buildVaultMarkdown: markdown.buildVaultMarkdown,
    buildOntologyRelationEditPlan: relationEdit.buildOntologyRelationEditPlan,
    buildOntologyRelationRemovalPlan: relationEdit.buildOntologyRelationRemovalPlan,
    parseFrontmatter: parse.parseFrontmatter,
  };
}

function markdownFiles(folder) {
  return readdirSync(folder)
    .flatMap((name) => {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) return markdownFiles(path);
      return name.endsWith('.md') ? [path] : [];
    })
    .sort();
}

function splitFrontmatter(text) {
  const raw = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  if (!raw.startsWith('---')) return { state: 'plain', frontmatter: null, body: raw };
  const end = raw.indexOf('\n---', 3);
  if (end === -1) return { state: 'unclosed', frontmatter: null, body: raw };
  return { state: 'closed', frontmatter: raw.slice(4, end), body: raw.slice(end + 4) };
}

/** The shape features an editor can react to; two notes with one signature exercise the same paths. */
export function shapeSignature(text) {
  const features = [];
  if (text.startsWith('﻿')) features.push('bom');
  if (text.includes('\r\n')) features.push('crlf');
  const { state, frontmatter, body } = splitFrontmatter(text);
  features.push(state);
  if (frontmatter !== null) {
    const lines = frontmatter.split('\n');
    const styles = {
      'block-list': (line) => /^\s+-\s/.test(line),
      'inline-list': (line) => /^\S[^:]*:\s*\[/.test(line),
      'block-scalar': (line) => /:\s*[|>][-+0-9]*\s*$/.test(line),
      quoted: (line) => /^\S[^:]*:\s*["']/.test(line),
      comment: (line) => /^\s*#/.test(line),
      'blank-line': (line) => line.trim() === '',
      'nested-map': (line) => /^\s+[^\s-][^:]*:/.test(line),
      'inline-map': (line) => /^\S[^:]*:\s*\{/.test(line),
    };
    for (const [name, test] of Object.entries(styles)) if (lines.some(test)) features.push(name);
    features.push(`kind=${/^kind:\s*(\S+)/m.exec(frontmatter)?.[1] ?? 'none'}`);
    features.push(`lead=${Math.min(/^\n*/.exec(body)[0].length, 3)}`);
  }
  features.push(`trail=${Math.min(/\n*$/.exec(body)[0].length, 2)}`);
  if (body.trim() === '') features.push('empty-body');
  return features.join(' ');
}

/** The part of a signature an edit that reads no existing frontmatter value reacts to. */
export function frameSignature(text) {
  return shapeSignature(text)
    .split(' ')
    .filter((feature) => /^(?:bom|crlf|plain|closed|unclosed|lead=\d|trail=\d|empty-body)$/.test(feature))
    .join(' ');
}

/** The note with its body cut to its first lines; the frontmatter and final newlines stay. */
function shortened(text) {
  const { state, body } = splitFrontmatter(text);
  if (state === 'unclosed' || text.includes('\r') || text.startsWith('﻿')) return text;
  const head = text.slice(0, text.length - body.length);
  const lead = /^\n*/.exec(body)[0];
  const trail = /\n*$/.exec(body)[0];
  const lines = body.slice(lead.length, body.length - trail.length).split('\n');
  if (lines.length <= BODY_LINES_KEPT) return text;
  const kept = lines.slice(0, BODY_LINES_KEPT).join('\n').replace(/\n+$/, '');
  return `${head}${lead}${kept}${trail}`;
}

function sampledNotes() {
  const shortestOfShape = new Map();
  for (const folder of NOTE_FOLDERS) {
    for (const path of markdownFiles(join(ROOT, folder))) {
      const text = shortened(readFileSync(path, 'utf8'));
      const signature = shapeSignature(text);
      const held = shortestOfShape.get(signature);
      if (!held || text.length < held.text.length) {
        shortestOfShape.set(signature, { name: relative(ROOT, path), text });
      }
    }
  }
  return [...shortestOfShape.values()];
}

const SYNTHETIC_SHAPES = [
  { name: 'shape/bom', text: '﻿---\nslug: elements/bom\nkind: element\ntitle: Bom\n---\n\nBody\n' },
  {
    name: 'shape/crlf',
    text: '---\r\nslug: capabilities/crlf\r\nkind: capability\r\ntitle: Crlf\r\nelements:\r\n  - elements/a\r\n---\r\n\r\nBody line\r\nsecond\r\n',
  },
  {
    name: 'shape/bom-crlf',
    text: '﻿---\r\nslug: elements/both\r\nkind: element\r\ntitle: Both\r\n---\r\n\r\nBody\r\n',
  },
  { name: 'shape/no-frontmatter', text: '# Heading\n\ntext\n' },
  { name: 'shape/no-frontmatter-leading-blank-lines', text: '\n\n# Heading\n' },
  { name: 'shape/empty-file', text: '' },
  { name: 'shape/unclosed', text: '---\nslug: elements/open\nkind: element\ntitle: Open\n\nBody\n' },
  {
    name: 'shape/multi-line-values',
    text:
      '---\nslug: elements/multi\nkind: element\ntitle: Multi\ndescription: |\n  line one\n  line two\nsummary: >-\n  folded\n  text\ndepends_on:\n  - elements/a\n  - elements/b\n---\n\nBody\n',
  },
  { name: 'shape/empty-body', text: '---\nslug: domains/empty\nkind: domain\ntitle: Empty\n---\n' },
  { name: 'shape/empty-body-no-final-newline', text: '---\nslug: domains/bare\nkind: domain\ntitle: Bare\n---' },
  { name: 'shape/body-without-blank-line', text: '---\nslug: elements/tight\nkind: element\ntitle: Tight\n---\nBody\n' },
  {
    name: 'shape/comments-and-blank-lines',
    text:
      '---\n# kept comment\nslug: projects/notes\nkind: project\n\ntitle:   \'Odd\'\ndomains: []\nrelation_notes:\n  domains/a: because\n---\n\n\n\nBody\n\n\n',
  },
];

/** Edits that replace or remove keys a note may already hold, run on every input. */
const FRONTMATTER_OPERATIONS = [
  { name: 'set-existing-and-add', updates: { title: 'Renamed note', status: 'draft' } },
  { name: 'remove-and-set-list', updates: { description: null, depends_on: null, relates: ['elements/z', 'elements/a'] } },
];

/** Edits that only add keys, one concern each, run once per frame signature. */
const NEW_KEY_OPERATIONS = [
  { name: 'multi-line-text', updates: { note: 'first line\nsecond line' } },
  {
    name: 'typed-and-quoted-values',
    updates: {
      link_notes: { 'elements/a': 'why: shared', 'elements/b': 'plain' },
      weight: 2.5,
      reviewed: true,
      label: 'true',
      code: '2026',
      hint: 'a: b # c',
    },
  },
];

const BODY_OPERATIONS = [
  { name: 'plain', body: '# New body\n\nText.' },
  { name: 'padded', body: '\n\n  # Padded body\n\nText.  \n\n' },
  { name: 'empty', body: '' },
];

const CONTAINED_KIND = { project: 'domain', domain: 'capability', capability: 'element' };
const FOLDER_OF_KIND = { domain: 'domains', capability: 'capabilities', element: 'elements' };
const REMOVABLE = [
  ['dependsOn', ['dependencies', 'depends_on']],
  ['relates', ['relates']],
  ['contains', ['contains', 'domains', 'capabilities', 'elements']],
];

function relationOperations(frontmatter, sourceSlug) {
  const kind = typeof frontmatter.kind === 'string' ? frontmatter.kind : null;
  const operations = [
    {
      name: 'relation-add',
      plan: 'edit',
      args: { sourceSlug, targetSlug: 'elements/golden-target', targetKind: 'element', fromRelation: null, toRelation: 'dependsOn', why: 'Reads the shared index' },
    },
  ];
  if (kind && CONTAINED_KIND[kind]) {
    const childKind = CONTAINED_KIND[kind];
    operations.push({
      name: 'relation-contains',
      plan: 'edit',
      args: { sourceSlug, targetSlug: `${FOLDER_OF_KIND[childKind]}/golden-child`, targetKind: childKind, fromRelation: null, toRelation: 'contains', why: '' },
    });
  }
  for (const [relation, keys] of REMOVABLE) {
    const key = keys.find((candidate) => Array.isArray(frontmatter[candidate]) && frontmatter[candidate].length > 0);
    if (!key) continue;
    operations.push({
      name: `relation-remove-${relation}`,
      plan: 'removal',
      args: { sourceSlug, targetSlug: frontmatter[key][0], relation },
    });
    break;
  }
  return operations;
}

export async function buildGolden() {
  const editors = await importEditors();
  const inputs = [...sampledNotes(), ...SYNTHETIC_SHAPES];
  const cases = [];
  const framesSeen = new Set();
  for (const input of inputs) {
    const frame = frameSignature(input.text);
    const firstOfFrame = !framesSeen.has(frame);
    framesSeen.add(frame);
    const frontmatterOperations = firstOfFrame
      ? [...FRONTMATTER_OPERATIONS, ...NEW_KEY_OPERATIONS]
      : FRONTMATTER_OPERATIONS;
    for (const operation of frontmatterOperations) {
      cases.push({
        id: `${input.name}#frontmatter-${operation.name}`,
        op: 'frontmatter',
        input: input.name,
        updates: Object.entries(operation.updates),
        output: editors.applyFrontmatterUpdates(input.text, operation.updates),
      });
    }
    for (const operation of firstOfFrame ? BODY_OPERATIONS : []) {
      cases.push({
        id: `${input.name}#body-${operation.name}`,
        op: 'body',
        input: input.name,
        body: operation.body,
        output: editors.replaceVaultBody(input.text, operation.body),
      });
    }
    const { frontmatter } = editors.parseFrontmatter(input.text);
    const sourceSlug = typeof frontmatter.slug === 'string' ? frontmatter.slug : input.name;
    for (const operation of relationOperations(frontmatter, sourceSlug)) {
      const plan =
        operation.plan === 'edit'
          ? editors.buildOntologyRelationEditPlan({ ...operation.args, frontmatter })
          : editors.buildOntologyRelationRemovalPlan({ ...operation.args, frontmatter });
      cases.push({
        id: `${input.name}#${operation.name}`,
        op: 'relation',
        input: input.name,
        plan: { kind: operation.plan, ...operation.args },
        updates: Object.entries(plan.updates),
        output: editors.applyFrontmatterUpdates(input.text, plan.updates),
      });
    }
  }
  for (const args of NEW_NODES) {
    const output = editors.buildVaultMarkdown({ uid: FIXED_UID, ...args });
    cases.push({
      id: `new-node/${args.slug}`,
      op: 'newNode',
      args: { uid: FIXED_UID, ...args },
      body: output.slice(output.indexOf('\n---\n') + 5).replace(/^\n/, ''),
      output,
    });
  }
  return {
    about:
      'Bytes the TypeScript editors save, written by scripts/vault/write-editor-save-golden.mjs and replayed through vault-edit by src-tauri/crates/vault-edit/tests/editor_saves.rs. A case names its input file by its key in inputs.',
    inputs: Object.fromEntries(inputs.map((input) => [input.name, input.text])),
    cases,
  };
}

const NEW_NODES = [
  { kind: 'project', title: 'Shop', slug: 'projects/shop', createdBy: 'human' },
  { kind: 'domain', title: 'Billing', slug: 'domains/billing', createdBy: 'agent:codex' },
  { kind: 'capability', title: 'Pay: by card', slug: 'capabilities/pay-by-card', domain: 'domains/billing', createdBy: 'human' },
  { kind: 'element', title: 'Card form', slug: 'elements/card-form', domain: 'domains/billing', localeLabels: { de: 'Kartenmaske für Zahlungen', en: 'Card form' }, createdBy: 'human' },
  { kind: 'document', title: 'true', slug: 'documents/true', createdBy: 'human' },
  { kind: 'element', title: '2026', slug: 'elements/2026', createdBy: 'human' },
  { kind: 'element', title: 'Unknown author', slug: 'elements/unknown-author' },
  { kind: 'element', title: 'Quote "this"', slug: 'elements/quote-this', domain: 'Billing', createdBy: 'human' },
];

export function goldenText(golden) {
  return `${JSON.stringify(golden, null, 2)}\n`;
}

async function main() {
  const text = goldenText(await buildGolden());
  if (process.argv.includes('--check')) {
    const committed = readFileSync(FIXTURE_PATH, 'utf8');
    if (committed !== text) {
      process.stderr.write(`${relative(ROOT, FIXTURE_PATH)} is stale: run node scripts/vault/write-editor-save-golden.mjs\n`);
      process.exitCode = 1;
    }
    return;
  }
  writeFileSync(FIXTURE_PATH, text);
  process.stdout.write(`wrote ${relative(ROOT, FIXTURE_PATH)}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
