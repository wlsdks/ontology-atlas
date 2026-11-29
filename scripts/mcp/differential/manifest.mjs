// The committed facts the harness checks the corpus against, under `tests/differential/`:
//   manifest.json             each family's tools and "equal except" rules;
//   equal-except-ceiling.json the most those rules may hold (a list that may only shrink);
//   declared-changes.json     the differences from the goldens the specification declares.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { entryKey } from './declared-entries.mjs';

const DIFFERENTIAL_DIRECTORY = ['tests', 'differential'];
export const DEFAULT_BASE_REF = 'origin/main';
const DECLARED_CHANGES = 'declared-changes.json';

function filePath(repoRoot, name) {
  return path.join(repoRoot, ...DIFFERENTIAL_DIRECTORY, name);
}

function readJson(repoRoot, name) {
  return JSON.parse(readFileSync(filePath(repoRoot, name), 'utf8'));
}

export function loadManifest(repoRoot) {
  return readJson(repoRoot, 'manifest.json');
}

/** What a file system may do that the macOS volume the goldens were recorded on does not (`fileSystemTraits`). */
export const FILE_SYSTEMS = Object.freeze([
  'case-sensitive',
  'normalization-sensitive',
  '255-byte-names',
  'names-refuse-control-characters',
  'names-refuse-backslash',
  'no-permission-bits',
]);

/**
 * The differences from the goldens the specification declares. An entry with a `platform`
 * (`process.platform`, such as `win32`) is a difference only there, and one with a `fileSystem`
 * only where the run's folder has that trait (`fileSystem`, from `fileSystemTraits`); elsewhere
 * neither is looked for, unless `everyPlatform` asks for the whole list.
 *
 * A `fileSystem` entry is not a change of the server: the goldens hold what macOS's file system
 * did with a name (`CAPABILITIES/NORMAL` opened `capabilities/normal`, a decomposed `Éclair` the
 * composed one, a 360-byte name was a name), and another system answers otherwise, as the script
 * server did there. So it names a `reason` and no row of the specification's table.
 *
 * An entry with `unlessFileSystem` is a change of the server like any other, with its row, that
 * only a file system without that trait can show: a slug with a backslash is a file on macOS and
 * no name on Windows, so the row about such a file is looked for only where names hold a backslash.
 */
export function loadDeclaredChanges(repoRoot, { everyPlatform = false, fileSystem = new Set() } = {}) {
  const entries = existsSync(filePath(repoRoot, DECLARED_CHANGES)) ? (readJson(repoRoot, DECLARED_CHANGES).differences ?? []) : [];
  if (everyPlatform) return entries;
  return entries.filter((entry) =>
    (entry.platform === undefined || entry.platform === process.platform) &&
    (entry.fileSystem === undefined || fileSystem.has(entry.fileSystem)) &&
    (entry.unlessFileSystem === undefined || !fileSystem.has(entry.unlessFileSystem)));
}

/**
 * What a file system cannot hold, so a run there leaves it out (`leftOut` in declared-changes.json):
 * an entry with a `path` is one setup step of the case (the step's `path` as the corpus writes it),
 * one without is the whole case. Each names the `fileSystem` trait that refuses it and a `reason`,
 * and applies only where the run's folder has that trait.
 * @returns {{ case: string, path?: string, fileSystem: string, reason: string }[]}
 */
export function loadLeftOut(repoRoot, { everyPlatform = false, fileSystem = new Set() } = {}) {
  const entries = existsSync(filePath(repoRoot, DECLARED_CHANGES)) ? (readJson(repoRoot, DECLARED_CHANGES).leftOut ?? []) : [];
  return everyPlatform ? entries : entries.filter((entry) => fileSystem.has(entry.fileSystem));
}

/**
 * What a run leaves out of one case (`family/name`) from the entries that apply to its folder: the
 * whole case (`skip`, the entry that skips it) or the `path` of each setup step.
 */
export function leftOutFor(caseName, entries) {
  const own = entries.filter((entry) => entry.case === caseName);
  return { skip: own.find((entry) => entry.path === undefined) ?? null, steps: own.flatMap((entry) => (entry.path === undefined ? [] : [entry.path])) };
}

/** Why each left-out entry is not allowed: one that names no known trait or no reason. */
export function leftOutProblems(entries) {
  const problems = [];
  for (const entry of entries) {
    const key = `${entry.case}${entry.path === undefined ? '' : ` ${JSON.stringify(entry.path)}`}`;
    if (typeof entry.case !== 'string' || !entry.case.includes('/')) problems.push(`${DECLARED_CHANGES}: left-out ${key} names no family/case`);
    if (!FILE_SYSTEMS.includes(entry.fileSystem)) {
      problems.push(`${DECLARED_CHANGES}: left-out ${key} names file system "${entry.fileSystem}"; a case is left out only where a probe finds a trait (${FILE_SYSTEMS.join(', ')})`);
    }
    if (typeof entry.reason !== 'string' || entry.reason === '') problems.push(`${DECLARED_CHANGES}: left-out ${key} names no reason`);
    if (entry.path !== undefined && typeof entry.path !== 'string') problems.push(`${DECLARED_CHANGES}: left-out ${key} has a path that is not a string`);
  }
  return problems;
}

export function exceptRulesByFamily(repoRoot) {
  const manifest = loadManifest(repoRoot);
  return Object.fromEntries(
    Object.entries(manifest.families).map(([family, entry]) => [family, entry.equalExcept ?? []]),
  );
}

function ruleKey(rule) {
  return `${rule.tool ?? '(no tool)'}:${rule.path}`;
}

/** Why a rule is not allowed, or null. A rule names one tool and one field, never a whole answer. */
function problemWithRule(rule, family, tools) {
  const key = ruleKey(rule);
  if (typeof rule.tool !== 'string' || rule.tool === '') return `family ${family}: rule "${key}" names no tool`;
  if (!tools.includes(rule.tool)) return `family ${family}: rule "${key}" names a tool the family does not own`;
  if (typeof rule.path !== 'string' || !rule.path.startsWith('result.')) {
    return `family ${family}: rule "${key}" must be a path inside result (the envelope and an error are never excepted)`;
  }
  const segments = rule.path.match(/[^.[\]]+|\[\]/g) ?? [];
  if (['result.content', 'result.structuredContent', 'result.isError'].includes(rule.path) || segments.at(-1) === '*' || segments.length < 3) {
    return `family ${family}: rule "${key}" covers a whole result; name the field`;
  }
  return null;
}

function surfaceToolNames(repoRoot) {
  const surface = JSON.parse(readFileSync(path.join(repoRoot, 'docs', '.generated', 'mcp-surface.json'), 'utf8'));
  return surface.mcp.tools.map((tool) => tool.name);
}

function fileAtRef(repoRoot, ref, name) {
  try {
    const text = execFileSync(
      'git',
      ['show', `${ref}:${DIFFERENTIAL_DIRECTORY.join('/')}/${name}`],
      { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function refExists(repoRoot, ref) {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: repoRoot, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** The numbers of the rows of the specification's table of declared changes. */
function specificationRows(repoRoot) {
  const text = readFileSync(path.join(repoRoot, 'docs', 'specs', '2026-11-27-mcp-server-in-rust.md'), 'utf8');
  const start = text.indexOf('### Declared behaviour changes');
  const end = text.indexOf('### What equal means');
  const rows = new Set();
  for (const line of text.slice(start, end === -1 ? undefined : end).split('\n')) {
    const match = /^\| (\d+) \|/.exec(line);
    if (match) rows.add(Number(match[1]));
  }
  return rows;
}

/**
 * Problems with the manifest itself, each a sentence; empty when it holds. Against `baseRef` (the
 * branch this one merges into) the ceiling may not have grown. A base that does not exist here (a
 * shallow clone) is said so and not an error.
 */
export function checkManifest(repoRoot, { baseRef } = {}) {
  const problems = [];
  const manifest = loadManifest(repoRoot);
  const ceiling = readJson(repoRoot, 'equal-except-ceiling.json');
  const owners = new Map();
  for (const [family, entry] of Object.entries(manifest.families)) {
    for (const tool of entry.tools) {
      if (owners.has(tool)) problems.push(`tool ${tool} is in both ${owners.get(tool)} and ${family}`);
      owners.set(tool, family);
    }
    const allowed = new Set((ceiling.families[family] ?? []).map(ruleKey));
    for (const rule of entry.equalExcept ?? []) {
      const invalid = problemWithRule(rule, family, entry.tools);
      if (invalid) problems.push(invalid);
      if (!allowed.has(ruleKey(rule))) {
        problems.push(`family ${family}: equal-except "${ruleKey(rule)}" is not in the ceiling; the list may only shrink`);
      }
    }
  }
  for (const [family, rules] of Object.entries(ceiling.families)) {
    for (const rule of rules) {
      const invalid = problemWithRule(rule, family, manifest.families[family]?.tools ?? []);
      if (invalid) problems.push(`ceiling: ${invalid}`);
    }
  }
  const specRows = specificationRows(repoRoot);
  for (const entry of loadDeclaredChanges(repoRoot, { everyPlatform: true })) {
    if (entry.unlessFileSystem !== undefined && (!FILE_SYSTEMS.includes(entry.unlessFileSystem) || entry.fileSystem !== undefined)) {
      problems.push(`${DECLARED_CHANGES}: ${entryKey(entry)} names unless-file-system "${entry.unlessFileSystem}"; it must be one known trait (${FILE_SYSTEMS.join(', ')}) and the entry no fileSystem`);
    }
    if (entry.fileSystem !== undefined) {
      if (!FILE_SYSTEMS.includes(entry.fileSystem)) {
        problems.push(`${DECLARED_CHANGES}: ${entryKey(entry)} names file system "${entry.fileSystem}"; known: ${FILE_SYSTEMS.join(', ')}`);
      } else if (entry.change !== undefined || typeof entry.reason !== 'string' || entry.reason === '') {
        problems.push(`${DECLARED_CHANGES}: ${entryKey(entry)} is a file-system difference, so it names a reason and no row of the specification's table`);
      }
      continue;
    }
    if (!Number.isInteger(entry.change) || typeof entry.reason !== 'string' || entry.reason === '') {
      problems.push(`${DECLARED_CHANGES}: ${entryKey(entry)} names no row of the specification's table (change) or no reason`);
    } else if (!specRows.has(entry.change)) {
      problems.push(`${DECLARED_CHANGES}: ${entryKey(entry)} names row ${entry.change}, which the specification's table does not have`);
    }
  }
  problems.push(...leftOutProblems(loadLeftOut(repoRoot, { everyPlatform: true })));
  const surface = surfaceToolNames(repoRoot);
  for (const tool of surface) {
    if (!owners.has(tool)) problems.push(`tool ${tool} belongs to no family in the manifest`);
  }
  for (const tool of owners.keys()) {
    if (!surface.includes(tool)) problems.push(`manifest names tool ${tool}, which the surface does not`);
  }
  if (baseRef) {
    if (!refExists(repoRoot, baseRef)) {
      console.warn(`manifest: ${baseRef} is not here, so growth of the ceiling was not checked`);
    } else {
      const before = fileAtRef(repoRoot, baseRef, 'equal-except-ceiling.json');
      if (before) {
        for (const [family, rules] of Object.entries(ceiling.families)) {
          const was = new Set((before.families[family] ?? []).map(ruleKey));
          for (const rule of rules) {
            if (!was.has(ruleKey(rule))) problems.push(`ceiling grew in ${family}: "${ruleKey(rule)}" is new against ${baseRef}`);
          }
        }
      }
    }
  }
  return problems;
}
