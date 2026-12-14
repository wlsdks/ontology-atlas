import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import {
  CHECK_PROGRAMS_PATH,
  checkIdentity,
  commandWords,
  generateCheckPrograms,
  hookLaneCommands,
  isWordPrefix,
  normalizedWords,
  readCheckProgramInputs,
  scriptCalls,
} from './check-programs.mjs';
import { CHECK_PROGRAMS_INPUTS } from '../lib/check-rules/ci.mjs';
import { importClosure } from '../lib/import-graph/test-reach.mjs';
import { fastCheckPlan } from '../lib/prepush/fast-checks.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const GENERATOR = fileURLToPath(new URL('./check-programs.mjs', import.meta.url));
const inputs = readCheckProgramInputs(ROOT);
const generated = await generateCheckPrograms(inputs);
const committedText = readFileSync(join(ROOT, CHECK_PROGRAMS_PATH), 'utf8');

function withWorkflow(name, text) {
  return { ...inputs, workflowTexts: new Map([...inputs.workflowTexts, [`.github/workflows/${name}`, text]]) };
}

function longestEntryChecks(file, command) {
  const words = normalizedWords(command);
  const match = file.programs
    .filter((program) => isWordPrefix(normalizedWords(program.command), words))
    .sort((a, b) => normalizedWords(b.command).length - normalizedWords(a.command).length)[0];
  return match?.checks ?? null;
}

describe('the committed check programs file', () => {
  it('equals a fresh generation from its inputs; run pnpm ci:programs when it does not', () => {
    assert.equal(committedText, generated);
  });

  it('is the same text when generated twice', async () => {
    assert.equal(await generateCheckPrograms(readCheckProgramInputs(ROOT)), generated);
  });

  it('keeps every rule the reader holds a file to', () => {
    const file = parse(generated);
    assert.equal(file.version, 1);
    const ids = Object.keys(file.checks);
    assert.ok(ids.length > 0, 'the file declares no check');
    assert.ok(file.programs.length > 0, 'the file declares no program');
    for (const [id, name] of Object.entries(file.checks)) {
      assert.match(id, /^[a-z0-9][a-z0-9-]*$/);
      assert.ok(typeof name === 'string' && name.length > 0 && name.length <= 80, id);
    }
    const commands = file.programs.map((program) => normalizedWords(program.command).join('\u0000'));
    assert.equal(new Set(commands).size, commands.length);
    for (const program of file.programs) {
      for (const id of program.checks) assert.ok(ids.includes(id), `${program.command} names unknown ${id}`);
    }
  });
});

describe('which checks share an id', () => {
  const scripts = inputs.packageScripts;

  it('gives pnpm typecheck and pnpm exec tsc -b one id because the script body is tsc -b', () => {
    assert.equal(scripts.typecheck, 'tsc -b');
    assert.equal(checkIdentity('pnpm exec tsc -b', scripts).id, checkIdentity('pnpm typecheck', scripts).id);
  });

  it('keeps CI\'s changed-file Vitest run and the push\'s reached-file run apart', () => {
    const file = parse(generated);
    const ciChanged = checkIdentity("pnpm exec vitest run --changed='origin/main' --exclude='tests/contract/**' --passWithNoTests", scripts).id;
    const pushReached = longestEntryChecks(file, 'node scripts/ci/prepush-unit-plan.mjs --base=abc');
    assert.equal(pushReached.length, 1);
    assert.notEqual(ciChanged, pushReached[0]);
    assert.ok(!longestEntryChecks(file, 'node scripts/ci/run-ci-lane.mjs --lane=unit').includes(pushReached[0]));
  });

  it('never equates one tool run with other arguments', () => {
    assert.notEqual(checkIdentity('cargo test -p a', {}).id, checkIdentity('cargo test -p b', {}).id);
  });

  it('resolves a body only when exactly one script has it', () => {
    const twins = { check: 'tsc -b', 'check:again': 'tsc -b' };
    assert.equal(checkIdentity('pnpm exec tsc -b', twins).name, 'tsc -b');
  });
});

describe('what the CI lanes and the push declare here', () => {
  const file = parse(generated);

  it('lets a check the push runs share its id with the gates lane', () => {
    const gates = longestEntryChecks(file, 'node scripts/ci/run-ci-lane.mjs --lane=gates --base=origin/main');
    const pushTypecheck = longestEntryChecks(file, 'pnpm exec tsc -b');
    assert.deepEqual(pushTypecheck, ['typecheck']);
    assert.ok(gates.includes('typecheck'));
    assert.ok(gates.includes('ci-programs-check'));
  });

  it('does not match one lane through another lane\'s name', () => {
    assert.equal(longestEntryChecks(file, 'node scripts/ci/run-ci-lane.mjs --lane=gate'), null);
  });

  it('gives a wrapped command its checks instead of the wrapper\'s', () => {
    const wrapper = file.programs.find((program) => program.command.startsWith('node scripts/ci/run-with-retry.mjs'));
    const wrapped = longestEntryChecks(file, 'node scripts/registry-snapshots/build-mcp-catalogue.mjs --check-online');
    assert.ok(wrapped.length > 0);
    assert.deepEqual(wrapper.checks, wrapped);
    assert.deepEqual(longestEntryChecks(file, wrapper.command.replaceAll('"', "'")), wrapped);
  });

  it('declares the test-running quarantine runner as a check, not as nothing', () => {
    assert.ok(longestEntryChecks(file, 'node scripts/ci/quarantine.mjs run-unit').length > 0);
  });
});

describe('coverage of script calls', () => {
  it('fails on a workflow line that calls an undeclared script', async () => {
    await assert.rejects(
      generateCheckPrograms(withWorkflow('planted.yml', 'on: push\njobs:\n  a:\n    steps:\n      - run: node scripts/planted/new-check.mjs --strict\n')),
      /planted\.yml: node scripts\/planted\/new-check\.mjs --strict/,
    );
  });

  it('fails on a lane the runner does not know', async () => {
    await assert.rejects(
      generateCheckPrograms(withWorkflow('planted.yml', 'on: push\njobs:\n  a:\n    steps:\n      - run: node scripts/ci/run-ci-lane.mjs --lane=planted\n')),
      /unknown CI lane: planted/,
    );
  });

  it('fails on a table row no workflow or hook calls', async () => {
    const withoutRelease = new Map([...inputs.workflowTexts].filter(([path]) => !path.endsWith('release-macos.yml')));
    await assert.rejects(generateCheckPrograms({ ...inputs, workflowTexts: withoutRelease }), /remove its row from SCRIPT_PROGRAMS/);
  });

  it('fails on a workflow that is not YAML instead of skipping it', async () => {
    await assert.rejects(generateCheckPrograms(withWorkflow('planted.yml', 'jobs: [unclosed\n')), /planted\.yml is not readable YAML/);
  });
});

describe('reading shell text', () => {
  it('finds a call inside a command substitution, past a continuation, and not in a comment', () => {
    const text = [
      '# node scripts/commented.mjs',
      'cargo test $(node scripts/ci/rust-test-crates.mjs --set=all) --doc',
      'report="$(node scripts/verify.mjs "--app=$app")"',
      'node scripts/long.mjs \\',
      '  --flag="a b" | tee out',
    ].join('\n');
    assert.deepEqual(scriptCalls(text), [
      'node scripts/ci/rust-test-crates.mjs --set=all',
      'node scripts/verify.mjs "--app=$app"',
      'node scripts/long.mjs    --flag="a b"',
    ]);
  });

  it('reads a hook lane\'s command whether or not a condition guards it', () => {
    const hook = "touched x && lane typecheck 'pnpm exec tsc -b'\n  lane unit \"$UNIT_COMMAND\"\n# lane old 'x'\nlane() {\n";
    assert.deepEqual(hookLaneCommands(hook), ['pnpm exec tsc -b', '$UNIT_COMMAND']);
  });

  it('removes quotes and keeps a quoted run as one word', () => {
    assert.deepEqual(commandWords(`node x.mjs --label="a b" 'c'`), ['node', 'x.mjs', '--label=a b', 'c']);
  });
});

describe('the pnpm ci:programs:check command', () => {
  function copyInputs() {
    const root = mkdtempSync(join(tmpdir(), 'check-programs-'));
    for (const path of ['.github/workflows', '.githooks', 'package.json']) {
      cpSync(join(ROOT, path), join(root, path), { recursive: true });
    }
    mkdirSync(join(root, '.github'), { recursive: true });
    return root;
  }

  it('passes on the generated file and fails on a hand edit', () => {
    const root = copyInputs();
    try {
      writeFileSync(join(root, CHECK_PROGRAMS_PATH), generated);
      const current = spawnSync(process.execPath, [GENERATOR, '--check'], { cwd: root, encoding: 'utf8' });
      assert.equal(current.status, 0, current.stderr);
      writeFileSync(join(root, CHECK_PROGRAMS_PATH), generated.replace('  typecheck: pnpm typecheck\n', '  typecheck: pnpm typecheck --watch\n'));
      const edited = spawnSync(process.execPath, [GENERATOR, '--check'], { cwd: root, encoding: 'utf8' });
      assert.equal(edited.status, 1);
      assert.match(edited.stderr, /run pnpm ci:programs/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('the push runs this drift test for every input of the file', () => {
  it('names every module the generator imports as an input', () => {
    const modules = [...importClosure(['scripts/ci/check-programs.mjs'], ROOT)];
    assert.ok(modules.length > 1, 'the import closure is empty');
    assert.deepEqual(modules.filter((path) => !CHECK_PROGRAMS_INPUTS.some((pattern) => pattern.test(path))), []);
  });

  for (const path of [
    CHECK_PROGRAMS_PATH,
    '.github/workflows/release-macos.yml',
    '.githooks/pre-push',
    'package.json',
    'scripts/ci/classify-change.mjs',
    'scripts/ci/run-ci-lane.mjs',
    'scripts/lib/check-rules/docs.mjs',
    'scripts/ci/check-programs.mjs',
  ]) {
    it(`selects it when ${path} changes`, () => {
      assert.ok(fastCheckPlan([path], { cwd: ROOT }).nodeFiles.includes('scripts/ci/check-programs.test.mjs'));
    });
  }
});
