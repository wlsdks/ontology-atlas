import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { browserContext, parseBrowserStep, playwrightOutcomes, specKey, timedSpecs } from './browser-passes.mjs';
import { checkout, diskSnapshot } from './fixture-checkout.mjs';

const A = 'tests/e2e/a.spec.ts';
const B = 'tests/e2e/b.spec.ts';
const DEV = `pnpm exec playwright test ${A}`;
const STATIC = `PLAYWRIGHT_STATIC=1 ${DEV}`;

function keyOf(root, { spec = A, command = STATIC, env = {}, head, ...options } = {}) {
  const context = browserContext(parseBrowserStep(command), {
    root, env, snapshot: diskSnapshot({ root, head }), version: 'v24',
    listening: () => null, versions: () => 'playwright 1', siteData: () => 'program 1', ...options,
  });
  return context && specKey(spec, context);
}

describe('a browser spec\'s key', () => {
  it('changes with every class of input and with nothing else', () => checkout(({ root, write, restore }) => {
    const first = keyOf(root);
    assert.ok(first);
    const changes = {
      'the spec': [A, "import { files } from './harness';\nfiles; 2;\n"],
      'a module it imports': ['tests/e2e/harness.ts', 'export const files = [];\n'],
      'a folder a source names': ['samples/shop/cart.md', 'another cart\n'],
      'the Playwright configuration': ['playwright.config.ts', 'export default {};\n'],
      'what the configuration imports': ['tests/e2e/post-merge-specs.ts', "export const TIMED_SPECS = ['timed.spec.ts', 'more.spec.ts'];\n"],
      'the built app': ['src-tauri/target/desktop-frontend/index.html', 'another app\n'],
      'the built site': ['out/index.html', 'another site\n'],
      'the static server': ['scripts/web/serve-built-folder.mjs', 'export const port = 1;\n'],
      'the lockfile': ['pnpm-lock.yaml', 'lock 2\n'],
      'the installed packages': ['node_modules/.pnpm/lock.yaml', 'installed 2\n'],
    };
    for (const [name, [path, text]] of Object.entries(changes)) {
      write(path, text);
      assert.notEqual(keyOf(root), first, name);
      restore(path);
      assert.equal(keyOf(root), first, `${name}, put back`);
    }
    write('messages/en.json', '{"composed":1}\n');
    assert.notEqual(keyOf(root), first, 'generated data');
    write('messages/en.json', '{"composed":2}\n');
    const composed = keyOf(root);
    for (const [name, options] of Object.entries({
      'the site-data program': { siteData: () => 'program 2' },
      'the Playwright or browser version': { versions: () => 'playwright 2' },
      'the Node version': { version: 'v25' },
      'a variable the spec reads': { env: { SHOTS: '1' } },
      'a variable the configuration reads': { env: { PLAYWRIGHT_WORKERS: '2' } },
      'a behaviour-changing variable': { env: { TZ: 'UTC' } },
      'the project': { command: STATIC.replace('test ', 'test --project=smoke ') },
      'the dev server': { command: DEV },
    })) assert.notEqual(keyOf(root, options), composed, name);
    assert.equal(keyOf(root, { env: { HOME: '/elsewhere' } }), composed, 'a variable nothing reads');
    write(B, 'export {};\n');
    write('docs/note.md', 'another note\n');
    write('README.md', 'another\n');
    write('out/.build-inputs', 'stamp 2\n');
    assert.equal(keyOf(root), composed, 'another spec, prose and the build stamp');
  }));

  it('holds every file the dev server can serve when no built folder is served', () => checkout(({ root, write }) => {
    const first = keyOf(root, { command: DEV });
    write('src/app.test.ts', 'export const more = 1;\n');
    assert.equal(keyOf(root, { command: DEV }), first, 'a unit test is served to no one');
    write('src/app.ts', 'export const app = 2;\n');
    assert.notEqual(keyOf(root, { command: DEV }), first);
    assert.notEqual(keyOf(root, { command: DEV, env: { ATLAS_PUBLIC_X: '1' } }), keyOf(root, { command: DEV }));
  }));

  it('holds the commit for a spec that runs Git', () => checkout(({ root }) => {
    const history = 'tests/e2e/history.spec.ts';
    assert.equal(keyOf(root, { head: 'two' }), keyOf(root));
    assert.notEqual(keyOf(root, { spec: history, head: 'two' }), keyOf(root, { spec: history }));
  }));

  it('is none for a timed spec and for one whose inputs cannot be told', () => checkout(({ root, write }) => {
    for (const name of ['timed', 'clock', 'program', 'lost']) assert.equal(keyOf(root, { spec: `tests/e2e/${name}.spec.ts` }), null, name);
    assert.equal(keyOf(root, { command: DEV, listening: () => root }), null, 'a dev server that was already running');
    assert.equal(keyOf(root, { command: DEV, env: { PLAYWRIGHT_BASE_URL: 'http://example.test' } }), null, 'another host');
    write('.env.local', 'X=1\n');
    assert.equal(keyOf(root, { command: DEV }), null, 'an ignored environment file');
    write('tests/e2e/post-merge-specs.ts', 'export {};\n');
    assert.equal(keyOf(root), null, 'a timed list nobody can read');
  }));

  it('finds the timed specs of this repository', () => {
    const specs = timedSpecs(readFileSync(new URL('../../../../tests/e2e/post-merge-specs.ts', import.meta.url), 'utf8'));
    assert.ok(specs.size > 10);
    for (const spec of specs) assert.ok(readFileSync(new URL(`../../../../${spec}`, import.meta.url)).length > 0, spec);
  });
});

describe('parseBrowserStep', () => {
  it('reads whole spec files and the flags it knows, and nothing it would have to guess', () => {
    const step = parseBrowserStep(`PLAYWRIGHT_STATIC=1 pnpm exec playwright test --project=smoke ${A} ${B}`);
    assert.deepEqual(step.units, [A, B]);
    assert.equal(step.partCommand([B]), `PLAYWRIGHT_STATIC=1 pnpm exec playwright test --project=smoke ${B}`);
    for (const command of ['pnpm exec playwright test', `pnpm exec playwright test ${A} --retries=2`, `pnpm exec playwright test ${A}:12`,
      `pnpm exec playwright test ${A} -g x`, `CI=1 ${DEV}`, 'pnpm exec playwright test tests/e2e/map']) assert.equal(parseBrowserStep(command), null, command);
  });
});

describe('playwrightOutcomes', () => {
  const test = (status, results = [{ status: 'passed', retry: 0, duration: 1000 }], expectedStatus = 'passed') => ({ status, results, expectedStatus });
  const read = (files, extra = {}) => playwrightOutcomes(JSON.stringify({
    config: { rootDir: '/r/tests/e2e' }, errors: [],
    suites: Object.entries(files).map(([file, tests]) => ({ file, specs: [], suites: [{ specs: tests.map((each) => ({ tests: [each] })) }] })), ...extra,
  }), { units: [A, B], root: '/r' });
  const state = (outcome) => [outcome.passed, outcome.steady];

  it('tells each file apart, and calls a retried, skipped or unfinished one no steady pass', () => {
    const mixed = read({ 'a.spec.ts': [test('expected')], 'b.spec.ts': [test('expected'), test('unexpected')] });
    assert.deepEqual([state(mixed.get(A)), state(mixed.get(B))], [[true, true], [false, true]]);
    assert.equal(mixed.get(A).seconds, 1);
    const twice = [{ status: 'failed', retry: 0 }, { status: 'passed', retry: 1 }];
    assert.deepEqual(state(read({ 'a.spec.ts': [test('flaky', twice)] }).get(A)), [true, false]);
    assert.deepEqual(state(read({ 'a.spec.ts': [test('skipped', [{ status: 'skipped', retry: 0 }], 'skipped')] }).get(A)), [true, false]);
    assert.equal(read({ 'a.spec.ts': [test('expected'), test('skipped', [])] }).get(A).passed, false, 'a test that never ran');
    assert.equal(read({ 'a.spec.ts': [test('expected')] }).get(B).passed, false, 'a file the report does not hold');
  });

  it('tells nothing from an error outside every file or an unreadable report', () => {
    assert.equal(read({ 'a.spec.ts': [test('expected')] }, { errors: [{ message: 'server' }] }).size, 0);
    assert.equal(playwrightOutcomes('', { units: [A], root: '/r' }).size, 0);
  });
});
