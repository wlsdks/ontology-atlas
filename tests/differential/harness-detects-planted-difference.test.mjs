// A harness that cannot see a difference proves nothing. Each case here runs the real harness on one
// corpus case against its golden, with the Rust server behind a proxy that plants exactly one
// difference (`support/planted-difference-server.mjs`), then asserts that the harness exits 1 and
// names the case and the place of the difference. A control run with nothing planted must exit 0,
// so a harness that fails everything does not pass either. The Rust program must be built with the
// `differential-inputs` feature (`RUST_BUILD_COMMAND`); without it these tests fail and say so.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { compareRuns } from '../../scripts/mcp/differential/compare-runs.mjs';
import { describeWholeAnswerEntries, entryExcuses, judgeResults } from '../../scripts/mcp/differential/declared-entries.mjs';
import { resolveServer } from '../../scripts/mcp/differential/servers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const harness = path.join(repoRoot, 'scripts', 'mcp', 'differential', 'differential.mjs');
const planter = path.join(here, 'support', 'planted-difference-server.mjs');

const workRoot = mkdtempSync(path.join(os.tmpdir(), 'oatlas-planted-'));
test.after(() => rmSync(workRoot, { recursive: true, force: true }));

/** The program is named to the planter, whose environment the harness empties, `ATLAS_MCP_RUST` with it. */
const plantedServer = (planted) =>
  `cmd:${process.execPath} ${planter} "--program=${resolveServer('rust', { repoRoot }).command}" ${Object.entries(planted).map(([k, v]) => `--${k}=${v}`).join(' ')}`;

function runHarness({ family, caseName, planted, corpusDir }) {
  const server = planted ? plantedServer(planted) : 'rust';
  const result = spawnSync(
    process.execPath,
    [
      harness,
      `--family=${family}`,
      ...(caseName ? [`--case=${caseName}`] : []),
      `--a=${server}`,
      '--base-ref=',
      `--work-dir=${workRoot}`,
      ...(corpusDir ? [`--corpus-dir=${corpusDir}`] : []),
    ],
    { encoding: 'utf8', cwd: repoRoot, timeout: 120_000 },
  );
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

/** `writes/add-concepts-single` with a one-and-a-half-second wait for its first answer, beside its golden. */
function corpusWithShortWait() {
  const directory = path.join(workRoot, 'short-wait-corpus', 'writes');
  mkdirSync(directory, { recursive: true });
  const original = readFileSync(path.join(repoRoot, 'tests', 'differential', 'corpus', 'writes', 'add-concepts-single.jsonl'), 'utf8');
  const lines = original.split('\n').map((line) => {
    if (!line.startsWith('{"id":1,')) return line;
    return JSON.stringify({ ...JSON.parse(line), timeoutMs: 1500 });
  });
  writeFileSync(path.join(directory, 'add-concepts-single.jsonl'), lines.join('\n'));
  return path.dirname(directory);
}

const ADD = { family: 'writes', caseName: 'add-concepts-single' };

const PLANTED = [
  { kind: 'text byte', ...ADD, planted: { kind: 'text-byte', id: '2' }, where: /result\.content\[0\]\.text/ },
  { kind: 'tool description character', family: 'shell', caseName: 'tools-list-profile-full', planted: { kind: 'description-char', id: '1' }, where: /description/ },
  { kind: 'key order', ...ADD, planted: { kind: 'key-order', id: '1' }, where: /structuredContent/ },
  { kind: 'number formatting', family: 'vault-read', caseName: 'list-concepts-storefront', planted: { kind: 'number-format', id: '1' }, where: /structuredContent/ },
  { kind: 'missing field', ...ADD, planted: { kind: 'missing-field', id: '1' }, where: /structuredContent/ },
  { kind: 'extra field', ...ADD, planted: { kind: 'extra-field', id: '1' }, where: /structuredContent/ },
  { kind: 'error code', family: 'safety', caseName: 'expected-mtime-boolean', planted: { kind: 'error-code', id: '1' }, where: /errorCode/ },
  { kind: 'string escape that decodes to the same text', ...ADD, planted: { kind: 'string-escape', id: '2' }, where: /bytes/ },
  { kind: 'jsonrpc version', ...ADD, planted: { kind: 'jsonrpc-version', id: '1' }, where: /jsonrpc/ },
  { kind: 'id written as 1.0', ...ADD, planted: { kind: 'id-text', id: '1' }, where: /\bid\b/ },
  { kind: 'result and error together', ...ADD, planted: { kind: 'result-and-error', id: '1' }, where: /error/ },
  { kind: 'extra message from the server', ...ADD, planted: { kind: 'server-message', id: '1' }, where: /server-message/ },
  { kind: 'line of invalid UTF-8', ...ADD, planted: { kind: 'invalid-utf8', id: '1' }, where: /server-message/ },
  { kind: 'unterminated last line', ...ADD, planted: { kind: 'trailing-output', id: '1' }, where: /server-message/ },
  { kind: 'line on stderr', ...ADD, planted: { kind: 'stderr', id: '1' }, where: /stderr/ },
  { kind: 'exit code', ...ADD, planted: { kind: 'exit-code', id: '1' }, where: /exit/ },
  { kind: 'answer that never comes', ...ADD, planted: { kind: 'drop-answer', id: '1' }, where: /answer/, corpusDir: corpusWithShortWait },
  { kind: 'commit in the repository', family: 'writes', caseName: 'writes-on-miniature-repo-evidence-nodes', planted: { kind: 'repository-state', id: '1' }, where: /repository head/ },
  { kind: 'file time of a planted file', family: 'vault-read', caseName: 'list-concepts-storefront', planted: { kind: 'file-time', id: '1', file: 'capabilities/cart.md' }, where: /folder/ },
  { kind: 'file a hostile setting must not create', family: 'safety', caseName: 'repository-whose-config-would-run-code', planted: { kind: 'must-not-exist', id: '1', file: 'fsmonitor-ran.txt' }, where: /must-not-exist/ },
  { kind: 'write beside the case folder', ...ADD, planted: { kind: 'outside-write', id: '1' }, where: /outside-write/ },
  { kind: 'write in the home folder', ...ADD, planted: { kind: 'home-write', id: '1' }, where: /home:planted\.txt/ },
  { kind: 'frontmatter key order in a written file', ...ADD, planted: { kind: 'frontmatter-key-order', file: 'capabilities/gift-wrap.md' }, where: /folder/ },
  {
    kind: 'secret marker in an answer when both servers do it',
    ...ADD,
    planted: { kind: 'secret-leak', id: '1' },
    where: /secret/,
  },
  {
    kind: 'reported file time that is another version\'s',
    family: 'writes',
    caseName: 'patch-concept-frontmatter-and-body',
    planted: { kind: 'stale-mtime', id: '3' },
    where: /own-time/,
  },
];

test('a run with nothing planted equals its golden', () => {
  const run = runHarness(ADD);
  assert.equal(run.status, 0, run.output);
});

test('a case that cannot be set up fails by name with its error, and the other cases still run', () => {
  const directory = path.join(workRoot, 'broken-setup-corpus', 'writes');
  mkdirSync(directory, { recursive: true });
  const original = readFileSync(path.join(repoRoot, 'tests', 'differential', 'corpus', 'writes', 'add-concepts-single.jsonl'), 'utf8');
  writeFileSync(path.join(directory, 'add-concepts-single.jsonl'), original);
  const [comment, header, ...steps] = original.split('\n');
  const broken = { ...JSON.parse(header), case: 'add-concepts-single-broken' };
  const chmodMissing = JSON.stringify({ $: 'chmod', path: 'missing/never-planted.md', mode: 0o644 });
  writeFileSync(path.join(directory, 'add-concepts-single-broken.jsonl'), [comment, JSON.stringify(broken), chmodMissing, ...steps].join('\n'));
  const run = runHarness({ family: 'writes', caseName: undefined, corpusDir: path.dirname(directory) });
  assert.equal(run.status, 1, run.output);
  assert.match(run.output, /FAILED\s+writes\/add-concepts-single-broken: could not run: Error: ENOENT[^\n]*never-planted\.md/, run.output);
  assert.match(run.output, /\n1 cases compared with their goldens, 0 differing, [^\n]*, 1 could not run, 0 skipped/, run.output);
});

for (const entry of PLANTED) {
  test(`the harness reports a planted ${entry.kind} against the golden and exits 1`, () => {
    const run = runHarness({ ...entry, corpusDir: entry.corpusDir?.() });
    assert.equal(run.status, 1, `expected exit 1\n${run.output}`);
    assert.match(run.output, new RegExp(`DIFFERENCE\\s+${entry.family}/${entry.caseName}`), run.output);
    assert.match(run.output, entry.where, run.output);
  });
}

// The cases below plant differences in recorded runs, without a server, to prove which of them a
// declared entry excuses. Most answers are JSON in `result.content[0].text`, so the harness must
// name leaves inside that text and an entry must excuse only the leaf it names.
const CASE = 'graph/planted';
const TEXT = 'result.content[0].text';

function runWithPayloads(payloads, { ownTimes = new Set() } = {}) {
  return {
    answers: payloads.map((payload, index) => ({
      step: index + 1,
      request: { jsonrpc: '2.0', id: index + 1, method: 'tools/call', params: { name: 'compile_ontology' } },
      response: JSON.stringify({
        jsonrpc: '2.0',
        id: index + 1,
        result: { content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload) }] },
      }),
    })),
    ownTimes,
    serverMessages: [],
    folder: new Map(),
    git: null,
    stderr: '',
    exit: { code: 0, signal: null, spawnError: undefined },
    problems: [],
  };
}

const checks = (...statuses) => ({ ok: true, checks: statuses.map((status, index) => ({ name: `check-${index}`, status })) });
const undeclared = (entries, differences) =>
  differences.filter((difference) => !entries.some((declared) => entryExcuses(declared, CASE, difference)));
const entry = (path, id = 1) => ({ case: CASE, where: 'answer', id, path, change: 1, reason: 'planted' });
const paths = (differences) => differences.map((difference) => difference.path);

test('two leaves differ and one is declared: the other is named', () => {
  const differences = compareRuns(runWithPayloads([checks('pass', 'pass', 'pass')]), runWithPayloads([checks('fail', 'pass', 'warn')]));
  assert.deepEqual(paths(differences), [`${TEXT}#/checks/0/status`, `${TEXT}#/checks/2/status`]);
  assert.deepEqual(paths(undeclared([entry(`${TEXT}#/checks/0/status`)], differences)), [`${TEXT}#/checks/2/status`]);
});

test('a declared leaf passes, and an entry stops at its path boundary and its request', () => {
  const differences = compareRuns(runWithPayloads([checks('pass', 'pass', 'pass')]), runWithPayloads([checks('fail', 'pass', 'warn')]));
  assert.deepEqual(undeclared([entry(`${TEXT}#/checks`)], differences), []);
  assert.deepEqual(undeclared([entry(`${TEXT}#/checks/2/status`), entry(`${TEXT}#/checks/0`)], differences), []);
  assert.equal(undeclared([entry(`${TEXT}#/checks/0/status`, 2), entry(`${TEXT}#/checks/2/status`)], differences).length, 1);
  const eleven = compareRuns(
    runWithPayloads([checks(...Array(11).fill('pass'))]),
    runWithPayloads([checks(...Array(10).fill('pass'), 'fail')]),
  );
  assert.equal(undeclared([entry(`${TEXT}#/checks/1`)], eleven).length, 1);
});

test('a difference in key order alone is caught inside the text', () => {
  const differences = compareRuns(runWithPayloads([{ ok: true, count: 2 }]), runWithPayloads([{ count: 2, ok: true }]));
  assert.deepEqual(differences.map(({ kind, path }) => [kind, path]), [['key-order', `${TEXT}#`]]);
});

test('the same JSON in other text is caught at the text', () => {
  const differences = compareRuns(runWithPayloads(['{"ok":true}']), runWithPayloads(['{ "ok": true }']));
  assert.deepEqual(differences.map(({ kind, path }) => [kind, path]), [['bytes', TEXT]]);
  assert.deepEqual(undeclared([entry(TEXT)], differences), []);
});

test('an entry for the whole text excuses every leaf and the check counts it', () => {
  const differences = compareRuns(runWithPayloads([checks('pass', 'pass')]), runWithPayloads([checks('fail', 'warn')]));
  assert.equal(differences.length, 2);
  assert.deepEqual(undeclared([entry(TEXT)], differences), []);
  const line = describeWholeAnswerEntries([entry(TEXT), entry(`${TEXT}#/checks/0/status`), entry('result.isError')]);
  assert.match(line, /^1 of 3 declared entries are whole-answer entries/);
});

test('the time of a file the run wrote is masked inside the text, not compared', () => {
  const a = runWithPayloads([{ ok: true, mtime: 1795820594938.561 }], { ownTimes: new Set([1795820594938.561]) });
  const b = runWithPayloads([{ ok: true, mtime: 1795820595014.9258 }], { ownTimes: new Set([1795820595014.9258]) });
  assert.deepEqual(compareRuns(a, b), []);
});

test('a declared entry whose difference no longer appears fails the run, and one for a case that did not run does not', () => {
  const differences = compareRuns(runWithPayloads([checks('pass')]), runWithPayloads([checks('fail')]));
  const results = [{ family: 'graph', name: 'planted', differences }];
  const ran = [{ family: 'graph', name: 'planted' }];
  const fixed = entry(`${TEXT}#/checks/9`);
  const elsewhere = { ...entry(`${TEXT}#/checks/0`), case: 'graph/other' };
  const verdict = judgeResults(results, [entry(`${TEXT}#/checks/0/status`), fixed, elsewhere], ran);
  assert.equal(verdict.failures, 0);
  assert.deepEqual(verdict.stale, [fixed]);
});

test("the program's own release version is not a difference; another program's version is", () => {
  const named = (name, version) => ({ server: { name, version, readOnly: false } });
  const own = compareRuns(runWithPayloads([named('ontology-atlas-mcp', '2.7.15')]), runWithPayloads([named('ontology-atlas-mcp', '2.8.0')]));
  assert.deepEqual(own, []);
  const other = compareRuns(runWithPayloads([named('another-server', '1.0.0')]), runWithPayloads([named('another-server', '1.0.1')]));
  assert.deepEqual(paths(other), [`${TEXT}#/server/version`]);
});
