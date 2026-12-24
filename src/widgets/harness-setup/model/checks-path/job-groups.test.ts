import { describe, expect, it } from 'vitest';

import type { CommandFact, HostSystem, JobVerdict } from './checks-path-types';
import { groupByMark, jobVerdict, localChecks, systemOf } from './job-groups';
import { classifyCommand, shellCommands } from './shell-commands';

type Declarations = Readonly<Record<string, readonly string[]>>;

function facts(text: string, declarations: Declarations = {}): CommandFact[] {
  return shellCommands(text).map((command) =>
    classifyCommand(command, {
      checkScripts: new Set(['lint']),
      declare: (words) => declarations[words.join(' ')] ?? null,
    }),
  );
}

const PRE_PUSH = ["lane typecheck 'pnpm exec tsc -b'", "lane crates 'cargo test -p a'", 'node scripts/plan.mjs --base=x'].join('\n');
const CHECK_NAMES = new Map([
  ['typecheck', 'pnpm typecheck'],
  ['unit-reached', 'Unit tests the change reaches'],
  ['contracts', 'Contract tests'],
]);

function verdict(
  ciText: string,
  { runsOn = ['ubuntu-latest'], host = 'macos', declarations = {}, prePush = PRE_PUSH }: {
    runsOn?: string[];
    host?: HostSystem;
    declarations?: Declarations;
    prePush?: string;
  } = {},
): JobVerdict | null {
  const local = localChecks([{ where: 'pre-push', commands: facts(prePush, declarations) }], CHECK_NAMES);
  return jobVerdict({ commands: facts(ciText, declarations), runsOn }, local, host, CHECK_NAMES);
}

describe('jobVerdict (criterion 4)', () => {
  it('groups a job Also before push when pre-push runs the same command line after normalization', () => {
    expect(verdict('npx  tsc -b')).toMatchObject({
      mark: 'local',
      localChecks: [{ label: 'tsc', where: 'pre-push' }],
      ciOnlyChecks: [],
    });
  });

  it('groups the same tool with other arguments Only in CI and notes it, never matching by tool name', () => {
    expect(verdict('cargo test -p b')).toMatchObject({
      mark: 'ciOnly',
      ciOnlyChecks: [{ label: 'cargo test', tool: 'rustTests' }],
      sameToolOtherArgs: ['cargo test'],
    });
    expect(verdict('pnpm exec tsc -p other')).toMatchObject({ mark: 'ciOnly', sameToolOtherArgs: ['tsc'] });
  });

  it('puts a check it cannot read Only in CI when nothing runs locally, and Cannot tell once something does', () => {
    const ci = { commands: facts('go test ./...'), runsOn: ['ubuntu-latest'] };
    expect(jobVerdict(ci, localChecks([], CHECK_NAMES), 'macos', CHECK_NAMES)).toMatchObject({ mark: 'ciOnly', ciOnlyChecks: [{ label: 'go test' }], unreadScripts: [] });
    expect(verdict('go test ./...')).toMatchObject({ mark: 'cantTell', unreadScripts: ['go test'] });
  });

  it('groups a job on another system than this computer Only in CI', () => {
    expect(verdict('npx tsc -b', { runsOn: ['windows-2022'] })).toMatchObject({ mark: 'ciOnly', otherSystems: ['windows-2022'] });
    expect(verdict('npx tsc -b', { runsOn: ['macos-15'], host: 'windows' })).toMatchObject({ mark: 'ciOnly', otherSystems: ['macos-15'] });
    expect(verdict('npx tsc -b', { runsOn: ['ubuntu-latest'], host: 'macos' })).toMatchObject({ mark: 'local', otherSystems: [] });
    expect(verdict('npx tsc -b', { runsOn: ['windows-2022'], host: 'unknown' })).toMatchObject({ mark: 'local' });
  });

  it('groups a job that only runs a script nothing local runs as Can\'t tell', () => {
    expect(verdict('node scripts/x.mjs')).toMatchObject({ mark: 'cantTell', unreadScripts: ['scripts/x.mjs'] });
  });

  it('counts a script that pre-push runs by the same path as run before CI', () => {
    expect(verdict('node ./scripts/plan.mjs --base=y')).toMatchObject({ mark: 'local', localChecks: [{ label: 'scripts/plan.mjs' }] });
  });

  it('groups a job Partly before push when some checks run before push and others only in CI', () => {
    expect(verdict('pnpm exec tsc -b\ncargo clippy --workspace')).toMatchObject({
      mark: 'partlyLocal',
      localChecks: [{ label: 'tsc', where: 'pre-push' }],
      ciOnlyChecks: [{ label: 'cargo clippy', tool: 'rustLint' }],
    });
  });

  it('keeps Can\'t tell when a matched check sits beside a script Atlas does not read', () => {
    expect(verdict('pnpm exec tsc -b\nnode scripts/x.mjs')).toMatchObject({ mark: 'cantTell', unreadScripts: ['scripts/x.mjs'] });
  });

  it('lists no job that runs no check (setup lines or scripts declared to check nothing)', () => {
    expect(verdict('corepack enable\npnpm install --frozen-lockfile')).toBeNull();
    expect(verdict('node scripts/ci/classify-change.mjs', { declarations: { 'node scripts/ci/classify-change.mjs': [] } })).toBeNull();
  });

  it('matches declared checks by id, naming them from the file', () => {
    const declarations = {
      'node scripts/plan.mjs --base=x': ['unit-reached'],
      'node scripts/ci/run-ci-lane.mjs --lane=unit': ['unit-reached', 'contracts'],
    };
    expect(verdict('node scripts/ci/run-ci-lane.mjs --lane=unit', { declarations })).toMatchObject({
      mark: 'partlyLocal',
      localChecks: [{ label: 'Unit tests the change reaches', where: 'pre-push' }],
      ciOnlyChecks: [{ label: 'Contract tests' }],
    });
  });

  it('never equates a declared check with a tool command of the same name', () => {
    const declarations = { 'node scripts/ci/run-ci-lane.mjs --lane=gates': ['typecheck'] };
    expect(verdict('node scripts/ci/run-ci-lane.mjs --lane=gates', { declarations })).toMatchObject({
      mark: 'ciOnly',
      ciOnlyChecks: [{ label: 'pnpm typecheck' }],
      sameToolOtherArgs: [],
    });
  });

  it('counts each check once per job', () => {
    expect(verdict('pnpm exec tsc -b\nnpx tsc -b')?.localChecks).toHaveLength(1);
  });
});

describe('jobVerdict: arguments are part of what a check is', () => {
  const scripts = (text: string) =>
    shellCommands(text).map((command) => classifyCommand(command, { checkScripts: new Set(['test', 'test:e2e', 'lint']), declare: () => null }));
  const judge = (prePush: string, ci: string) =>
    jobVerdict({ commands: scripts(ci), runsOn: ['ubuntu-latest'] }, localChecks([{ where: 'pre-push', commands: scripts(prePush) }], new Map()), 'macos', new Map());

  it.each([
    ['node scripts/check.mjs --lane=types', 'node scripts/check.mjs --lane=all', 'cantTell'],
    ['pnpm test -- src/one.test.ts', 'pnpm test', 'ciOnly'],
    ['pnpm test:e2e --grep smoke', 'pnpm test:e2e', 'ciOnly'],
  ])('never matches %s before push with %s in CI', (prePush, ci, mark) => {
    const result = judge(prePush, ci);
    expect(result).toMatchObject({ mark, localChecks: [] });
    expect(result?.sameToolOtherArgs).toHaveLength(1);
  });

  it('matches the same script with the same arguments, whichever runner calls it', () => {
    expect(judge('npm run test:e2e -- --grep smoke', 'pnpm test:e2e --grep smoke')).toMatchObject({ mark: 'local' });
    expect(judge('pnpm run lint', 'yarn lint')).toMatchObject({ mark: 'local' });
  });

  it('drops only a per-run argument before comparing', () => {
    expect(judge('node scripts/plan.mjs --lane=unit "--base=$MERGE_BASE"', 'node scripts/plan.mjs --lane=unit --base=origin/main')).toMatchObject({ mark: 'local' });
    expect(judge('pnpm test -- --shard=$N --project=unit', 'pnpm test -- --shard=1/3 --project=unit')).toMatchObject({ mark: 'local' });
  });

  it.each([
    ['fixed arguments after a per-run one', 'node scripts/check.mjs "--base=$B" --lane=types', 'node scripts/check.mjs --base=origin/main --lane=all'],
    ['fixed arguments after a per-run one', 'pnpm test -- "--changed=$B" --project=unit', 'pnpm test -- --changed=origin/main --project=e2e'],
    ['a variable subset of the full run', 'pnpm test -- "$FILES"', 'pnpm test'],
    ['a variable argument', 'node scripts/check.mjs $LANE', 'node scripts/check.mjs'],
    ['a variable argument', 'pytest -q $ARGS', 'pytest -q'],
    ['a matrix value', 'pnpm test', 'pnpm test -- ${{ matrix.project }}'],
    ['a runner flag before the script', 'pnpm test', 'pnpm -r test'],
    ['a runner flag value before the script', 'pnpm --filter web test', 'pnpm --filter api test'],
    ['a `--` pnpm passes through', 'pnpm test -- --grep smoke', 'pnpm test --grep smoke'],
    ['a flag npm swallows', 'pnpm test --grep smoke', 'npm run test --grep smoke'],
    ['the same flag npm swallows on both sides', 'npm run test --grep smoke', 'npm run test --grep smoke'],
    ['a make flag before the target', 'make test', 'make -C sub test'],
  ])('never matches %s: %s before push with %s in CI, and notes it', (_case, prePush, ci) => {
    const result = judge(prePush, ci);
    expect(result?.mark).not.toBe('local');
    expect(result?.mark).not.toBe('partlyLocal');
    expect(result?.localChecks).toEqual([]);
    expect(result?.sameToolOtherArgs).toHaveLength(1);
  });

  it('matches the arguments npm passes after `--` with the ones pnpm passes directly', () => {
    expect(judge('npm run test -- a', 'pnpm test a')).toMatchObject({ mark: 'local' });
    expect(judge('npm test -- a', 'pnpm test a')).toMatchObject({ mark: 'local' });
    expect(judge('pnpm --filter web test', 'pnpm --filter web test')).toMatchObject({ mark: 'local' });
    expect(judge('pnpm test -- ${{ matrix.project }}', 'pnpm test -- ${{ matrix.project }}')).toMatchObject({ mark: 'local' });
  });

  it('never calls a job run before push when CI also runs a program whose quoted argument looks like words', () => {
    expect(judge('pnpm test', 'pnpm test\npytest -m "not slow"')).toMatchObject({ mark: 'cantTell', unreadScripts: ['pytest -m'] });
    expect(judge('pnpm test', 'pytest -m "not integration"')).toMatchObject({ mark: 'cantTell' });
  });
});

describe('jobVerdict: a tool outside the fixed table', () => {
  it.each(['go test ./...', 'pytest', 'mvn -B test', './gradlew test', 'bundle exec rspec'])('lists a job that runs %s as Can\'t tell', (run) => {
    expect(verdict(run)).toMatchObject({ mark: 'cantTell', unreadScripts: [expect.any(String)] });
  });

  it('counts it as run before push when pre-push runs the same command', () => {
    expect(verdict('pytest -q', { prePush: 'pytest -q' })).toMatchObject({ mark: 'local' });
  });

  it('still lists no job that only sets up or builds', () => {
    expect(verdict('go build ./...\ncargo build --release\npnpm build\npnpm desktop:build')).toBeNull();
  });
});

describe('groupByMark', () => {
  it('orders groups by the mark list and leaves out a group with no jobs', () => {
    const row = (mark: JobVerdict['mark'], id: string) => ({ id, verdict: { mark } as JobVerdict });
    const groups = groupByMark([row('cantTell', 'a'), row('ciOnly', 'b'), row('partlyLocal', 'c'), row('ciOnly', 'd')]);
    expect(groups.map((group) => [group.mark, group.rows.map((entry) => entry.id)])).toEqual([
      ['ciOnly', ['b', 'd']],
      ['partlyLocal', ['c']],
      ['cantTell', ['a']],
    ]);
  });
});

describe('systemOf', () => {
  it.each([
    ['windows-2022', 'windows'],
    ['macos-15', 'macos'],
    ['ubuntu-latest', 'linux'],
    ['self-hosted', 'unknown'],
  ])('reads %s as %s', (label, system) => {
    expect(systemOf(label)).toBe(system);
  });
});
