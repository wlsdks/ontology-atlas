/**
 * What a machine can settle in a conflicted merge: generated files by their generator, JSON objects
 * key by key, and other text by mergiraf (GPL-3.0, never bundled: an external program on PATH or `ATLAS_MERGIRAF`) when its answer
 * holds no conflict and keeps every line of both sides. Anything else stays as Git left it.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { splitNul } from './git.mjs';
import { keepsBoth } from './keep-check.mjs';

const TOOL_LIMIT_MS = 10_000;
const CONFLICT_MARK = /^(?:<{7}|>{7}) /m;

/** `script`, with its arguments, runs once no other file is in conflict; `by` is left to the person, after the same wait. */
const GENERATED = [
  { matches: /^messages\/[a-z]{2}\.json$/, script: 'scripts/i18n/build-messages.mjs' },
  { matches: /^src\/(?:shared\/contract\/[\w-]+|features\/[\w-]+\/contract)\.ts$/, script: 'scripts/catalogue/check.mjs --write-only' },
  { matches: /^src\/app\/(?:app-)?route-tree\.gen\.ts$/, by: 'pnpm build:app' },
  { matches: /^(?:NOTICE\.md|public\/third-party-licenses\.txt)$/, by: 'pnpm notice:build' },
  { matches: /^docs\/\.generated\/crates-and-routes\.md$/, by: 'ATLAS_WRITE_REGISTER=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-rules --test family_boundary the_register' },
  { matches: /(?:^|\/)pnpm-lock\.yaml$/, by: 'pnpm install --lockfile-only' },
  { matches: /(?:^|\/)Cargo\.lock$/, by: 'git checkout --theirs on it, then cargo metadata' },
];

export const generatorOf = (file) => GENERATED.find(({ matches }) => matches.test(file));

/** Paths Git holds in conflict, each with its object id per stage: 1 base, 2 ours, 3 theirs. */
function parseStages(records) {
  const files = new Map();
  for (const record of splitNul(records)) {
    const [, mode, oid, stage, file] = /^(\d+) (\w+) ([123])\t([\s\S]*)$/.exec(record) ?? [];
    if (file) files.set(file, { ...files.get(file), [stage]: oid, plain: (files.get(file)?.plain ?? true) && mode.startsWith('100') });
  }
  return files;
}

export function findMergiraf(env = process.env) {
  const command = env.ATLAS_MERGIRAF || 'mergiraf';
  return spawnSync(command, ['--version'], { encoding: 'utf8' }).status === 0 ? command : null;
}

function runMergiraf(tool, file, texts) {
  const folder = mkdtempSync(path.join(tmpdir(), 'atlas-conflict-'));
  try {
    const inputs = ['base', 'ours', 'theirs'].map((name) => {
      const at = path.join(folder, name);
      writeFileSync(at, texts[name]);
      return at;
    });
    const output = path.join(folder, 'merged');
    const ran = spawnSync(tool, ['merge', ...inputs, '-p', file, '-o', output], { timeout: TOOL_LIMIT_MS, encoding: 'utf8' });
    if (ran.error?.code === 'ETIMEDOUT') return { why: `mergiraf took over ${TOOL_LIMIT_MS / 1000} s` };
    if (ran.status !== 0) return { why: 'mergiraf left a conflict' };
    return { text: readFileSync(output, 'utf8') };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const written = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** The keys both sides leave of `base` with those each adds; `undefined` when they disagree on one. */
function mergeKeys(base, ours, theirs) {
  const order = Object.keys(ours);
  let at = 0;
  for (const key of Object.keys(theirs)) {
    if (!Object.hasOwn(ours, key)) order.splice(at, 0, key);
    at = order.indexOf(key) + 1;
  }
  const merged = {};
  for (const key of order) {
    const [was, mine, other] = [base, ours, theirs].map((side) => (Object.hasOwn(side, key) ? side[key] : undefined));
    const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
    let kept;
    if (same(mine, other) || same(other, was)) kept = mine;
    else if (same(mine, was)) kept = other;
    else {
      kept = [was, mine, other].every(isObject) ? mergeKeys(was, mine, other) : undefined;
      if (kept === undefined) return undefined;
    }
    if (kept !== undefined) merged[key] = kept;
  }
  return merged;
}

/** Only for objects laid out as `JSON.stringify` does, so nothing but the keys can change. */
function mergeJson(texts) {
  try {
    const sides = texts.map((text) => JSON.parse(text));
    if (!sides.every((side, at) => isObject(side) && written(side) === texts[at])) return null;
    const merged = mergeKeys(...sides);
    return merged === undefined ? null : written(merged);
  } catch {
    return null;
  }
}

/** A conflict-free text that keeps both sides, or why there is none. */
export function settleText(git, { file, stages, tool, recorded = null }) {
  if (!stages[2] || !stages[3]) return { why: 'one side deleted it' };
  if (!stages[1]) return { why: 'both sides added it' };
  const [base, ours, theirs] = stages.plain ? git.blobs([stages[1], stages[2], stages[3]]) : [null, null, null];
  if (base === null || ours === null || theirs === null) return { why: 'not a text file' };
  const keeps = (result) => !CONFLICT_MARK.test(result) && keepsBoth({ base, ours, theirs, result });
  if (recorded !== null && keeps(recorded)) return { text: recorded, by: 'your recorded resolution' };
  const json = file.endsWith('.json') ? mergeJson([base, ours, theirs]) : null;
  if (json !== null && keeps(json)) return { text: json, by: 'its keys' };
  if (!tool) return { why: 'no mergiraf to try it' };
  const answer = runMergiraf(tool, file, { base, ours, theirs });
  if (answer.why) return answer;
  return keeps(answer.text) ? { text: answer.text, by: 'mergiraf' } : { why: 'the mergiraf answer dropped a line' };
}

/** `git merge-tree` of both commits: its tree, the stages of each conflicted file, and Git's notes on the rest. */
function trialMerge(git, ours, theirs) {
  const merged = git.run(['-c', 'merge.conflictstyle=zdiff3', 'merge-tree', '--write-tree', '--messages', '-z', ours, theirs]);
  if (merged.status !== 0 && merged.status !== 1) throw new Error(`git merge-tree failed: ${merged.stderr.trim()}`);
  const end = merged.stdout.indexOf('\0\0');
  const [tree, ...records] = splitNul(end < 0 ? merged.stdout : merged.stdout.slice(0, end));
  const notes = new Map();
  for (const text of splitNul(end < 0 ? '' : merged.stdout.slice(end + 2))) {
    const kind = /^CONFLICT \(([^)]+)\): ([\s\S]*?)\n?$/.exec(text);
    if (!kind || /^(?:contents?|add\/add)$/.test(kind[1])) continue;
    for (const record of records) {
      const file = record.slice(record.indexOf('\t') + 1);
      if (text.includes(file)) notes.set(file, `${kind[1]}: ${kind[2]}`);
    }
  }
  return { tree, stages: merged.status === 0 ? new Map() : parseStages(records.join('\0')), notes };
}

/** Every conflicted file of merging `theirs` into `ours`, as `settled`, `generated` or `left`; changes nothing. */
export function planMerge(git, { ours, theirs, tool }) {
  const { tree, stages, notes } = trialMerge(git, ours, theirs);
  const marked = git.blobs([...stages.keys()].map((file) => `${tree}:${file}`));
  const files = [...stages].map(([file, held], index) => {
    const row = { file, stages: held, marked: marked[index], note: notes.get(file) };
    if (generatorOf(file)) return { ...row, state: 'generated' };
    const answer = settleText(git, { file, stages: held, tool });
    return { ...row, ...answer, state: answer.text === undefined ? 'left' : 'settled' };
  });
  return { tree, files };
}
