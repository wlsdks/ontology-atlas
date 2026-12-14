import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { declaredChecks, readCheckPrograms } from './check-programs-file';
import { shellCommands } from './shell-commands';

const FIXTURES = join(__dirname, '../../../../../tests/fixtures/harness-checks-path');
const PATH = '.github/check-programs.yml';
const fixture = (name: string) => ({ path: PATH, text: readFileSync(join(FIXTURES, name), 'utf8') });
const valid = readCheckPrograms(fixture('check-programs.valid.yml'));
const wordsOf = (text: string) => shellCommands(text)[0].words;

describe('readCheckPrograms', () => {
  it('reads a valid file and ignores keys it does not know', () => {
    expect(valid.state).toBe('read');
    if (valid.state !== 'read') return;
    expect(valid.checks.get('typecheck')).toBe('pnpm typecheck');
    expect(valid.programs).toHaveLength(5);
  });

  it('is absent when the repository has no file', () => {
    expect(readCheckPrograms(null)).toEqual({ state: 'absent' });
  });

  it('refuses a whole file whose entry lists an id it does not declare', () => {
    expect(readCheckPrograms(fixture('check-programs.invalid.yml'))).toEqual({ state: 'unreadable', path: PATH });
  });

  it.each([
    ['another version', 'version: 2\nchecks: {}\nprograms: []\n'],
    ['no version', 'checks: {}\nprograms: []\n'],
    ['an id with capitals', 'version: 1\nchecks:\n  TypeCheck: tsc\nprograms: []\n'],
    ['an empty name', 'version: 1\nchecks:\n  typecheck: ""\nprograms: []\n'],
    ['a name over 2000 characters', `version: 1\nchecks:\n  typecheck: ${'x'.repeat(2001)}\nprograms: []\n`],
    ['a command listed twice', 'version: 1\nchecks: {}\nprograms:\n  - command: node a.mjs\n    checks: []\n  - command: npx  node a.mjs\n    checks: []\n'],
    ['an entry with no command', 'version: 1\nchecks: {}\nprograms:\n  - checks: []\n'],
    ['an entry with no checks list', 'version: 1\nchecks: {}\nprograms:\n  - command: node a.mjs\n'],
    ['programs that are not a list', 'version: 1\nchecks: {}\nprograms: {}\n'],
    ['YAML that does not parse', 'version: 1\nchecks: [\n'],
    ['a duplicate key', 'version: 1\nchecks:\n  a: x\n  a: y\nprograms: []\n'],
  ])('refuses a file with %s', (_case, text) => {
    expect(readCheckPrograms({ path: PATH, text })).toEqual({ state: 'unreadable', path: PATH });
  });

  it('refuses an alias bomb instead of expanding it', () => {
    const levels = ['a: &a ["x","x","x","x","x","x","x","x","x"]'];
    for (let level = 1; level < 9; level += 1) {
      const previous = String.fromCharCode(96 + level);
      const name = String.fromCharCode(97 + level);
      levels.push(`${name}: &${name} [${Array(9).fill(`*${previous}`).join(',')}]`);
    }
    const text = `version: 1\n${levels.join('\n')}\nchecks: {}\nprograms: []\n`;
    expect(readCheckPrograms({ path: PATH, text })).toEqual({ state: 'unreadable', path: PATH });
  });
});

describe('declaredChecks', () => {
  it('matches an entry whose tokens prefix the command, the longest entry winning', () => {
    expect(declaredChecks(valid, wordsOf('node scripts/ci/run-ci-lane.mjs --lane=gates --base="${PLAN_BASE}"'))).toEqual([
      'typecheck',
      'check-tokens',
    ]);
    expect(declaredChecks(valid, wordsOf('node scripts/ci/run-ci-lane.mjs --lane=perf'))).toEqual([]);
  });

  it('never matches a lane whose name only starts the same', () => {
    expect(declaredChecks(valid, wordsOf('node scripts/ci/run-ci-lane.mjs --lane=gatesx'))).toEqual([]);
    const narrow = readCheckPrograms({
      path: PATH,
      text: 'version: 1\nchecks:\n  t: tsc\nprograms:\n  - command: node run.mjs --lane=gate\n    checks: [t]\n',
    });
    expect(declaredChecks(narrow, wordsOf('node run.mjs --lane=gates'))).toBeNull();
  });

  it('normalizes runner prefixes, spacing and quotes on both sides', () => {
    expect(declaredChecks(valid, wordsOf('node   "scripts/ci/prepush-unit-plan.mjs" --base=x'))).toEqual(['unit-reached']);
    expect(declaredChecks(valid, wordsOf('pnpm exec tsc -b'))).toEqual(['typecheck']);
  });

  it('declares nothing when the file is absent, unreadable or silent about the command', () => {
    expect(declaredChecks(readCheckPrograms(null), wordsOf('tsc -b'))).toBeNull();
    expect(declaredChecks(readCheckPrograms(fixture('check-programs.invalid.yml')), wordsOf('tsc -b'))).toBeNull();
    expect(declaredChecks(valid, wordsOf('cargo test'))).toBeNull();
  });
});
