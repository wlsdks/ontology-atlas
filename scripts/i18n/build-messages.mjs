/**
 * Composes `messages/<locale>/<Namespace>.json` into the Git-ignored composite
 * `messages/<locale>.json`; one file per namespace avoids merge conflicts. A feature that can leave
 * whole keeps its namespace in `src/features/<folder>/messages/<locale>/` instead. Modes: (none) write;
 * --check; --validate parts only (pre-commit has no composite); --watch; --adopt.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, watch, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NAMESPACE_FILE = /^[A-Za-z][A-Za-z0-9_-]*\.json$/;
const PART = /\/messages\/[^/]+\/[^/]+\.json$/;
const TOP_LEVEL_KEY = /^ {2}("(?:[^"\\]|\\.)+"): (.*)$/;

export class MessagesError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MessagesError';
  }
}

const codeUnitCompare = (left, right) => (left === right ? 0 : left < right ? -1 : 1);
const slashed = (file) => file.split(path.sep).join('/');
const normalizeLf = (text) => String(text).replace(/\r\n?/g, '\n');

export function messagesDir(root = ROOT) {
  return path.join(root, 'messages');
}

const featuresDir = (root) => path.join(root, 'src/features');

/** Every folder with one directory of namespace files per locale: `messages/`, then each feature's own. */
function partFolders(root) {
  const features = existsSync(featuresDir(root)) ? readdirSync(featuresDir(root)).sort(codeUnitCompare) : [];
  return [messagesDir(root), ...features.map((name) => path.join(featuresDir(root), name, 'messages')).filter((folder) => existsSync(folder))];
}

/** Where a namespace's file stands for `locale`; a namespace no folder has yet belongs in `messages/`. */
function partFile(root, locale, namespace) {
  const files = partFolders(root).map((folder) => path.join(folder, locale, `${namespace}.json`));
  return files.find((file) => existsSync(file)) ?? files[0];
}

/** Locales are the directories under `messages/`; each holds that locale's namespaces. */
export function listLocales(root = ROOT) {
  const directory = messagesDir(root);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => !name.startsWith('.') && statSync(path.join(directory, name)).isDirectory())
    .sort(codeUnitCompare);
}

function parseObject(text, label) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new MessagesError(`${label}: invalid JSON (${error.message})`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new MessagesError(`${label}: a namespace file must hold one JSON object`);
  }
  return value;
}

/** One locale's parts, sorted by namespace name, validated and LF-normalized. */
export function readLocaleParts(locale, root = ROOT) {
  const parts = new Map();
  for (const folder of partFolders(root)) {
    const directory = path.join(folder, locale);
    if (!existsSync(directory)) continue;
    for (const file of readdirSync(directory)) {
      if (file.startsWith('.')) continue;
      const label = slashed(path.relative(root, path.join(directory, file)));
      if (!NAMESPACE_FILE.test(file)) {
        throw new MessagesError(`${label}: a namespace file is named <Namespace>.json (letters, digits, _ or -)`);
      }
      const namespace = file.slice(0, -'.json'.length);
      if (parts.has(namespace)) throw new MessagesError(`namespace ${namespace} stands twice: ${parts.get(namespace).label} and ${label}`);
      const text = normalizeLf(readFileSync(path.join(directory, file), 'utf8'));
      parseObject(text, label);
      parts.set(namespace, { namespace, text, label });
    }
  }
  if (parts.size === 0) throw new MessagesError(`messages/${locale}/: no namespace files`);
  return [...parts.values()].sort((left, right) => codeUnitCompare(left.namespace, right.namespace));
}

/**
 * The composite is the parts' own text, indented one level under their key, so the
 * generated file keeps every hand-formatted line an author wrote.
 */
export function composeLocale(parts) {
  const body = parts.map(({ namespace, text }) => {
    const lines = text.trimEnd().split('\n');
    const indented = lines.map((line, index) => (index === 0 || line === '' ? line : `  ${line}`));
    return `  ${JSON.stringify(namespace)}: ${indented.join('\n')}`;
  });
  return `{\n${body.join(',\n')}\n}\n`;
}

/**
 * The inverse of `composeLocale` for a two-space catalogue: each top-level
 * namespace's exact text, dedented one level, in file order. Used by `--adopt` and
 * by the one-time split; the caller proves the result parses back to the same data.
 */
export function splitComposite(text, label = 'catalogue') {
  const lines = normalizeLf(text).trimEnd().split('\n');
  if (lines[0] !== '{' || lines.at(-1) !== '}') {
    throw new MessagesError(`${label}: expected a two-space formatted JSON object`);
  }
  const parts = [];
  let current = null;
  for (const line of lines.slice(1, -1)) {
    const match = TOP_LEVEL_KEY.exec(line);
    if (match) {
      if (current) parts.push(current);
      current = { namespace: JSON.parse(match[1]), lines: [match[2]] };
      continue;
    }
    if (!current) throw new MessagesError(`${label}: content before the first namespace`);
    if (line !== '' && !line.startsWith('  ')) throw new MessagesError(`${label}: line is not indented under a namespace`);
    current.lines.push(line.slice(2));
  }
  if (current) parts.push(current);
  const whole = parseObject(normalizeLf(text), label);
  const split = parts.map(({ namespace, lines: body }, index) => {
    const joined = body.join('\n');
    const partText = `${index < parts.length - 1 ? joined.replace(/,$/, '') : joined}\n`;
    const value = parseObject(partText, `${label} → ${namespace}`);
    if (JSON.stringify(value) !== JSON.stringify(whole[namespace])) {
      throw new MessagesError(`${label}: namespace ${namespace} did not split faithfully`);
    }
    return { namespace, text: partText };
  });
  if (split.length !== Object.keys(whole).length) {
    throw new MessagesError(`${label}: found ${split.length} namespaces, the object has ${Object.keys(whole).length}`);
  }
  return split;
}

export function composeAll(root = ROOT) {
  const locales = listLocales(root);
  if (locales.length === 0) throw new MessagesError('messages/: no locale directories');
  const byLocale = new Map(locales.map((locale) => [locale, readLocaleParts(locale, root)]));
  const problems = [];
  const all = new Set([...byLocale.values()].flatMap((parts) => parts.map((part) => part.namespace)));
  for (const namespace of [...all].sort(codeUnitCompare)) {
    const missing = locales.filter((locale) => !byLocale.get(locale).some((part) => part.namespace === namespace));
    if (missing.length > 0) {
      const { label } = [...byLocale.values()].flat().find((part) => part.namespace === namespace);
      const folder = label.slice(0, label.lastIndexOf('messages/'));
      problems.push(`namespace ${namespace} is missing from ${missing.map((locale) => `${folder}messages/${locale}/`).join(', ')}`);
    }
  }
  return {
    locales,
    problems,
    composites: new Map(locales.map((locale) => [locale, composeLocale(byLocale.get(locale))])),
  };
}

export function compositePath(locale, root = ROOT) {
  return path.join(messagesDir(root), `${locale}.json`);
}

/** Atomic and idempotent: an unchanged composite is not rewritten, so watchers stay quiet. */
function writeIfChanged(file, text) {
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return false;
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, text, 'utf8');
  renameSync(temp, file);
  return true;
}

const digest = (text) => createHash('sha256').update(text).digest('hex');
const statePath = (root) => path.join(messagesDir(root), '.composed.json');

function readState(root) {
  try {
    return JSON.parse(readFileSync(statePath(root), 'utf8'));
  } catch {
    return {};
  }
}

/**
 * A composite edited by hand: overwriting would lose the edit silently. If the parts have not
 * moved since the last compose, the edit is carried into the parts; if both moved, composition
 * stops.
 */
function carryHandEdit({ root, locale, onDisk, composed, recorded, log }) {
  const label = `messages/${locale}.json`;
  if (digest(composed) !== recorded) {
    throw new MessagesError(
      `${label} differs from its last composition and its parts changed too. Move the edit into messages/${locale}/<Namespace>.json and delete ${label}; while merging a pre-split branch, run pnpm messages:adopt instead.`,
    );
  }
  const edited = splitComposite(onDisk, `${label} (hand edit)`);
  const keep = new Set(edited.map((part) => part.namespace));
  for (const part of readLocaleParts(locale, root)) {
    if (!keep.has(part.namespace)) rmSync(partFile(root, locale, part.namespace));
  }
  for (const part of edited) {
    const file = partFile(root, locale, part.namespace);
    if (!existsSync(file) || normalizeLf(readFileSync(file, 'utf8')) !== part.text) {
      writeFileSync(file, part.text, 'utf8');
      log(`[messages] carried a hand edit of ${label} into ${slashed(path.relative(root, file))}`);
    }
  }
}

export function buildMessages({ root = ROOT, check = false, validate = false, log = () => {} } = {}) {
  let { locales, problems, composites } = composeAll(root);
  if (validate) return { locales, problems, stale: [], written: [] };
  const stale = [];
  const written = [];
  const state = readState(root);
  if (!check) {
    let carried = false;
    for (const locale of locales) {
      const file = compositePath(locale, root);
      const recorded = state[locale];
      if (!recorded || !existsSync(file)) continue;
      const onDisk = readFileSync(file, 'utf8');
      if (digest(onDisk) === recorded || onDisk === composites.get(locale)) continue;
      carryHandEdit({ root, locale, onDisk, composed: composites.get(locale), recorded, log });
      carried = true;
    }
    if (carried) ({ locales, problems, composites } = composeAll(root));
  }
  for (const locale of locales) {
    const file = compositePath(locale, root);
    const text = composites.get(locale);
    if (check) {
      if (!existsSync(file) || readFileSync(file, 'utf8') !== text) stale.push(`messages/${locale}.json`);
      continue;
    }
    if (writeIfChanged(file, text)) written.push(`messages/${locale}.json`);
    state[locale] = digest(text);
  }
  if (!check) writeIfChanged(statePath(root), `${JSON.stringify(state, null, 2)}\n`);
  if (written.length > 0) log(`[messages] composed ${written.join(', ')}`);
  return { locales, problems, stale, written };
}

const stampPath = (root) => path.join(messagesDir(root), '.composed-stamp.json');

/**
 * Name, size and modification time of every file a composition reads or writes, and of this
 * script. Equal stamps mean nothing a composition looks at has been touched since the last one.
 */
function inputStamp(root) {
  let newestMs = 0;
  const entry = (file) => {
    const stats = statSync(file, { bigint: true, throwIfNoEntry: false });
    if (!stats) return 'missing';
    newestMs = Math.max(newestMs, Number(stats.mtimeMs));
    return `${stats.size}:${stats.mtimeNs}`;
  };
  const stamp = { script: entry(fileURLToPath(import.meta.url)) };
  for (const locale of listLocales(root)) {
    stamp[`${locale}.json`] = entry(compositePath(locale, root));
    for (const folder of partFolders(root)) {
      const directory = path.join(folder, locale);
      if (!existsSync(directory)) continue;
      for (const file of readdirSync(directory).sort(codeUnitCompare)) stamp[path.relative(root, path.join(directory, file))] = entry(path.join(directory, file));
    }
  }
  return { text: JSON.stringify(stamp), newestMs };
}

/**
 * A file system may keep modification times in ticks of up to two seconds (FAT; some Linux
 * kernels in milliseconds), so a same-size edit in the tick a stamp was taken would keep the
 * stamp. As Git does for its index, a stamp is only kept when every input is older than that.
 */
const SETTLED_MS = 2_000;

/**
 * `buildMessages` unless every part, composite and this script is as the last composition left
 * it. Vitest starts the global setup once per project on every run, and a focused check starts
 * Vitest once per file; reading and composing every part each time costs about 55 ms, a stat of
 * each about 2 ms. A part edited, added or removed, a composite edited or deleted, or a stamp
 * that is missing or unreadable, takes the full path.
 */
export function composeIfStale({ root = ROOT, log = () => {}, now = Date.now() } = {}) {
  if (existsSync(stampPath(root)) && readFileSync(stampPath(root), 'utf8') === inputStamp(root).text) return 'current';
  buildMessages({ root, log });
  const after = inputStamp(root);
  if (after.newestMs < now - SETTLED_MS) {
    writeIfChanged(stampPath(root), after.text);
  } else {
    rmSync(stampPath(root), { force: true });
  }
  return 'composed';
}

/**
 * Vitest global setup (`vitest.config.ts`). Tests import the composite, and a part
 * edited since the last install or checkout would otherwise be tested stale.
 */
export function setup() {
  composeIfStale();
}

function gitText(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function gitShow(root, ref, file) {
  try {
    return gitText(root, ['show', `${ref}:${file}`]);
  } catch {
    return null;
  }
}

/**
 * Carries a branch's edits to the old single-file catalogue onto the split parts.
 *
 * After merging the split, Git reports `messages/<locale>.json` as modified on the
 * branch and deleted upstream. Per namespace: unchanged on the branch keeps the part;
 * changed only on the branch takes the branch's text; changed on both is merged with
 * `git merge-file`, and a true conflict is left in the part with markers.
 */
export function adoptBranchCatalogue({ root = ROOT, ours = 'HEAD', base, log = console.log } = {}) {
  const mergeBase = base ?? gitText(root, ['merge-base', ours, 'MERGE_HEAD']).trim();
  const conflicts = [];
  for (const locale of listLocales(root)) {
    const file = `messages/${locale}.json`;
    const ourText = gitShow(root, ours, file);
    const baseText = gitShow(root, mergeBase, file);
    if (ourText === null || baseText === null) continue;
    const ourParts = new Map(splitComposite(ourText, `${ours}:${file}`).map((part) => [part.namespace, part.text]));
    const baseParts = new Map(splitComposite(baseText, `${mergeBase}:${file}`).map((part) => [part.namespace, part.text]));
    for (const namespace of new Set([...ourParts.keys(), ...baseParts.keys()])) {
      const mine = ourParts.get(namespace);
      const old = baseParts.get(namespace);
      if (mine === old) continue;
      const part = partFile(root, locale, namespace);
      const theirs = existsSync(part) ? normalizeLf(readFileSync(part, 'utf8')) : undefined;
      if (theirs === old || theirs === mine) {
        if (mine === undefined) {
          rmSync(part, { force: true });
        } else {
          writeFileSync(part, mine, 'utf8');
        }
        log(`[messages] adopted ${locale}/${namespace} from ${ours}`);
        continue;
      }
      if (mine === undefined || old === undefined || theirs === undefined) {
        conflicts.push(`messages/${locale}/${namespace}.json (added or removed on one side, edited on the other)`);
        continue;
      }
      const scratch = path.join(path.dirname(part), `.${namespace}.adopt`);
      writeFileSync(`${scratch}.mine`, mine);
      writeFileSync(`${scratch}.base`, old);
      writeFileSync(part, theirs);
      try {
        // merge-file writes the result into its first path, the upstream part.
        execFileSync('git', ['merge-file', '-L', 'upstream', '-L', 'base', '-L', ours, part, `${scratch}.base`, `${scratch}.mine`], { cwd: root, stdio: 'pipe' });
      } catch {
        conflicts.push(`messages/${locale}/${namespace}.json (conflict markers written)`);
      } finally {
        rmSync(`${scratch}.mine`, { force: true });
        rmSync(`${scratch}.base`, { force: true });
      }
      log(`[messages] merged ${locale}/${namespace}`);
    }
    // The branch's composite is now carried by the parts; the next compose replaces it.
    rmSync(compositePath(locale, root), { force: true });
  }
  return conflicts;
}

export function watchMessages({ root = ROOT, log = console.log } = {}) {
  const rebuild = () => {
    try {
      const { problems } = buildMessages({ root, log });
      for (const problem of problems) log(`[messages] ${problem}`);
    } catch (error) {
      log(`[messages] ${error.message}`);
    }
  };
  rebuild();
  let timer = null;
  // Only parts (`<locale>/<Namespace>.json`); the composite's own write is ignored.
  for (const folder of [messagesDir(root), featuresDir(root)].filter((one) => existsSync(one))) {
    watch(folder, { recursive: true }, (_event, name) => {
      if (!name || !PART.test(slashed(path.join(folder, String(name))))) return;
      clearTimeout(timer);
      timer = setTimeout(rebuild, 50);
    });
  }
}

const USAGE = [
  'Usage: node scripts/i18n/build-messages.mjs [--check | --validate | --watch | --adopt [--base=<ref>]]',
  '',
  '  (none)      Compose messages/<locale>.json from messages/<locale>/<Namespace>.json and',
  '              src/features/<folder>/messages/<locale>/<Namespace>.json.',
  '  --check     Fail if a composite is missing or stale, or a namespace exists in one locale only.',
  '  --validate  Check the parts only (JSON objects, file names, namespace parity).',
  '  --watch     Compose, then recompose whenever a part changes.',
  '  --adopt     After merging the split into a branch that edited messages/<locale>.json,',
  '              carry those edits onto the parts (three-way per namespace).',
].join('\n');

function main(argv) {
  // `pnpm messages:build -- --check` passes the separator through; every script here ignores it.
  const flags = new Set(argv.filter((arg) => arg !== '--' && !arg.startsWith('--base=')));
  const base = argv.find((arg) => arg.startsWith('--base='))?.slice('--base='.length);
  if (flags.has('--help') || flags.has('-h')) {
    console.log(USAGE);
    return 0;
  }
  const known = new Set(['--check', '--validate', '--watch', '--adopt']);
  const unknown = [...flags].filter((flag) => !known.has(flag));
  if (unknown.length > 0 || flags.size > 1 || (base && !flags.has('--adopt'))) {
    console.error(`[messages] unexpected arguments: ${argv.join(' ')}\n${USAGE}`);
    return 2;
  }
  if (flags.has('--watch')) {
    watchMessages();
    return undefined;
  }
  if (flags.has('--adopt')) {
    const conflicts = adoptBranchCatalogue({ base });
    buildMessages({ log: console.log });
    console.log('[messages] now run: git rm --cached --ignore-unmatch messages/*.json, then stage messages/<locale>/');
    if (conflicts.length > 0) {
      console.error(`[messages] resolve by hand:\n  ${conflicts.join('\n  ')}`);
      return 1;
    }
    return 0;
  }
  const check = flags.has('--check');
  const validate = flags.has('--validate');
  const { locales, problems, stale } = buildMessages({ check, validate, log: console.log });
  for (const problem of problems) console.error(`[messages] ${problem}`);
  if (stale.length > 0) {
    console.error(`[messages] stale or missing composite: ${stale.join(', ')}. Run pnpm messages:build.`);
  }
  if (problems.length > 0 || stale.length > 0) return 1;
  if (check || validate) console.log(`[messages] ${locales.length} locales, parts ${check ? 'and composites ' : ''}agree ✓`);
  return 0;
}

// By the real path: the commit hook runs a copy in the temporary folder, which macOS reaches through a link.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  try {
    const code = main(process.argv.slice(2));
    if (code !== undefined) process.exitCode = code;
  } catch (error) {
    if (!(error instanceof MessagesError)) throw error;
    console.error(`[messages] ${error.message}`);
    process.exitCode = 1;
  }
}
