// Reads the corpus: `tests/differential/corpus/<family>/<case>.jsonl`. The first line of a file is
// the case header, every following line is one step (a JSON-RPC request, a notification, a raw
// line, or a `$` directive); lines beginning with `#` are comments for the reader.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const HEADER_DEFAULTS = Object.freeze({
  vault: 'storefront',
  protocol: '2025-06-18',
  capabilities: {},
  handshake: true,
  env: {},
  elicit: 'none',
  cwd: 'case',
  mustNotExist: [],
});

function corpusDirectory(repoRoot) {
  return path.join(repoRoot, 'tests', 'differential', 'corpus');
}

function parseCaseFile(text, file) {
  const lines = text.split('\n').filter((line) => line.trim() !== '' && !line.startsWith('#'));
  if (lines.length === 0) throw new Error(`${file}: empty case`);
  const header = { ...HEADER_DEFAULTS, ...JSON.parse(lines[0]) };
  if (typeof header.case !== 'string') throw new Error(`${file}: the first line needs a "case" name`);
  const steps = lines.slice(1).map((line, index) => {
    try {
      return JSON.parse(line);
    } catch (error) {
      throw new Error(`${file}: line ${index + 2} is not JSON (${error.message})`);
    }
  });
  return { header, steps };
}

/** @returns {{ family: string, name: string, file: string, header: object, steps: object[] }[]} */
export function loadCorpus(repoRoot, { family, caseName, directory } = {}) {
  const root = directory ? path.resolve(directory) : corpusDirectory(repoRoot);
  if (!existsSync(root)) return [];
  const cases = [];
  for (const familyName of readdirSync(root).sort()) {
    if (family && familyName !== family) continue;
    const dir = path.join(root, familyName);
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.jsonl')).sort()) {
      const full = path.join(dir, file);
      const { header, steps } = parseCaseFile(readFileSync(full, 'utf8'), full);
      if (caseName && header.case !== caseName) continue;
      cases.push({ family: familyName, name: header.case, file: full, header, steps });
    }
  }
  return cases;
}

export function requestCount(caseDef) {
  return caseDef.steps.filter((step) => step.id !== undefined || step.raw !== undefined).length;
}

/**
 * The cases of shard `index` of `count` (`--shard=2/3`), dealt round-robin so every shard gets a part
 * of each family and the slow families spread. Together the shards hold every case exactly once.
 */
export function shardCases(cases, shard) {
  const match = /^([1-9][0-9]*)\/([1-9][0-9]*)$/.exec(shard ?? '');
  if (!match || Number(match[1]) > Number(match[2])) throw new Error(`--shard must be <index>/<count>, such as 1/2, not "${shard}"`);
  const index = Number(match[1]) - 1;
  const count = Number(match[2]);
  return cases.filter((_, at) => at % count === index);
}

/** Setup steps that plant a file-system shape: a link, a mode, a name, a line ending, a time. */
const FILE_SYSTEM_STEPS = new Set(['symlink', 'chmod', 'mkdir', 'write-file', 'touch', 'remove']);
/** Vault fixtures built of hostile names, links, bytes and case spellings. */
const FILE_SYSTEM_VAULTS = new Set(['edge-hostile', 'edge-names', 'edge-bytes', 'hostile-git', 'loose-names', 'sources-folder-link']);

/**
 * A path a system reads its own way: a `..` segment, a leading `/` or `\` (`/etc/hosts` is not
 * absolute on Windows), a drive prefix, or a backslash (a separator on Windows, a letter elsewhere).
 */
const SYSTEM_DEPENDENT_PATH = /(?:^|[/\\])\.\.(?:[/\\]|$)|^[/\\]|^[A-Za-z]:|\\/;

/** Whether a request sends a string argument shaped like such a path, at any depth. */
function sendsSystemDependentPath(value) {
  if (typeof value === 'string') return SYSTEM_DEPENDENT_PATH.test(value);
  if (Array.isArray(value)) return value.some(sendsSystemDependentPath);
  if (value && typeof value === 'object') return Object.values(value).some(sendsSystemDependentPath);
  return false;
}

/**
 * The cases that touch what differs between file systems (paths, links, line endings, case and
 * locks), for a system that runs only those (`--file-system-only`, the Windows job): every case a
 * file-system or platform entry names, every case that plants a file-system shape or runs on a
 * vault of them, every case whose requests send a path a system reads its own way, and every write.
 * @param {{ family: string, name: string, header: object, steps: object[] }[]} cases
 * @param {Set<string>} named `family/case` of every case a known difference names
 */
export function fileSystemCases(cases, named) {
  return cases.filter((c) =>
    named.has(`${c.family}/${c.name}`) ||
    c.family === 'writes' ||
    FILE_SYSTEM_VAULTS.has(c.header.vault) ||
    c.steps.some((step) => FILE_SYSTEM_STEPS.has(step.$) || sendsSystemDependentPath(step.params?.arguments)));
}
