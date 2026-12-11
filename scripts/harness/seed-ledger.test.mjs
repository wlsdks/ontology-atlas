import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DAY_MS,
  DEFAULT_FIXTURE,
  defaultAppData,
  parseArgs,
  repoKey,
  seedLedger,
  shiftFor,
  shiftMoments,
  storeFiles,
} from './seed-ledger.mjs';

const SCRIPT = fileURLToPath(new URL('./seed-ledger.mjs', import.meta.url));
const DAY_ZERO = Date.UTC(2026, 0, 5);

/** A small ledger in the contract's shape: one session, one check, one kept change not yet judged. */
const GOLDEN = {
  schema: 1,
  sessions: [
    {
      idHash: 'a'.repeat(64),
      session8: '0123abcd',
      subagent: false,
      size: 4096,
      changedAtMs: DAY_ZERO + 3 * 3_600_000,
      startedAtMs: DAY_ZERO + 2 * 3_600_000,
      dayAtMs: DAY_ZERO,
      turns: 12,
      largest: [{ kind: 'longCall', name: 'Bash', atMs: DAY_ZERO + 2.5 * 3_600_000, figure: 240 }],
      gone: false,
    },
  ],
  checks: [{ atMs: DAY_ZERO + 4 * 3_600_000, filesRead: 1 }],
  keeps: [
    {
      keepId: 'k1',
      atMs: DAY_ZERO + 5 * 3_600_000,
      kind: 'longCall',
      judgment: null,
      undoneAtMs: null,
    },
  ],
};
const LATEST = DAY_ZERO + 5 * 3_600_000;

function scratch() {
  return mkdtempSync(join(tmpdir(), 'seed-ledger-'));
}

test('every atMs and *AtMs number moves by whole days, and nothing else changes', () => {
  const now = LATEST + 30 * DAY_MS + 7 * 3_600_000;
  const shiftMs = shiftFor(GOLDEN, now);
  assert.equal(shiftMs, 30 * DAY_MS);
  const shifted = shiftMoments(GOLDEN, shiftMs);
  assert.equal(shifted.sessions[0].dayAtMs, DAY_ZERO + 30 * DAY_MS);
  assert.equal(shifted.sessions[0].dayAtMs % DAY_MS, 0);
  assert.equal(shifted.sessions[0].largest[0].atMs, GOLDEN.sessions[0].largest[0].atMs + shiftMs);
  assert.equal(shifted.checks[0].atMs, GOLDEN.checks[0].atMs + shiftMs);
  assert.equal(shifted.keeps[0].atMs, LATEST + shiftMs);
  assert.equal(shifted.keeps[0].undoneAtMs, null);
  assert.equal(shifted.sessions[0].size, 4096);
  assert.equal(shifted.sessions[0].largest[0].figure, 240);
  assert.equal(shifted.schema, 1);
  assert.ok(LATEST + shiftMs <= now && now - (LATEST + shiftMs) < DAY_MS);
});

test('a fixture with no moment is refused rather than written unshifted', () => {
  assert.throws(() => shiftFor({ schema: 1, sessions: [] }, Date.now()), /no atMs/);
});

test('a ledger is written as ledger.json; a fixture keyed by file names writes those files', () => {
  assert.deepEqual(Object.keys(storeFiles(GOLDEN)), ['ledger.json']);
  assert.deepEqual(Object.keys(storeFiles({ 'ledger.json': GOLDEN, 'findings.json': {} })), ['ledger.json', 'findings.json']);
});

test('the store folder is the SHA-256 of the real path, so a link to the repository lands in the same place', () => {
  const root = scratch();
  try {
    const repo = join(root, 'repo');
    mkdirSync(repo);
    symlinkSync(repo, join(root, 'link'));
    const fixture = join(root, 'four-weeks.json');
    writeFileSync(fixture, JSON.stringify(GOLDEN));
    const appData = join(root, 'app-data');
    const result = seedLedger({ repo: join(root, 'link'), fixture, appData, now: LATEST + DAY_MS, replace: false });
    const realRepo = result.realRepo;
    assert.equal(result.store, join(appData, 'harness-improve', repoKey(realRepo)));
    assert.match(repoKey(realRepo), /^[0-9a-f]{64}$/);
    const written = JSON.parse(readFileSync(join(result.store, 'ledger.json'), 'utf8'));
    assert.equal(written.keeps[0].atMs, LATEST + DAY_MS);
    assert.equal(statSync(result.store).mode & 0o777, 0o700);
    assert.equal(statSync(join(result.store, 'ledger.json')).mode & 0o777, 0o600);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('an existing history is kept unless --replace is given', () => {
  const root = scratch();
  try {
    const repo = join(root, 'repo');
    mkdirSync(repo);
    const fixture = join(root, 'four-weeks.json');
    writeFileSync(fixture, JSON.stringify(GOLDEN));
    const appData = join(root, 'app-data');
    const options = { repo, fixture, appData, now: LATEST + DAY_MS, replace: false };
    seedLedger(options);
    assert.throws(() => seedLedger(options), /--replace/);
    assert.doesNotThrow(() => seedLedger({ ...options, replace: true }));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the command line needs a repository and refuses unknown options', () => {
  assert.throws(() => parseArgs([]), /--repo is required/);
  assert.throws(() => parseArgs(['--repo=.', '--colour']), /unknown option/);
  assert.throws(() => parseArgs(['--repo=.', '--now=soon']), /--now/);
  assert.deepEqual(parseArgs(['--', '--repo=/r', '--now=5', '--replace']), {
    repo: '/r',
    fixture: DEFAULT_FIXTURE,
    appData: '',
    now: 5,
    replace: true,
  });
  assert.equal(defaultAppData('/Users/someone'), '/Users/someone/Library/Application Support/dev.jinan.ontology-atlas');
});

test('the script run from the shell writes the store and names where', () => {
  const root = scratch();
  try {
    const repo = join(root, 'repo');
    mkdirSync(repo);
    const fixture = join(root, 'four-weeks.json');
    writeFileSync(fixture, JSON.stringify(GOLDEN));
    const appData = join(root, 'app-data');
    const out = execFileSync(process.execPath, [SCRIPT, `--repo=${repo}`, `--fixture=${fixture}`, `--app-data=${appData}`], {
      encoding: 'utf8',
    });
    assert.match(out, /Seeded ledger\.json/);
    assert.match(out, /harness-improve\/[0-9a-f]{64}/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
