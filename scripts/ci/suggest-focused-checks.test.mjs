import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';

import '../lib/test-git/own-git-config.mjs';
import { createPassStore } from '../lib/ci/check-passes.mjs';
import { SILENT_EXIT } from '../lib/ci/watched-step.mjs';
import { readTestReach, SITE_DATA_MODULE } from '../lib/import-graph/test-reach.mjs';

import {
  branchRangePathsFromGit,
  changesToCheck,
  sliceBaseFromGit,
  changedPathsFromGit,
  collapsePlaywrightCommands,
  collapseCoveredNodeTests,
  collapseCrateTests,
  plannedSteps,
  runFocusedChecks,
  runSuggestFocusedChecks,
  stripLeadingSeparator,
  vitestRunsSiteData,
  suggestFocusedChecksUsage,
  commentOnlyPathsFromGit,
  hooksPathWarning,
  nodeTestFileOutcomes,
  vitestFileOutcomes,
  withoutQuarantinedChecks,
} from './suggest-focused-checks.mjs';
import { checkout, diskSnapshot, GRAPH } from '../lib/ci/kept-passes/fixture-checkout.mjs';
import { runSlowStep } from '../lib/ci/kept-passes/slow-steps.mjs';

describe('what a slice is compared with', () => {
  /** `main`, an integration branch on it that holds another slice, and the branch of this one. */
  function slices(run) {
    const root = mkdtempSync(join(tmpdir(), 'slice-base-'));
    const git = (...args) => {
      const done = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf-8' });
      assert.equal(done.status, 0, done.stderr);
      return done.stdout.trim();
    };
    const writes = (name) => { writeFileSync(join(root, name), name); git('add', name); git('commit', '-qm', name); };
    try {
      git('init', '-qb', 'main');
      writes('start');
      git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      git('switch', '-qc', 'integration/today');
      writes('of-another-slice');
      git('switch', '-qc', 'fix/mine');
      writes('mine');
      const own = () => branchRangePathsFromGit({ cwd: root, baseRef: sliceBaseFromGit({ cwd: root }) }).paths;
      run({ root, git, writes, own, base: () => sliceBaseFromGit({ cwd: root }) });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  it('asks about its own changes, also after it took the integration branch in again', () => slices(({ git, writes, own }) => {
    assert.deepEqual(own(), ['mine']);
    git('switch', '-q', 'integration/today');
    writes('of-a-third-slice');
    git('switch', '-q', 'fix/mine');
    git('merge', '-q', '--no-edit', 'integration/today');
    assert.deepEqual(own(), ['mine']);
  }));

  it('keeps to main for the integration branch itself, once joined, and for a branch that grew from main', () => slices(({ git, writes, own, base }) => {
    git('switch', '-q', 'integration/today');
    assert.equal(base(), 'origin/main');
    git('merge', '-q', '--no-ff', '--no-edit', 'fix/mine');
    git('switch', '-q', 'fix/mine');
    assert.equal(base(), 'origin/main');
    git('switch', '-qc', 'fix/alone', 'main');
    writes('alone');
    assert.equal(base(), 'origin/main');
    assert.deepEqual(own(), ['alone']);
  }));

  it('asks about what it committed and what it did not together', () => slices(({ root, git }) => {
    git('rm', '-q', 'of-another-slice');
    writeFileSync(join(root, 'start'), 'edited');
    writeFileSync(join(root, 'new.md'), 'new');
    const asked = (slice) => { const { paths, deletedPaths, scope } = changesToCheck({ cwd: root, slice }); return [paths.sort(), deletedPaths, scope.replace(/^[0-9a-f]+/, 'base')]; };
    assert.deepEqual(asked(true), [['mine', 'new.md', 'start'], ['of-another-slice'], 'base...HEAD and the working tree']);
    assert.deepEqual(asked(false), [['new.md', 'start'], ['of-another-slice'], 'the working tree']);
  }));
});

describe('branch-range fallback', () => {
  /** A `spawnSync` stand-in: one canned answer per git subcommand. */
  function gitStub({ head = '', untracked = '', range = '', baseExists = true }) {
    return (_command, args) => {
      if (args[0] === 'rev-parse') return { status: baseExists ? 0 : 1, stdout: '' };
      if (args[0] === 'ls-files') return { status: 0, stdout: untracked };
      if (args[0] === 'diff' && args.includes('origin/main...HEAD')) {
        return { status: 0, stdout: range };
      }
      return { status: 0, stdout: head };
    };
  }

  it('reads the merge-base range and splits surviving paths from deleted ones', () => {
    const result = branchRangePathsFromGit({
      spawn: gitStub({ range: 'src/kept.ts\nsrc/gone.ts\n' }),
      exists: (path) => !path.endsWith('gone.ts'),
    });

    assert.equal(result.base, 'origin/main...HEAD');
    assert.deepEqual(result.paths, ['src/kept.ts']);
    assert.deepEqual(result.deletedPaths, ['src/gone.ts']);
  });

  it('returns nothing when origin/main cannot be resolved, rather than guessing a base', () => {
    const result = branchRangePathsFromGit({
      spawn: gitStub({ range: 'src/kept.ts\n', baseExists: false }),
      exists: () => true,
    });

    assert.equal(result.base, '');
    assert.deepEqual(result.paths, []);
  });

  it('plans the branch range when the working tree is clean, and says which scope it used', () => {
    const output = [];
    const exitCode = runSuggestFocusedChecks({
      argv: [],
      stdout: { write: (text) => output.push(text) },
      stderr: { write: () => {} },
      spawn: gitStub({ head: '', untracked: '', range: 'src/shared/lib/cn.ts\n' }),
    });

    assert.equal(exitCode, 0);
    const text = output.join('');
    assert.match(text, /scope: origin\/main\.\.\.HEAD/);
    assert.match(text, /1 changed path/);
    assert.doesNotMatch(text, /no changed paths/);
  });

  it('keeps the working tree ahead of the branch range when both have something to say', () => {
    const output = [];
    runSuggestFocusedChecks({
      argv: [],
      stdout: { write: (text) => output.push(text) },
      stderr: { write: () => {} },
      spawn: gitStub({ head: 'src/shared/lib/cn.ts\n', range: 'messages/en.json\n' }),
    });

    const text = output.join('');
    assert.match(text, /scope: the working tree/);
    assert.doesNotMatch(text, /origin\/main\.\.\.HEAD/);
  });

  it('names the vault notes whose code the change edits, until the change edits the note too', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'atlas-stale-notes-'));
    try {
      const files = { 'src/auth/token.ts': 'export {};\n', 'docs/ontology/capabilities/auth.md': '---\nslug: capabilities/auth\nkind: capability\nelements: [src/auth/]\n---\n' };
      for (const [name, text] of Object.entries(files)) {
        mkdirSync(join(cwd, name, '..'), { recursive: true });
        writeFileSync(join(cwd, name), text);
      }
      const said = (changed) => {
        const output = [];
        const status = runSuggestFocusedChecks({ argv: [], cwd, quarantine: { entries: [] }, stdout: { write: (text) => output.push(text) }, spawn: gitStub({ head: changed.map((name) => `${name}\n`).join('') }) });
        assert.equal(status, 0);
        return output.join('');
      };
      assert.match(said(['src/auth/token.ts']), /1 vault note\(s\) describe code this change edits[^\n]*\n {2}docs\/ontology\/capabilities\/auth\.md \(src\/auth\/token\.ts\)\n/);
      assert.doesNotMatch(said(Object.keys(files)), /vault note/);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});

describe('focused check suggestion CLI', () => {
  it('rejects unsupported options before planning or executing checks', () => {
    for (const argv of [['--', '--json'], ['--', '--rnu', 'src/shared/lib/cn.ts'], ['--', '--run', '--json', 'src/shared/lib/cn.ts']]) {
      const output = [], errors = [];
      let spawned = 0;
      const status = runSuggestFocusedChecks({
        argv,
        stdout: { write: text => output.push(text) },
        stderr: { write: text => errors.push(text) },
        spawn() { spawned += 1; return { status: 0, stdout: '' }; },
      });
      assert.equal(status, 2);
      assert.match(errors.join(''), /unsupported option/);
      assert.equal(spawned, 0);
      assert.equal(output.join(''), '');
    }
  });

  it('preserves a dash-prefixed filename through planning and execution', () => {
    const output = [], commands = [];
    const status = runSuggestFocusedChecks({
      argv: ['--run', './--fixture.ts'],
      exists: () => true,
      stdout: { write: text => output.push(text) },
      spawn(command) { commands.push(command); return { status: 0 }; },
    });
    assert.equal(status, 0);
    assert.ok(commands.includes('pnpm exec eslint --max-warnings 0 --no-warn-ignored ./--fixture.ts'));
    assert.match(output.join(''), /\.\/--fixture\.ts/);
  });

  it('normalizes the pnpm separator and prints help without git', () => {
    assert.deepEqual(stripLeadingSeparator(['--', '--help']), ['--help']);

    const output = [];
    const exitCode = runSuggestFocusedChecks({
      argv: ['--', '--help'],
      stdout: { write: (text) => output.push(text) },
      spawn() {
        throw new Error('git should not run for help');
      },
    });

    assert.equal(exitCode, 0);
    assert.match(output.join(''), /pnpm checks:changed/);
    assert.match(output.join(''), /tracked changes from git diff plus untracked files from git ls-files/);
    assert.match(output.join(''), /excluding local \.agents\/ and \.codex\/ agent state except shared repo skills/);
    assert.equal(output.join(''), `${suggestFocusedChecksUsage()}\n`);
  });

  it('uses explicit paths when provided', () => {
    const output = [];
    const exitCode = runSuggestFocusedChecks({
      argv: ['--', '.mcp.json'],
      stdout: { write: (text) => output.push(text) },
      spawn() {
        throw new Error('git should not run with explicit paths');
      },
    });

    assert.equal(exitCode, 0);
    assert.match(output.join(''), /pnpm test:mcp:registration/);
  });

  it('reads tracked and untracked changed paths from git by default', () => {
    const output = [];
    const calls = [];
    const exitCode = runSuggestFocusedChecks({
      argv: [],
      stdout: { write: (text) => output.push(text) },
      spawn(command, args, options) {
        calls.push({ command, args, options });
        if (args[0] === 'diff') return { status: 0, stdout: 'docs/ontology/README.md\n' };
        return { status: 0, stdout: '.codex/config.toml\n.codex/cache/session.json\nscripts/ci/suggest-focused-checks.mjs\n' };
      },
    });

    assert.equal(exitCode, 0);
    assert.deepEqual(calls[0].args, ['diff', '--name-only', 'HEAD', '--']);
    assert.deepEqual(calls[1].args, ['ls-files', '--others', '--exclude-standard']);
    assert.match(output.join(''), /pnpm docs-vault:build/);
    assert.match(output.join(''), /pnpm test:mcp:registration/);
    assert.match(output.join(''), /pnpm test:checks:changed/);
  });

  it('surfaces git failures as focused-check diagnostics', () => {
    const diagnostics = [];
    const exitCode = runSuggestFocusedChecks({
      argv: [],
      stderr: { write: (text) => diagnostics.push(text) },
      stdout: { write() {} },
      spawn() {
        return { status: 128, stderr: 'not a git repo' };
      },
    });

    assert.equal(exitCode, 2);
    assert.deepEqual(diagnostics, ['[focused-checks] not a git repo\n']);
  });

  it('returns tracked, then untracked paths once each, leaving out local agent state', () => {
    assert.deepEqual(
      changedPathsFromGit({
        exists: () => true,
        spawn: (_command, args) => ({
          status: 0,
          stdout: args[0] === 'diff' ? 'a.js\n\nb.js\n' : [
            '.agents/skills/ontology-sync/SKILL.md', '.codex/hooks.json', '.codex/hooks/block-npm-publish.sh',
            '.codex/cache/session.json', '.mcp.json', 'b.js', 'scripts/new-helper.mjs',
          ].join('\n'),
        }),
      }),
      ['a.js', 'b.js', '.agents/skills/ontology-sync/SKILL.md', '.codex/hooks.json', '.codex/hooks/block-npm-publish.sh', '.mcp.json', 'scripts/new-helper.mjs'],
    );
  });
});

describe('focused checks --run', () => {
  it('runs every recommendation in order', () => {
    const ran = [];
    const code = runFocusedChecks({
      commands: [{ command: 'a' }, { command: 'b' }],
      stdout: { write() {} },
      spawn(command) {
        ran.push(command);
        return { status: 0 };
      },
    });
    assert.equal(code, 0);
    assert.deepEqual(ran, ['a', 'b']);
  });

  it('stops at the first failure and passes its exit code through', () => {
    const ran = [];
    const code = runFocusedChecks({
      commands: [{ command: 'ok' }, { command: 'bad' }, { command: 'never' }],
      stdout: { write() {} },
      spawn(command) {
        ran.push(command);
        return { status: command === 'bad' ? 3 : 0 };
      },
    });
    // Later checks usually collapse from the same cause — this gives exactly one thing to fix.
    assert.equal(code, 3);
    assert.deepEqual(ran, ['ok', 'bad']);
  });

  it('counts a spawn that reports no status as a failure, never turning unknown into a pass', () => {
    const code = runFocusedChecks({
      commands: [{ command: 'x' }],
      stdout: { write() {} },
      spawn: () => ({}),
    });
    assert.equal(code, 1);
  });

  it('exits 0 when there is nothing to run, so absence is not a failure', () => {
    assert.equal(runFocusedChecks({ commands: [], stdout: { write() {} } }), 0);
  });

  it('`--run` does not leak into paths', () => {
    // Without filtering, that string is treated as a changed file and the recommendations change entirely.
    const ran = [];
    runSuggestFocusedChecks({
      argv: ['--', '--run', 'src/shared/lib/cn.ts'],
      stdout: { write() {} },
      spawn(command, options) {
        // No git call reaches here, since the paths were given as arguments.
        ran.push({ command, shell: options?.shell === true });
        return { status: 0 };
      },
    });
    assert.ok(ran.length > 0, 'no recommendation ran');
    assert.ok(
      ran.every((entry) => entry.shell),
      'checks must run through a shell (some commands contain pipes and quotes)',
    );
    assert.ok(
      // `vitest related --run` is the one command that carries the flag on purpose.
      !ran.some((entry) => String(entry.command).replace('vitest related --run', '').includes('--run')),
      '`--run` leaked into a path and ended up in a command',
    );
  });

  it('without `--run` nothing is executed and only recommendations are made', () => {
    let spawned = 0;
    runSuggestFocusedChecks({
      argv: ['--', 'src/shared/lib/cn.ts'],
      stdout: { write() {} },
      spawn() {
        spawned += 1;
        return { status: 0 };
      },
    });
    assert.equal(spawned, 0);
  });
});

describe('deleted paths', () => {
  it('drops paths that do not exist from the list git returned', () => {
    const paths = changedPathsFromGit({
      cwd: process.cwd(),
      exists: (path) => !String(path).includes('gone'),
      spawn: (_git, args) => ({
        status: 0,
        stdout: args.includes('--others')
          ? ''
          : ['scripts/ci/suggest-focused-checks.mjs', 'src/widgets/gone/Deleted.tsx'].join('\n'),
      }),
    });
    assert.ok(paths.includes('scripts/ci/suggest-focused-checks.mjs'), 'an existing file was dropped');
    assert.ok(!paths.includes('src/widgets/gone/Deleted.tsx'), 'a deleted file remained');
  });

  it('does not filter hand-given paths, so a not-yet-existing file set can be asked about in advance', () => {
    // The docs describe `pnpm checks:changed -- <path...>` as a way to ask about files
    // you are **planning** to touch. Requiring existence there would kill that use.
    const output = [];
    runSuggestFocusedChecks({
      argv: ['--', 'src/views/not-yet/NewPage.tsx'],
      stdout: { write: (text) => output.push(text) },
      spawn: () => ({ status: 0, stdout: '' }),
    });
    assert.match(output.join(''), /1 changed path/);
  });
});

describe('collapsePlaywrightCommands', () => {
  it('collapsePlaywrightCommands merges every spec into one invocation, keeping order', () => {
  const merged = collapsePlaywrightCommands([
    { command: 'pnpm typecheck' },
    { command: 'pnpm exec playwright test tests/e2e/a.spec.ts' },
    { command: 'pnpm exec playwright test tests/e2e/b.spec.ts tests/e2e/c.spec.ts' },
    { command: 'pnpm lint' },
    { command: 'pnpm exec playwright test tests/e2e/a.spec.ts' },
  ]);
  assert.deepEqual(
    merged.map((c) => c.command),
    [
      'pnpm typecheck',
      'pnpm build:unless-built && PLAYWRIGHT_STATIC=1 pnpm exec playwright test tests/e2e/a.spec.ts tests/e2e/b.spec.ts tests/e2e/c.spec.ts',
      'pnpm lint',
    ],
  );
});

  it('collapsePlaywrightCommands leaves a single Playwright command alone', () => {
  const one = [
    { command: 'pnpm typecheck' },
    { command: 'pnpm exec playwright test tests/e2e/a.spec.ts tests/e2e/b.spec.ts' },
  ];
  assert.deepEqual(collapsePlaywrightCommands(one), one);
});
});


describe('collapseCrateTests', () => {
  const tests = (crate, ...names) => ({ command: `cargo test --manifest-path src-tauri/Cargo.toml -p ${crate}${names.map((name) => ` --test ${name}`).join('')}` });

  it('asks for the named tests of one crate in one command, and leaves every other command as it is', () => {
    const others = [{ command: 'pnpm lint' }, tests('rules'), tests('other', 'a')];
    assert.deepEqual(
      collapseCrateTests([tests('rules', 'a'), ...others, tests('rules', 'b', 'a'), tests('rules', 'c')]),
      [tests('rules', 'a', 'b', 'c'), ...others],
    );
  });

  it('starts every test it joined, since a kept pass is asked of the joined command', () => checkout((ctx) => {
    const started = [];
    for (const row of plannedSteps([tests('base', 'a'), tests('base', 'b', 'c')])) {
      runSlowStep(row, {
        root: ctx.root, env: {}, store: createPassStore(join(ctx.root, '.git/passes')), run: (command) => { started.push(command); return 0; }, say() {},
        snapshotOf: diskSnapshot, options: { version: 'v24', listening: () => null, versions: () => '1', siteData: () => '1', tools: () => '1', workspace: () => GRAPH, personal: () => '' },
      });
    }
    assert.deepEqual(started.flatMap((command) => [...command.matchAll(/--test (\w+)/g)].map(([, name]) => name)), ['a', 'b', 'c']);
  }));
});

describe('where the merged e2e run renders', () => {
  const CASES = [
    ['two specs stay on the dev server', ['a', 'b'], 'pnpm exec playwright test tests/e2e/a.spec.ts tests/e2e/b.spec.ts'],
    ['three specs pay for one static build', ['a', 'b', 'c'], 'pnpm build:unless-built && PLAYWRIGHT_STATIC=1 pnpm exec playwright test tests/e2e/a.spec.ts tests/e2e/b.spec.ts tests/e2e/c.spec.ts'],
    ['a spec that reads the built site runs there even alone', ['web-surface-smoke'], 'pnpm build:unless-built && PLAYWRIGHT_STATIC=1 pnpm exec playwright test tests/e2e/web-surface-smoke.spec.ts'],
    ['and takes a dev-server neighbour with it', ['a', 'web-surface-smoke'], 'pnpm build:unless-built && PLAYWRIGHT_STATIC=1 pnpm exec playwright test tests/e2e/a.spec.ts tests/e2e/web-surface-smoke.spec.ts'],
    ['an app address read without scripts runs there too', ['gateway/app-address-in-a-browser'], 'pnpm build:unless-built && PLAYWRIGHT_STATIC=1 pnpm exec playwright test tests/e2e/gateway/app-address-in-a-browser.spec.ts'],
  ];
  for (const [name, ids, expected] of CASES) {
    it(name, () => {
      const commands = ids.map((id) => ({ command: `pnpm exec playwright test tests/e2e/${id}.spec.ts` }));
      assert.equal(collapsePlaywrightCommands(commands)[0].command, expected);
    });
  }
});

it('exact Node test file coverage is reused within a run without dropping flags or hooks', () => {
  const scripts = { 'test:pair': 'node --test scripts/first.test.mjs scripts/second.test.mjs' };
  const pair = { command: 'pnpm test:pair' };
  const single = { command: 'pnpm exec node --test scripts/first.test.mjs' };
  const flagged = { command: 'node --test --test-name-pattern=one scripts/first.test.mjs' };
  const unknown = { command: 'node --test scripts/third.test.mjs' };
  assert.deepEqual(collapseCoveredNodeTests([pair, single, flagged, unknown], scripts), {
    commands: [pair, flagged, unknown], covered: [single.command],
  });
  assert.deepEqual(collapseCoveredNodeTests([pair, single], {
    ...scripts, 'pretest:pair': 'node setup.mjs',
  }).commands, [pair, single]);
  assert.deepEqual(collapseCoveredNodeTests([flagged, single], scripts).commands, [flagged, single]);
});

describe('commentOnlyPathsFromGit', () => {
  it('names a file whose code is unchanged at the base, and keeps new or unreadable ones', () => {
    const base = { 'a.ts': 'const a = 1; // old\n', 'b.ts': 'const b = 1;\n' };
    const now = { 'a.ts': 'const a = 1; // new\n', 'b.ts': 'const b = 2;\n', 'c.ts': 'const c = 1;\n' };
    const spawn = (_git, args) => {
      const path = args[1].split(':')[1];
      return path in base ? { status: 0, stdout: base[path] } : { status: 128, stdout: '' };
    };
    assert.deepEqual(commentOnlyPathsFromGit(['a.ts', 'b.ts', 'c.ts', 'd.css'], { spawn, read: (path) => now[path] }), ['a.ts']);
  });
});

describe('hooksPathWarning', () => {
  const CASES = [
    ['unset', '', ''],
    ['relative, so each checkout runs its own hooks', '.githooks', ''],
    ['absolute to this checkout', '/repo/wt/.githooks', ''],
    ['absolute to another checkout', '/repo/main/.githooks', 'another checkout'],
  ];
  for (const [name, value, expected] of CASES) {
    it(`warns only when hooks come from elsewhere: ${name}`, () => {
      const spawn = (_git, args) => ({ status: 0, stdout: args[0] === 'config' ? `${value}\n` : '/repo/wt\n' });
      const warning = hooksPathWarning({ spawn });
      if (expected) assert.match(warning, new RegExp(expected));
      else assert.equal(warning, '');
    });
  }
});

it('overlapping default Node invocations execute each file once without losing the remaining files', () => {
  const scripts = { pair: 'node --test scripts/a.test.mjs scripts/b.test.mjs' };
  const first = { command: 'pnpm exec node --test scripts/a.test.mjs' };
  const pair = { command: 'pnpm pair', reason: 'both behaviors' };
  const result = collapseCoveredNodeTests([first, pair], scripts);
  assert.deepEqual(result.commands, [first, { ...pair, command: 'node --test scripts/b.test.mjs' }]);
  assert.deepEqual(collapseCoveredNodeTests([first, pair], { ...scripts, prepair: 'node prepare.mjs' }).commands, [first, pair]);
});

describe('focused checks --slice', () => {
  it('keeps a slice\'s per-file gates and its crates\' proof, and leaves the slow and repo-wide checks to the integration tree', () => {
    const output = [], ran = [];
    const status = runSuggestFocusedChecks({
      argv: ['--', '--run', '--slice', 'src/shared/lib/cn.ts', 'src/views/unknowns/model/settle-batch.ts', 'src-tauri/src/lib.rs', 'src-tauri/Cargo.toml', 'messages/en/common.json'],
      stdout: { write: text => output.push(text) },
      spawn(command) { ran.push(command); return { status: 0, stdout: '' }; },
    });
    assert.equal(status, 0);
    assert.ok(ran.includes('pnpm exec eslint --max-warnings 0 src/shared/lib/cn.ts src/views/unknowns/model/settle-batch.ts'), 'lint on the touched files');
    assert.ok(ran.some((c) => /^pnpm exec vitest run .*src\/shared\/lib\/cn\.test\.ts/.test(c)), 'the unit tests nearest to the touched file');
    assert.ok(!ran.some((c) => / related |--workspace(?! --all-targets)/.test(c) && !/clippy/.test(c)), 'what CI repeats whole does not run here');
    assert.ok(ran.some((c) => c.includes('cargo clippy')), 'the Rust lane when src-tauri changed');
    assert.ok(ran.some((c) => /cargo test|test:desktop:bridge|rust:test/.test(c)), 'the tests of the touched crates');
    for (const cheap of ['pnpm source:language', 'pnpm licenses:check']) {
      assert.ok(ran.some((c) => c.startsWith(cheap)), `${cheap} is a per-file gate and stays with the slice`);
    }
    assert.equal(ran.filter((c) => c === 'pnpm test:contracts').length, 1, 'every contract runs in the slice, so none waits for the integration tree');
    for (const repoWide of [/^pnpm knip\b/, /^pnpm build\b/, /^pnpm test:mcp:/, /playwright test/, /rust:lint:windows/]) {
      assert.ok(!ran.some((c) => repoWide.test(c)), `${repoWide} runs once on the integration tree, not per slice`);
    }
    assert.ok(ran.some((c) => /^pnpm typecheck\b/.test(c)), 'the incremental type check (6 s cold) stays with the slice, so a type error never waits for the integration tree');
    assert.match(output.join(''), /^--slice: \d+ slow or repo-wide check\(s\) left for the integration tree: .*\bknip\b.*\brust:lint:windows\b.*\bplaywright\b.*\.$/m);
  });

  it('runs a spec that reads the built site against a build, even alone', () => {
    const ran = [];
    runSuggestFocusedChecks({
      argv: ['--', '--run', 'src/shared/lib/desktop-shell/desktop-shell.ts'],
      stdout: { write() {} },
      spawn(command) { ran.push(command); return { status: 0, stdout: '' }; },
    });
    const spec = ran.findIndex((c) => /^PLAYWRIGHT_STATIC=1 .*web-surface-smoke/.test(c));
    assert.ok(spec > 0, ran.join('\n'));
    assert.equal(ran[spec - 1], 'pnpm build:unless-built');
  });

  it('names another worktree changing the same file, on a local run only', (t) => {
    const { CI } = process.env;
    t.after(() => { if (CI === undefined) delete process.env.CI; else process.env.CI = CI; });
    const answers = {
      'rev-parse --show-toplevel': '/w/ours\n',
      'worktree list --porcelain': 'worktree /w/ours\nbranch refs/heads/ours\n\nworktree /w/theirs\nbranch refs/heads/theirs\n',
      'diff --name-only HEAD --': 'package.json\n',
      'diff --name-only origin/main --': 'package.json\n',
    };
    const listing = () => {
      const output = [];
      runSuggestFocusedChecks({
        argv: [],
        stdout: { write: (text) => output.push(text) },
        spawn: (_command, args) => ({ status: 0, stdout: answers[args.join(' ')] ?? '' }),
      });
      return output.join('');
    };
    delete process.env.CI;
    assert.match(listing(), /\[worktrees\][^\n]*\n {2}theirs \(\/w\/theirs\) 1 file: package\.json\n/);
    process.env.CI = 'true';
    assert.doesNotMatch(listing(), /\[worktrees\]/);
  });

  it('lists a spec that reads the built site as it runs, so a copied line passes', () => {
    const output = [];
    runSuggestFocusedChecks({
      argv: ['--', 'src/shared/lib/desktop-shell/desktop-shell.ts'],
      stdout: { write: (text) => output.push(text) },
      spawn() { return { status: 0, stdout: '' }; },
    });
    const listed = output.join('').split('\n').filter((line) => line.includes('web-surface-smoke'));
    assert.ok(listed.length > 0 && listed.every((line) => line.includes('pnpm build:unless-built && PLAYWRIGHT_STATIC=1 ')), listed.join('\n'));
  });

  it('lets a path named with --deleted select the rules it matches, and opens no file for it', () => {
    const ran = [];
    const status = runSuggestFocusedChecks({
      argv: ['--', '--run', '--deleted=src-tauri/crates/vault-document/src/gone.rs', '--deleted=src/gone.ts'],
      stdout: { write() {} },
      spawn(command) { ran.push(command); return { status: 0, stdout: '' }; },
    });
    assert.equal(status, 0);
    assert.ok(ran.includes('pnpm rust:lint:windows'), ran.join('\n'));
    assert.ok(!ran.some((c) => c.includes('gone')), 'a linter handed a deleted path fails on it');
  });

  it('reads a named path that has no file as deleted when it runs, and says so', () => {
    const ran = [], output = [];
    const status = runSuggestFocusedChecks({
      argv: ['--', '--run', 'src-tauri/crates/vault-document/src/gone.rs', 'src/gone.ts', 'src/gone.test.ts', 'src/shared/lib/cn.ts'],
      stdout: { write: (text) => output.push(text) },
      spawn(command) { ran.push(command); return { status: 0, stdout: '' }; },
    });
    assert.equal(status, 0);
    assert.ok(ran.includes('pnpm rust:lint:windows'), 'a deleted file still selects the rules it matches');
    assert.ok(ran.some((c) => c.includes('eslint') && c.includes('src/shared/lib/cn.ts')), ran.join('\n'));
    assert.ok(!ran.some((c) => c.includes('gone')), 'a linter or a test run handed a deleted path fails on it');
    assert.match(output.join(''), /read as deleted: .*gone\.rs, src\/gone\.ts, src\/gone\.test\.ts/);
  });

  it('runs the Unknowns specs for an edit to the screen or its reader', () => {
    for (const path of [
      'src/views/unknowns/ui/UnknownsPage.tsx',
      'src/views/unknowns/model/settle-batch.ts',
      'src-tauri/crates/vault-screens/src/open_vault/recorded_unknowns.rs',
      'src-tauri/crates/vault-document/src/recorded_unknowns.rs',
    ]) {
      const ran = [];
      runSuggestFocusedChecks({
        argv: ['--', '--run', path],
        stdout: { write() {} },
        spawn(command) { ran.push(command); return { status: 0, stdout: '' }; },
      });
      const e2e = ran.filter((c) => c.includes('playwright test'));
      assert.ok(e2e.some((c) => c.includes('tests/e2e/unknowns/unknowns-screen.spec.ts') && c.includes('tests/e2e/unknowns/unknowns-list-window.spec.ts')), `${path}: ${e2e.join(' | ')}`);
    }
  });

  it('runs the specs that measure the page bar and its toolbar row for an edit to either', () => {
    const ran = [];
    runSuggestFocusedChecks({
      argv: ['--', '--run', 'src/shared/ui/layout/page-header-bar.tsx'],
      stdout: { write() {} },
      spawn(command) { ran.push(command); return { status: 0, stdout: '' }; },
    });
    const e2e = ran.filter((c) => c.includes('playwright test')).join(' | ');
    for (const spec of ['library/library', 'agents/agents-page-box', 'app-shell/page-header-meta-line', 'app-shell/title-band-moves-window']) {
      assert.ok(e2e.includes(`tests/e2e/${spec}.spec.ts`), `${spec} is missing from: ${e2e}`);
    }
  });

  it('plans no Rust lane for a slice that leaves src-tauri alone', () => {
    const output = [];
    runSuggestFocusedChecks({
      argv: ['--', '--slice', 'src/shared/lib/cn.ts'],
      stdout: { write: text => output.push(text) },
      spawn() { return { status: 0, stdout: '' }; },
    });
    assert.doesNotMatch(output.join(''), /cargo|test:desktop:bridge/);
  });
});

describe('focused checks --run prepares the site-data program for the checks that run it', () => {
  const BUILD = 'node scripts/packaging/build-site-data.mjs';
  const SPEC_A = 'pnpm exec playwright test tests/e2e/a.spec.ts';
  const SPEC_B = 'PLAYWRIGHT_STATIC=1 pnpm exec playwright test tests/e2e/b.spec.ts';
  const NOT_BUILT = `src-tauri/target/debug/site-data is not built; run \`${BUILD}\``;
  const LAYOUT_TEST = 'src/map/layout-parity.test.ts';
  const LAYOUT_SWEEP = 'src/map/layout-sweep.perf.test.ts';
  const PLAIN_TEST = 'src/map/plain.test.ts';
  /** A test-reach stand-in: the layout tests reach the program's module through the map source. */
  const REACH = {
    testsReaching(paths) {
      const reached = { unit: [], perf: [] };
      if (paths.includes('scripts/packaging/build-site-data.mjs') || paths.includes('src/map/flat-layout.ts')) {
        reached.unit.push(LAYOUT_TEST);
        reached.perf.push(LAYOUT_SWEEP);
      }
      if (paths.includes('src/map/plain.ts')) reached.unit.push(PLAIN_TEST);
      return reached;
    },
  };

  function play(commands, { refusal = NOT_BUILT, failing = [], keepGoing = false, reach = REACH } = {}) {
    const ran = [], output = [], asked = [], reachRoots = [];
    const code = runFocusedChecks({
      commands: commands.map((command) => ({ command })),
      cwd: '/checkout',
      stdout: { write: (text) => output.push(text) },
      spawn(command) { ran.push(command); return { status: failing.includes(command) ? 1 : 0 }; },
      siteDataRefusal(root) { asked.push(root); return refusal; },
      testReach(root) { reachRoots.push(root); return reach; },
      keepGoing,
    });
    return { code, ran, asked, reachRoots, output: output.join('') };
  }

  it('builds the missing program once before the first browser spec, however many run', () => {
    const run = play([SPEC_A, 'pnpm lint', SPEC_B]);
    assert.equal(run.code, 0);
    assert.deepEqual(run.ran, ['pnpm lint', BUILD, SPEC_A, SPEC_B]);
    assert.deepEqual(run.asked, ['/checkout']);
  });

  it('spends no build when the program is as new as its sources', () => {
    const run = play([SPEC_A, 'pnpm lint'], { refusal: null });
    assert.deepEqual(run.ran, ['pnpm lint', SPEC_A]);
  });

  it('never asks about the program for a run without browser specs, or one stopped before them', () => {
    const none = play(['pnpm lint', 'pnpm docs:links']);
    assert.deepEqual(none.ran, ['pnpm lint', 'pnpm docs:links']);
    assert.deepEqual(none.asked, []);
    const stopped = play(['pnpm lint', SPEC_A], { failing: ['pnpm lint'] });
    assert.deepEqual(stopped.ran, ['pnpm lint']);
    assert.deepEqual(stopped.asked, []);
  });

  it('builds the program before a Node test file or a script that runs some, which start it unseen', () => {
    for (const command of ['pnpm agents:check', 'pnpm test:docs-vault', 'pnpm vault:validate', 'pnpm exec node --test scripts/a.test.mjs']) {
      assert.deepEqual(play(['pnpm lint', command]).ran, ['pnpm lint', BUILD, command], command);
    }
  });

  it('runs no browser spec after a failed build and names the build command as the failure', () => {
    for (const keepGoing of [false, true]) {
      const run = play([SPEC_A, SPEC_B], { failing: [BUILD], keepGoing });
      assert.equal(run.code, 1);
      assert.deepEqual(run.ran, [BUILD], `keepGoing ${keepGoing}`);
      assert.match(run.output, /could not build the site-data program the browser specs and Vitest files below run/);
      assert.match(run.output, /failed:\n {2}node scripts\/packaging\/build-site-data\.mjs\n/);
    }
  });

  it('builds the stale program once before the first Vitest file whose imports reach its staleness check', () => {
    const lint = 'pnpm exec eslint --max-warnings 0 src/map/plain.ts';
    const related = `pnpm exec vitest related --run --passWithNoTests --exclude='tests/contract/**' src/map/flat-layout.ts`;
    const run = play([lint, `pnpm exec vitest run ${PLAIN_TEST}`, related, `pnpm exec vitest run ${LAYOUT_SWEEP}`, SPEC_A]);
    assert.equal(run.code, 0);
    assert.deepEqual(run.ran, [lint, `pnpm exec vitest run ${PLAIN_TEST}`, BUILD, related, `pnpm exec vitest run ${LAYOUT_SWEEP}`, SPEC_A]);
    assert.deepEqual(run.asked, ['/checkout']);
    assert.deepEqual(run.reachRoots, ['/checkout'], 'the import graph is read once per run');
  });

  it('builds nothing for Vitest files that never reach the program, and asks nothing when no file does', () => {
    const plain = play([`pnpm exec vitest run ${PLAIN_TEST}`, `pnpm exec vitest related --run src/map/plain.ts`]);
    assert.deepEqual(plain.asked, []);
    assert.deepEqual(plain.ran, [`pnpm exec vitest run ${PLAIN_TEST}`, 'pnpm exec vitest related --run src/map/plain.ts']);
    const contracts = play(['pnpm exec vitest run tests/contract/names-the-module.contract.test.ts']);
    assert.deepEqual(contracts.asked, [], 'a contract only names the module as text');
    const unused = play(['pnpm test:run'], { reach: { testsReaching: () => ({ unit: [], perf: [] }) } });
    assert.deepEqual(unused.asked, []);
  });

  it('spends no build when the program a Vitest file runs is as new as its sources', () => {
    const run = play([`pnpm exec vitest run ${LAYOUT_TEST}`], { refusal: null });
    assert.deepEqual(run.ran, [`pnpm exec vitest run ${LAYOUT_TEST}`]);
    assert.deepEqual(run.asked, ['/checkout']);
  });

  it('runs no Vitest file that needs the program after a failed build, but still runs the rest', () => {
    const plain = 'pnpm docs:links';
    const run = play([`pnpm exec vitest run ${LAYOUT_TEST}`, SPEC_A, plain], { failing: [BUILD], keepGoing: true });
    assert.equal(run.code, 1);
    assert.deepEqual(run.ran, [plain, BUILD]);
  });

  it('selects Vitest runs the way Vitest does: substring filters, no filter, related paths and chains', () => {
    const runs = (command) => vitestRunsSiteData(command, () => REACH);
    assert.equal(runs('pnpm exec vitest run src/map'), true, 'a folder filter matches the files below it');
    assert.equal(runs('pnpm exec vitest run ./src/map/layout-parity.test.ts'), true);
    assert.equal(runs('pnpm test:run'), true, 'no filter runs every file');
    assert.equal(runs('pnpm exec vitest run src/other'), false);
    assert.equal(runs('pnpm messages:build && pnpm exec vitest related --run src/map/flat-layout.ts'), true);
    assert.equal(runs('pnpm exec vitest related --run src/map/plain.ts'), false);
    let asked = 0;
    assert.equal(vitestRunsSiteData('pnpm lint', () => { asked += 1; return REACH; }), false);
    assert.equal(asked, 0, 'a command that is not Vitest never reads the import graph');
  });

  it('builds the program before a sweep of its readers whenever a file in this checkout lays the map out', () => {
    const laysOut = readTestReach().testsReaching([SITE_DATA_MODULE]).unit.length > 0;
    assert.equal(vitestRunsSiteData(`pnpm exec vitest related --run ${SITE_DATA_MODULE}`, () => readTestReach()), laysOut);
  });

  it('lists the build a copied browser spec needs only while the program is not ready', () => {
    const listing = (refusal) => {
      const output = [];
      runSuggestFocusedChecks({
        argv: ['--', 'src/shared/lib/desktop-shell/desktop-shell.ts'],
        stdout: { write: (text) => output.push(text) },
        spawn() { return { status: 0, stdout: '' }; },
        siteDataRefusal: () => refusal,
      });
      return output.join('');
    };
    assert.ok(listing(NOT_BUILT).includes(`the checks above run the site-data program; build it first: ${NOT_BUILT}`));
    assert.doesNotMatch(listing(null), /site-data/);
  });
});

describe('focused checks --run resumes, batches and keeps going', () => {
  const FILES = {
    'package.json': JSON.stringify({ scripts: { knip: 'node knip.mjs' } }),
    'src/a.ts': 'export const a = 1;\n',
    'src/a.test.ts': "import { a } from './a';\na;\n",
    'src/b.test.ts': 'export {};\n',
    '.gitignore': '/src/entities/docs-vault/data/\n/messages/*.json\n',
  };
  const A = 'pnpm exec vitest run src/a.test.ts';
  const B = 'pnpm exec vitest run src/b.test.ts';
  const KNIP = 'pnpm knip';

  function repository(run) {
    const root = mkdtempSync(join(tmpdir(), 'focused-resume-'));
    try {
      for (const [path, text] of Object.entries(FILES)) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
      }
      const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf-8' });
      git('init', '-q');
      git('add', '.');
      git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
      return run({ root, store: createPassStore(join(root, '.git/atlas-check-passes')) });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  /** Git is real; every check is played: `failing` names test files that fail, `exit` the rest. */
  function runner({ failing = [], exit = {} } = {}) {
    const ran = [];
    const spawn = (command, args, options) => {
      if (command === 'git') return spawnSync(command, args, options);
      ran.push(command);
      const report = /--outputFile\.json=(\S+)/.exec(command)?.[1];
      const files = command.split(' ').filter((token) => /^src\/.*\.test\.ts$/.test(token));
      if (report) {
        const testResults = files.map((file) => ({ name: join(args?.cwd ?? options?.cwd ?? '', file), status: failing.includes(file) ? 'failed' : 'passed' }));
        writeFileSync(report, JSON.stringify({ testResults }));
      }
      const failed = files.some((file) => failing.includes(file));
      return { status: failed ? 1 : exit[command] ?? 0 };
    };
    return { ran, spawn };
  }

  const go = ({ root, store }, play, options = {}) => {
    const output = [];
    const code = runFocusedChecks({
      commands: [{ command: A }, { command: B }, { command: KNIP }],
      // This file runs in CI too, where the runner itself would ignore the records it tests.
      env: {},
      cwd: root, stdout: { write: (text) => output.push(text) }, spawn: play.spawn, scripts: { knip: 'node knip.mjs' }, store,
      ...options,
    });
    return { code, output: output.join('') };
  };
  const fixSpawnCwd = (play, root) => ({ ...play, spawn: (command, args, options) => play.spawn(command, args, { cwd: root, ...options }) });

  it('skips a step that passed on the same inputs and reruns it after its input changes', () => repository((ctx) => {
    const first = fixSpawnCwd(runner(), ctx.root);
    assert.equal(go(ctx, first).code, 0);
    const withoutFlags = (command) => command.split(' ').filter((token) => !token.startsWith('--')).join(' ');
    assert.deepEqual(first.ran.map(withoutFlags), [KNIP, 'pnpm exec vitest run src/a.test.ts src/b.test.ts'], 'static first, both tests in one run');

    const second = fixSpawnCwd(runner(), ctx.root);
    const again = go(ctx, second);
    assert.deepEqual(second.ran, []);
    assert.match(again.output, /skip \(passed just now on the same inputs\): pnpm exec vitest run src\/a\.test\.ts/);

    writeFileSync(join(ctx.root, 'src/a.ts'), 'export const a = 2;\n');
    const third = fixSpawnCwd(runner(), ctx.root);
    go(ctx, third);
    assert.deepEqual(third.ran, [KNIP, A], 'a.test reaches a.ts; b.test does not; knip is keyed on the whole tree');
  }));

  it('never records a failure, runs it first next time, and --fresh ignores the records', () => repository((ctx) => {
    const failing = fixSpawnCwd(runner({ failing: ['src/a.test.ts'] }), ctx.root);
    const failed = go(ctx, failing, { keepGoing: true });
    assert.equal(failed.code, 1);
    assert.match(failed.output, /in this batch, failed: src\/a\.test\.ts/);
    assert.match(failed.output, /1 failed; [^\n]*:\n {2}pnpm exec vitest run src\/a\.test\.ts\n\[/, 'only the file that failed');

    const next = fixSpawnCwd(runner(), ctx.root);
    go(ctx, next);
    assert.equal(next.ran.length, 1, 'knip passed alone and is skipped');
    assert.match(next.ran[0], /src\/a\.test\.ts src\/b\.test\.ts$/,
      'b.test passed inside a batch that exited non-zero, so it was not recorded');

    const fresh = fixSpawnCwd(runner(), ctx.root);
    go(ctx, fresh, { fresh: true });
    assert.equal(fresh.ran.length, 2, 'every step runs again under --fresh');
  }));

  describe('one pass per test file near a change', () => {
    const BESIDE = [{ command: 'pnpm exec vitest run src/a.test.ts src/b.test.ts src/scan.test.ts', eachFile: true }];
    const run = (ctx, play = runner()) => {
      const spy = fixSpawnCwd(play, ctx.root);
      const { output, code } = go(ctx, spy, { commands: BESIDE });
      return { output, code, files: spy.ran.flatMap((command) => command.split(' ').filter((token) => /\.test\.ts$/.test(token))) };
    };
    const withScan = (test) => () => repository((ctx) => {
      writeFileSync(join(ctx.root, 'src/deep.ts'), 'export const deep = 1;\n');
      writeFileSync(join(ctx.root, 'src/a.ts'), "export { deep as a } from './deep';\n");
      writeFileSync(join(ctx.root, 'src/scan.test.ts'), "import { readdirSync } from 'node:fs';\nreaddirSync('docs');\n");
      return test(ctx);
    });

    it('is used again on another branch only while everything the file reads is the same', withScan((ctx) => {
      assert.deepEqual(run(ctx).files, ['src/a.test.ts', 'src/b.test.ts', 'src/scan.test.ts']);
      const same = run(ctx);
      assert.deepEqual(same.files, []);
      assert.match(same.output, /skip 3 of 3 test files near the change: each passed with everything it reads unchanged/);
      // A merge brings a change two imports below a.test.ts, which nothing of this branch names.
      writeFileSync(join(ctx.root, 'src/deep.ts'), 'export const deep = 2;\n');
      const merged = run(ctx);
      assert.deepEqual(merged.files, ['src/a.test.ts', 'src/scan.test.ts'], 'the pass of a.test.ts is stale and refused; b.test.ts reads none of it');
    }));

    it('is refused to a test that scans folders as soon as any file differs', withScan((ctx) => {
      run(ctx);
      writeFileSync(join(ctx.root, 'unrelated.md'), 'new\n');
      assert.deepEqual(run(ctx).files, ['src/scan.test.ts']);
    }));

    it('is not kept when a file changed while the test ran, even one put back afterwards', withScan((ctx) => {
      const play = runner();
      run(ctx, { ...play, spawn: (command, ...rest) => {
        if (command !== 'git') writeFileSync(join(ctx.root, 'src/deep.ts'), 'export const deep = 3;\n');
        return play.spawn(command, ...rest);
      } });
      writeFileSync(join(ctx.root, 'src/deep.ts'), 'export const deep = 1;\n');
      assert.ok(run(ctx).files.includes('src/a.test.ts'));
    }));
  });

  it('stops at the first failure by default and reports every failure with keepGoing', () => repository((ctx) => {
    const stop = fixSpawnCwd(runner({ exit: { [KNIP]: 4 } }), ctx.root);
    const stopped = go(ctx, stop);
    assert.equal(stopped.code, 4);
    assert.deepEqual(stop.ran, [KNIP]);
    assert.match(stopped.output, /The remaining checks did not run/);

    const all = fixSpawnCwd(runner({ exit: { [KNIP]: 4 }, failing: ['src/b.test.ts'] }), ctx.root);
    const kept = go(ctx, all, { keepGoing: true });
    assert.equal(kept.code, 4, 'the first failure\'s exit code');
    assert.match(kept.output, /in this batch, failed: src\/b\.test\.ts;/);
    assert.match(kept.output, /2 failed; [^\n]*:\n {2}pnpm knip\n {2}pnpm exec vitest run src\/b\.test\.ts\n\[/,
      'every failure with the command that reruns just the file that failed');
  }));

  it('reads and writes no record under CI', () => repository((ctx) => {
    go(ctx, fixSpawnCwd(runner(), ctx.root));
    const inCi = fixSpawnCwd(runner(), ctx.root);
    const run = go(ctx, inCi, { env: { CI: 'true' } });
    assert.equal(inCi.ran.length, 2, 'a kept pass is not read');
    assert.match(run.output, /took \d+s; no kept pass was used\n$/);

    writeFileSync(join(ctx.root, 'src/a.ts'), 'export const a = 3;\n');
    go(ctx, fixSpawnCwd(runner(), ctx.root), { env: { CI: 'true' } });
    const local = fixSpawnCwd(runner(), ctx.root);
    go(ctx, local);
    assert.deepEqual(local.ran, [KNIP, A], 'what passed in CI was not kept');
  }));

  it('says what the kept passes saved, from the time each took when it passed', () => repository((ctx) => {
    go(ctx, fixSpawnCwd(runner(), ctx.root));
    const passes = join(ctx.root, '.git/atlas-check-passes/passes');
    for (const name of readdirSync(passes)) {
      const record = JSON.parse(readFileSync(join(passes, name), 'utf8'));
      assert.equal(typeof record.seconds, 'number');
      writeFileSync(join(passes, name), JSON.stringify({ ...record, seconds: 61 }));
    }
    assert.match(go(ctx, fixSpawnCwd(runner(), ctx.root)).output, /took \d+s; 3 kept passes saved about 3m 03s\n$/);
  }));

  it('ends a keep-going run at a failing generator, build or type check, and at nothing else', () => repository((ctx) => {
    const TYPES = 'pnpm typecheck';
    const DOCS = 'pnpm docs-vault:build';
    const BUILD = 'pnpm build:unless-built';
    const PERF = 'pnpm desktop:perf';
    const commands = [{ command: DOCS }, { command: TYPES }, { command: A }, { command: `${BUILD} && ${PERF}` }, { command: 'pnpm build' }];
    const played = (exit) => {
      const all = fixSpawnCwd(runner({ exit }), ctx.root);
      return { ...go(ctx, all, { commands, keepGoing: true, fresh: true }), ran: all.ran };
    };
    for (const [failing, ran] of [[DOCS, [DOCS]], [TYPES, [DOCS, TYPES]], [BUILD, [DOCS, TYPES, A, BUILD]]]) {
      const run = played({ [failing]: 2 });
      assert.deepEqual([run.code, run.ran], [2, ran], failing);
      assert.match(run.output, new RegExp(`the run ended at \`${failing}\``));
    }
    const run = played({ [PERF]: 2 });
    assert.equal(run.ran.at(-1), 'pnpm build', 'the rest still runs');
    assert.match(run.output, /reruns just what failed:\n {2}pnpm build:unless-built && pnpm desktop:perf\n/);
  }));

  it('ends a step that stops printing, names it with its silence, and goes on', { skip: process.platform === 'win32' }, () => repository(({ root }) => {
    const hung = `'${process.execPath}' -e 'setInterval(() => {}, 1000)'`;
    const output = [];
    const code = runFocusedChecks({
      commands: [{ command: hung }, { command: 'true' }], cwd: root, stdout: { write: (text) => output.push(text) },
      scripts: {}, store: null, heavySlots: false, silentLimit: (command) => (command === hung ? 300 : 60_000), keepGoing: true,
    });
    assert.equal(code, SILENT_EXIT);
    assert.match(output.join(''), /\(2\/2\) true\n\[focused-checks\] PASS/);
    assert.ok(output.join('').includes(`just what failed:\n  ${hung}  # ended after 0.3 s without output\n`), output.join(''));
  }));

  it('fails a batched file Vitest did not run, as it fails alone', () => repository((ctx) => {
    const play = runner();
    const partial = { ...play, spawn: (command, args, options) => {
      if (command === 'git') return play.spawn(command, args, options);
      play.ran.push(command);
      const report = /--outputFile\.json=(\S+)/.exec(command)?.[1];
      writeFileSync(report, JSON.stringify({ testResults: [{ name: join(ctx.root, 'src/a.test.ts'), status: 'passed' }] }));
      return { status: 0 };
    } };
    const result = go(ctx, partial, { commands: [{ command: A }, { command: B }] });
    assert.equal(result.code, 1);
    assert.match(result.output, /no test file matched: src\/b\.test\.ts/);
  }));

  it('counts a batch that failed outside any file as a failure of every member', () => repository((ctx) => {
    const play = runner();
    const crashing = { ...play, spawn: (command, args, options) => (command === 'git' ? play.spawn(command, args, options) : (play.ran.push(command), { status: 1 })) };
    const result = go(ctx, crashing, { keepGoing: true, commands: [{ command: A }, { command: B }] });
    assert.match(result.output, /failed outside any one file/);
    const next = fixSpawnCwd(runner(), ctx.root);
    go(ctx, next, { commands: [{ command: A }, { command: B }] });
    assert.equal(next.ran.length, 1, 'neither member was recorded');
  }));

  it('records no member of a batch that exited non-zero, even one its report marks passed', () => repository((ctx) => {
    // An unhandled error is attributed to no file: b.test may have thrown it while its tests passed.
    const play = runner();
    const unhandled = { ...play, spawn: (command, args, options) => {
      if (command === 'git') return play.spawn(command, args, options);
      play.ran.push(command);
      const report = /--outputFile\.json=(\S+)/.exec(command)?.[1];
      const testResults = [['src/a.test.ts', 'failed'], ['src/b.test.ts', 'passed']].map(([file, status]) => ({ name: join(ctx.root, file), status }));
      writeFileSync(report, JSON.stringify({ testResults }));
      return { status: 1 };
    } };
    const result = go(ctx, unhandled, { keepGoing: true, commands: [{ command: A }, { command: B }] });
    assert.equal(result.code, 1);
    const next = fixSpawnCwd(runner(), ctx.root);
    go(ctx, next, { commands: [{ command: A }, { command: B }] });
    assert.equal(next.ran.length, 1);
    assert.match(next.ran[0], /src\/a\.test\.ts src\/b\.test\.ts$/, 'both members run again');
  }));

  const BUILD = 'pnpm docs-vault:build';
  /** A played build that writes `content` into the git-ignored bundle, as the real one does. */
  function building(root, content) {
    const play = fixSpawnCwd(runner(), root);
    const spawn = (command, args, options) => {
      if (command === BUILD) {
        mkdirSync(join(root, 'src/entities/docs-vault/data'), { recursive: true });
        writeFileSync(join(root, 'src/entities/docs-vault/data/content.json'), content);
      }
      return play.spawn(command, args, options);
    };
    return { ...play, spawn };
  }
  const withBuild = { commands: [{ command: KNIP }, { command: B }, { command: BUILD }], scripts: { knip: 'node knip.mjs', 'docs-vault:build': 'node build.mjs' } };

  it('runs a generator before every test and never skips it, even on the same tree', () => repository((ctx) => {
    const first = building(ctx.root, '{"n":1}\n');
    assert.equal(go(ctx, first, withBuild).code, 0);
    assert.equal(first.ran[0], BUILD, 'the generator runs before any check reads its output');

    rmSync(join(ctx.root, 'src/entities/docs-vault'), { recursive: true });
    const fresh = building(ctx.root, '{"n":1}\n');
    const again = go(ctx, fresh, withBuild);
    assert.deepEqual(fresh.ran, [BUILD], 'a worktree without the output builds it; the rest passed on that output');
    assert.match(again.output, /skip \(passed just now on the same inputs\): pnpm knip/);
  }));

  it('reruns a step that reads generated output when the output changes on the same tree', () => repository((ctx) => {
    go(ctx, building(ctx.root, '{"n":1}\n'), withBuild);
    const changed = building(ctx.root, '{"n":2}\n');
    go(ctx, changed, withBuild);
    assert.deepEqual(changed.ran, [BUILD, KNIP],
      'knip is keyed on the tree and the generated output, read after the build wrote it');
  }));
});

describe('per-file outcomes of a batch', () => {
  it('reads Vitest\'s JSON report relative to the checkout', () => {
    const report = JSON.stringify({ testResults: [{ name: '/repo/src/a.test.ts', status: 'passed' }, { name: '/repo/src/b.test.ts', status: 'failed' }] });
    assert.deepEqual([...vitestFileOutcomes(report, '/repo').outcomes], [['src/a.test.ts', true], ['src/b.test.ts', false]]);
    assert.equal(vitestFileOutcomes('not json', '/repo'), null);
  });

  it('reads Node\'s JUnit report and leaves a failure without a file unattributed', () => {
    const report = `<testsuites>
<testcase name="ok" file="/repo/scripts/a&amp;b.test.mjs"/>
<testcase name="bad" file="/repo/scripts/c.test.mjs" failure="1 == 2">
<testcase name="fine" file="/repo/scripts/c.test.mjs"/>
</testsuites>`;
    const parsed = nodeTestFileOutcomes(report, '/repo');
    assert.deepEqual([...parsed.outcomes], [['scripts/a&b.test.mjs', true], ['scripts/c.test.mjs', false]]);
    assert.equal(parsed.unattributed, false);
    assert.equal(nodeTestFileOutcomes('<testsuites><testcase name="load" failure="crash"/></testsuites>', '/repo').unattributed, true);
    assert.equal(nodeTestFileOutcomes('', '/repo'), null);
  });
});

describe('quarantined files', () => {
  const PLANTED_SPEC = 'tests/e2e/agents/first-map-one-press.spec.ts';
  const PLANTED_UNIT = 'src/shared/lib/cn.test.ts';
  const registry = { entries: [{ file: PLANTED_SPEC }, { file: PLANTED_UNIT }] };

  for (const [mode, ...flags] of [['the tests beside the change'], ['every test it reaches', '--wide']]) it(`runs no check for a planted quarantined spec or Vitest file, as CI leaves them out, with ${mode}`, () => {
    const output = [];
    const ran = [];
    const status = runSuggestFocusedChecks({
      argv: ['--run', ...flags, PLANTED_SPEC, PLANTED_UNIT, 'src/shared/lib/cn.ts'],
      stdout: { write: (text) => output.push(text) },
      spawn(command) {
        ran.push(String(command));
        return { status: 0 };
      },
      siteDataRefusal: () => '',
      quarantine: registry,
    });

    assert.equal(status, 0);
    const runners = ran.filter((command) => /playwright test|vitest (?:run|related)|pnpm test:contracts/.test(command));
    assert.ok(runners.length > 0, 'the unquarantined source still runs its Vitest sweep');
    assert.ok(!runners.some((command) => command.includes('playwright') && command.includes(PLANTED_SPEC)), 'the quarantined spec reached Playwright');
    assert.ok(!runners.some((command) => / src\/shared\/lib\/cn\.test\.ts\b/.test(command)), 'the quarantined unit file was named to Vitest');
    for (const sweep of [...(flags.length > 0 ? ['pnpm exec vitest related '] : []), 'pnpm test:contracts']) assert.ok(runners.some((command) => command.startsWith(sweep) && command.includes(`--exclude='${PLANTED_UNIT}'`)), `${sweep}did not exclude the quarantined file`);
    assert.match(output.join(''), /2 quarantined file\(s\) left out/);
  });

  it('keeps the other files a command names and drops a command left with none', () => {
    const { commands, held } = withoutQuarantinedChecks([
      { command: `pnpm exec playwright test ${PLANTED_SPEC} tests/e2e/other.spec.ts`, reason: 'r' },
      { command: `pnpm exec vitest run ${PLANTED_UNIT}`, reason: 'r' },
      { command: 'pnpm lint', reason: 'r' },
    ], registry);

    assert.deepEqual(commands.map((row) => row.command), ['pnpm exec playwright test tests/e2e/other.spec.ts', 'pnpm lint']);
    assert.deepEqual(held, [PLANTED_SPEC, PLANTED_UNIT]);
  });

  it('changes nothing while the registry is empty', () => {
    const rows = [{ command: `pnpm exec playwright test ${PLANTED_SPEC}` }, { command: 'pnpm exec vitest related --run src/a.ts' }];
    assert.deepEqual(withoutQuarantinedChecks(rows, { entries: [] }), { commands: rows, held: [] });
  });
});
