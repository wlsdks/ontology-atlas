import { applyVaultChanges, type LocalVaultSnapshot } from '../../src/entities/docs-vault/lib/local-manifest/apply-vault-changes';
import {
  buildLocalManifestWithEntries,
  rebuildLocalManifestIncremental,
} from '../../src/entities/docs-vault/lib/local-manifest/build-local-manifest';
import type { VaultManifest } from '../../src/entities/docs-vault/model/vault-manifest';
import { MemoryVault, type MemoryPathChange } from './memory-vault';

/**
 * Random edits to a folder of concepts, followed the way the app follows them: one watcher batch at
 * a time through `applyVaultChanges`, or the incremental walk it falls back to. The same seed always
 * gives the same folder and the same edits, so a failure is replayed from its seed and step.
 *
 *     await followVaultEdits({ seed: 7, files: 60, steps: 200 }, async (step) => {
 *       expect(derive(step.manifest)).toEqual(derive(await step.fullManifest()));
 *     });
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const START_MS = Date.UTC(2026, 0, 1);
/** The oldest seeded file's age, past the 30 days after which a concept can read as dusty. */
const SEED_AGE_DAYS = 120;
/** The time every file of an unpacked archive or a checkout shares; some seeded files have it. */
const ARCHIVE_MS = START_MS - 60 * DAY_MS;
/** The most edits one debounced watcher batch merges here. */
const MOST_EDITS_PER_BATCH = 5;

export interface Random {
  next(): number;
  int(limit: number): number;
  pick<T>(items: readonly T[]): T;
}

export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const int = (limit: number) => Math.floor(next() * limit);
  return { next, int, pick: (items) => items[int(items.length)] };
}

const FOLDER_OF_KIND: Readonly<Record<string, string>> = {
  project: 'projects',
  domain: 'domains',
  capability: 'capabilities',
  element: 'elements',
  document: 'documents',
};
/** Weighted by repetition, as a real folder holds few projects and many abilities. */
const KINDS = ['project', 'domain', 'domain', 'capability', 'capability', 'capability', 'element', 'element', 'document'];
/** Names two folders both use, some of them spelled differently in composed and decomposed Unicode. */
const NAMES = ['billing', 'search', 'invoice', 'ledger', 'report', 'café', 'naïve-plan', '결제', '알림'];
const RELATION_KEYS = ['capabilities', 'elements', 'relates', 'dependencies', 'contains', 'describes', 'broader'];

interface EditContext {
  random: Random;
  vault: MemoryVault;
  /** Each save's time: mostly later than the last one, sometimes equal to it or earlier. */
  now(): number;
}

type Reported = string[] | null;

const markdownPaths = (vault: MemoryVault): string[] => vault.paths().filter((path) => path.endsWith('.md')).sort();
const slugOf = (path: string): string => path.replace(/\.md$/, '');
const tailOf = (slug: string): string => slug.slice(slug.lastIndexOf('/') + 1);

function uuid(random: Random): string {
  const hex = (length: number) => Array.from({ length }, () => random.int(16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}`;
}

/** A name in either Unicode form: typing gives the composed one, a macOS folder listing may not. */
function eitherForm(random: Random, text: string): string {
  return random.next() < 0.3 ? text.normalize('NFD') : text;
}

/** A reference as people write them: the whole address, its last part, or one that names nothing. */
function reference({ random, vault }: EditContext): string {
  const paths = markdownPaths(vault);
  const roll = random.int(6);
  if (roll === 0 || paths.length === 0) return `missing/${random.pick(NAMES)}`;
  const slug = slugOf(random.pick(paths));
  return eitherForm(random, roll <= 2 ? tailOf(slug) : slug);
}

function conceptText(context: EditContext, kind: string, title: string): string {
  const { random } = context;
  const lines = ['---', `kind: ${kind}`, `uid: ${uuid(random)}`, `title: ${title}`];
  if (kind !== 'project' && kind !== 'domain' && random.next() < 0.7) lines.push(`domain: ${reference(context)}`);
  if (random.next() < 0.4) lines.push(`description: What ${title} does ${random.int(100)}`);
  if (random.next() < 0.2) lines.push(`created_by: agent:${random.pick(['one', 'two'])}`);
  if (random.next() < 0.3) lines.push(`tags: [${random.pick(NAMES)}, ${random.pick(NAMES)}]`);
  for (const key of RELATION_KEYS) {
    if (random.next() < 0.25) lines.push(`${key}: [${reference(context)}, ${reference(context)}]`);
  }
  lines.push('---', '', `# ${title}`, '', `${title} is a thing this product does.`, '', `See [[${reference(context)}]].`);
  return lines.join('\n');
}

function freePath({ random, vault }: EditContext, kind: string, name = random.pick(NAMES)): string {
  const folder = FOLDER_OF_KIND[kind] ?? 'notes';
  for (let at = random.int(30); ; at += 1) {
    const path = `${folder}/${name}${at === 0 ? '' : `-${at}`}.md`;
    if (!vault.has(path)) return path;
  }
}

function frontmatterLine(text: string, key: string): string | null {
  return text.match(new RegExp(`^${key}: (.*)$`, 'm'))?.[1] ?? null;
}

/** `text` with `key: value` in its frontmatter, or without `key` when the value is null. */
function withLine(text: string, key: string, value: string | null): string {
  const present = new RegExp(`^${key}: .*\\n`, 'm');
  const without = text.replace(present, '');
  return value === null ? without : without.replace('---\n', () => `---\n${key}: ${value}\n`);
}

function save({ vault, now }: EditContext, path: string, text: string): string[] {
  vault.write(path, text, now());
  return [path];
}

/** Rewrites one existing file; `rewrite` answers null when the file offers nothing to change. */
function rewriteOne(
  context: EditContext,
  rewrite: (text: string, path: string) => string | null,
): Reported {
  const paths = markdownPaths(context.vault);
  if (paths.length === 0) return null;
  const path = context.random.pick(paths);
  const text = rewrite(context.vault.read(path)!.text, path);
  return text === null ? null : save(context, path, text);
}

const listOf = (line: string | null): string[] =>
  (line ?? '').replace(/^\[|\]$/g, '').split(',').map((item) => item.trim()).filter(Boolean);

/** Replaces the references of one relation the file already writes. */
function rewriteRelation(context: EditContext, change: (refs: string[]) => string[]): Reported {
  return rewriteOne(context, (text) => {
    const written = RELATION_KEYS.filter((key) => frontmatterLine(text, key) !== null);
    if (written.length === 0) return null;
    const key = context.random.pick(written);
    const refs = change(listOf(frontmatterLine(text, key)));
    return withLine(text, key, refs.length > 0 ? `[${refs.join(', ')}]` : null);
  });
}

/** Every kind of edit the sequence draws from, by the name a failure prints. */
const OPERATIONS: Readonly<Record<string, (context: EditContext) => Reported>> = {
  'edit body': (context) =>
    rewriteOne(context, (text) => `${text}\n\nAnother line ${context.random.int(1000)}.`),
  'edit definition': (context) =>
    rewriteOne(context, (text) => text.replace(/^.* (?:is a|means) .*$/m, `This means ${context.random.int(1000)}.`)),
  'edit title': (context) =>
    rewriteOne(context, (text) =>
      withLine(text, 'title', eitherForm(context.random, `${context.random.pick(NAMES)} ${context.random.int(20)}`))),
  'edit summary': (context) =>
    rewriteOne(context, (text) =>
      withLine(text, 'description', context.random.next() < 0.2 ? null : `Summary ${context.random.int(1000)}`)),
  'edit kind': (context) =>
    rewriteOne(context, (text) =>
      withLine(text, 'kind', context.random.next() < 0.15 ? null : context.random.pick([...KINDS, 'unheard-of']))),
  'edit aliases': (context) =>
    rewriteOne(context, (text) =>
      withLine(text, 'aliases', context.random.next() < 0.2 ? null : `[${context.random.pick(NAMES)}, ${context.random.pick(NAMES)}]`)),
  'edit slug': (context) =>
    rewriteOne(context, (text, path) => {
      const roll = context.random.int(4);
      const slug = roll === 0 ? null : roll === 1 ? slugOf(path) : roll === 2 ? reference(context) : context.random.pick(NAMES);
      return withLine(text, 'slug', slug);
    }),
  'edit domain': (context) =>
    rewriteOne(context, (text) => withLine(text, 'domain', context.random.next() < 0.2 ? null : reference(context))),
  'edit identity': (context) =>
    rewriteOne(context, (text, path) => {
      const other = context.random.pick(markdownPaths(context.vault));
      const uid = frontmatterLine(context.vault.read(other)!.text, 'uid');
      if (uid === null || other === path) return null;
      return context.random.next() < 0.5 ? withLine(text, 'merged_uids', `[${uid}]`) : withLine(text, 'uid', uid);
    }),
  'break a line': (context) =>
    rewriteOne(context, (text) =>
      frontmatterLine(text, 'relates') === 'not-a-list'
        ? withLine(text, 'relates', null)
        : withLine(text, 'relates', 'not-a-list')),
  'add a link': (context) =>
    rewriteOne(context, (text) => {
      const key = context.random.pick(RELATION_KEYS);
      return withLine(text, key, `[${[...listOf(frontmatterLine(text, key)), reference(context)].join(', ')}]`);
    }),
  'remove a link': (context) =>
    rewriteRelation(context, (refs) => {
      const removed = context.random.int(refs.length);
      return refs.filter((_ref, at) => at !== removed);
    }),
  'repoint a link': (context) =>
    rewriteRelation(context, (refs) => {
      const at = context.random.int(refs.length);
      return refs.map((ref, index) => (index === at ? reference(context) : ref));
    }),
  'explain a link': (context) =>
    rewriteOne(context, (text) => {
      const withoutNote = text.replace(/^relation_notes:\n {2}.*\n/m, '');
      const refs = RELATION_KEYS.flatMap((key) => listOf(frontmatterLine(text, key)));
      if (refs.length === 0) return null;
      const note = `relation_notes:\n  ${context.random.pick(refs)}: because ${context.random.int(9)}\n`;
      return withoutNote.replace('---\n', () => `---\n${note}`);
    }),
  'repoint a body link': (context) =>
    rewriteOne(context, (text) => text.replace(/\[\[[^\]]*\]\]/, () => `[[${reference(context)}]]`)),
  'add a file': (context) => {
    const kind = context.random.pick(KINDS);
    return save(context, freePath(context, kind), conceptText(context, kind, `${context.random.pick(NAMES)} ${context.random.int(99)}`));
  },
  'delete a file': ({ random, vault }) => {
    const paths = markdownPaths(vault);
    if (paths.length < 10) return null;
    const path = random.pick(paths);
    vault.remove(path);
    return [path];
  },
  'rename a file': (context) => {
    const { random, vault } = context;
    const from = random.pick(markdownPaths(vault));
    const to = freePath(context, random.pick(KINDS));
    vault.rename(from, to);
    return [from, to];
  },
  'copy a file': (context) => {
    const from = context.random.pick(markdownPaths(context.vault));
    return save(context, freePath(context, context.random.pick(KINDS)), context.vault.read(from)!.text);
  },
  'swap two names': ({ random, vault }) => {
    const paths = markdownPaths(vault);
    const [first, second] = [random.pick(paths), random.pick(paths)];
    if (first === second) return null;
    const held = `${first}.swap.md`;
    vault.rename(first, held);
    vault.rename(second, first);
    vault.rename(held, second);
    return [first, second, held];
  },
  'delete and create again': (context) => {
    const path = context.random.pick(markdownPaths(context.vault));
    context.vault.remove(path);
    const kind = context.random.pick(KINDS);
    return save(context, path, conceptText(context, kind, `again ${context.random.int(99)}`));
  },
  'share a last name part': (context) => {
    const name = tailOf(slugOf(context.random.pick(markdownPaths(context.vault))));
    const kind = context.random.pick(KINDS);
    const path = `${FOLDER_OF_KIND[kind]}/nested/${name}.md`;
    return context.vault.has(path) ? null : save(context, path, conceptText(context, kind, name));
  },
  'name one file in the other Unicode form': (context) => {
    const spelledTwice = markdownPaths(context.vault).filter((path) => path !== path.normalize('NFD'));
    if (spelledTwice.length === 0) return null;
    const slug = slugOf(context.random.pick(spelledTwice));
    const ref = context.random.pick([slug, tailOf(slug)]).normalize(context.random.pick(['NFC', 'NFD']));
    return rewriteOne(context, (text) => withLine(text, context.random.pick(RELATION_KEYS), `[${ref}]`));
  },
};

export const VAULT_EDIT_OPERATIONS: readonly string[] = Object.keys(OPERATIONS);

/** A folder whose files share nothing with `vault`, so nothing remembered for one answers for the other. */
function copyOfDisk(vault: MemoryVault): MemoryVault {
  const copy = new MemoryVault();
  for (const path of vault.paths()) {
    const { text, lastModified } = vault.read(path)!;
    copy.write(path, text, lastModified);
  }
  return copy;
}

export interface VaultEditStep {
  /** 0 is the folder as first opened, before any edit. */
  step: number;
  /** The edits merged into this batch, in order. */
  operations: readonly string[];
  /** What the app holds after the batch, carried over from the step before. */
  manifest: VaultManifest;
  /** `walk`: the batch was handed to the incremental walk instead of applied in place. */
  outcome: 'opened' | 'applied' | 'unchanged' | 'walk';
  /** Now, for whatever dates itself; every file was written before it. */
  nowMs: number;
  /** The folder read from nothing, sharing no object with `manifest`. */
  fullManifest(): Promise<VaultManifest>;
}

export interface VaultEditOptions {
  seed: number;
  files: number;
  steps: number;
}

/** Follows `steps` random batches, calling `check` after each; its failure names the seed and the step. */
export async function followVaultEdits(
  { seed, files, steps }: VaultEditOptions,
  check: (step: VaultEditStep) => void | Promise<void>,
): Promise<void> {
  const random = seededRandom(seed);
  const vault = new MemoryVault();
  vault.reportsFileIds = true;
  let clockMs = START_MS;
  let lastSaveMs = START_MS;
  const now = () => {
    const roll = random.next();
    if (roll < 0.15) return lastSaveMs;
    if (roll < 0.3) return (lastSaveMs -= random.int(DAY_MS));
    clockMs += 1 + random.int(60_000);
    return (lastSaveMs = clockMs);
  };
  const context: EditContext = { random, vault, now };
  for (let at = 0; at < files; at += 1) {
    const kind = KINDS[at % KINDS.length];
    const text = conceptText(context, kind, `${random.pick(NAMES)} ${at}`);
    const savedAt = random.next() < 0.3 ? ARCHIVE_MS : START_MS - random.int(SEED_AGE_DAYS * DAY_MS);
    vault.write(freePath(context, kind), text, savedAt);
  }
  let snapshot: LocalVaultSnapshot = await buildLocalManifestWithEntries(vault.root());

  const checkStep = async (step: number, operations: string[], outcome: VaultEditStep['outcome']) => {
    const { manifest } = snapshot.build;
    const fullManifest = async () => (await buildLocalManifestWithEntries(copyOfDisk(vault).root())).build.manifest;
    try {
      await check({ step, operations, manifest, outcome, nowMs: clockMs + 1, fullManifest });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`seed ${seed}, step ${step} (${outcome}: ${operations.join(' + ') || 'open'}): ${message}`, { cause: error });
    }
  };

  await checkStep(0, [], 'opened');
  for (let step = 1; step <= steps; step += 1) {
    const operations: string[] = [];
    const reported = new Set<string>();
    const wanted = 1 + (random.next() < 0.5 ? 0 : random.int(MOST_EDITS_PER_BATCH));
    while (operations.length < wanted) {
      const operation = random.pick(VAULT_EDIT_OPERATIONS);
      const paths = OPERATIONS[operation](context);
      if (!paths) continue;
      operations.push(operation);
      for (const path of paths) reported.add(path);
    }
    const changes: MemoryPathChange[] = [...reported].map((path) => ({
      ...vault.change(path),
      path: eitherForm(random, path),
    }));
    const result = await applyVaultChanges(vault.root(), snapshot, changes);
    if (result.kind === 'applied') snapshot = result.snapshot;
    if (result.kind === 'rescan') snapshot = await rebuildLocalManifestIncremental(vault.root(), snapshot.entries, vault.stamps());
    await checkStep(step, operations, result.kind === 'rescan' ? 'walk' : result.kind);
    clockMs += random.int(DAY_MS);
  }
}
