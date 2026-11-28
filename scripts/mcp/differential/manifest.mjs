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
const FILE_SYSTEMS = Object.freeze(['case-sensitive', 'normalization-sensitive', '255-byte-names']);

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
 */
export function loadDeclaredChanges(repoRoot, { everyPlatform = false, fileSystem = new Set() } = {}) {
  const entries = existsSync(filePath(repoRoot, DECLARED_CHANGES)) ? (readJson(repoRoot, DECLARED_CHANGES).differences ?? []) : [];
  if (everyPlatform) return entries;
  return entries.filter((entry) =>
    (entry.platform === undefined || entry.platform === process.platform) &&
    (entry.fileSystem === undefined || fileSystem.has(entry.fileSystem)));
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
