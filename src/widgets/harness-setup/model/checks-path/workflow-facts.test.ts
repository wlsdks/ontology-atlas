import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { classifyCommand, shellCommands, usesCommand } from './shell-commands';
import { jobCondition, MAX_CONDITION_LENGTH, withoutOuterParens, workflowFacts, type WorkflowFacts } from './workflow-facts';

const FIXTURES = join(__dirname, '../../../../../tests/fixtures/harness-checks-path/workflows');
const reader = {
  commands: (text: string) =>
    shellCommands(text).map((command) => classifyCommand(command, { checkScripts: new Set<string>(), declare: () => null })),
  uses: usesCommand,
};
const read = (path: string, text: string) => workflowFacts(path, text, reader);
const fixture = (name: string) => read(`.github/workflows/${name}`, readFileSync(join(FIXTURES, name), 'utf8'));

function readable(facts: WorkflowFacts) {
  if (!facts.readable) throw new Error('expected a readable workflow');
  return facts;
}

describe('workflowFacts', () => {
  it('keeps `on` a key under YAML 1.2, never the boolean true', () => {
    expect([...readable(read('a.yml', 'on: push\njobs: {}\n')).triggers.keys()]).toEqual(['push']);
    expect([...readable(read('a.yml', 'on: [push, pull_request]\njobs: {}\n')).triggers.keys()]).toEqual(['push', 'pull_request']);
  });

  it('reads trigger filters as written', () => {
    const facts = readable(fixture('path-filters.yml'));
    expect(facts.triggers.get('pull_request')).toMatchObject({
      paths: ['src-tauri/**', 'mcp/**', 'rust-toolchain.toml'],
      pathsIgnore: ['docs/**'],
      branches: null,
    });
  });

  it('marks YAML that does not parse unreadable, and nothing else about it', () => {
    expect(fixture('unreadable.yml')).toEqual({ path: '.github/workflows/unreadable.yml', file: 'unreadable.yml', readable: false });
  });

  it('refuses an alias bomb instead of expanding it', () => {
    const levels = ['a: &a [x, x, x, x, x, x, x, x, x]'];
    for (let level = 1; level < 9; level += 1) {
      const previous = String.fromCharCode(96 + level);
      const name = String.fromCharCode(97 + level);
      levels.push(`${name}: &${name} [${Array(9).fill(`*${previous}`).join(', ')}]`);
    }
    expect(read('bomb.yml', `${levels.join('\n')}\non: push\njobs: {}\n`).readable).toBe(false);
  });

  it('reads each job: name, runner, commands, local actions and reusable workflows', () => {
    const facts = readable(fixture('marks.yml'));
    const job = (id: string) => facts.jobs.find((entry) => entry.id === id)!;
    expect(job('types')).toMatchObject({ name: 'Types', runsOn: ['ubuntu-latest'], condition: null });
    expect(job('partly').commands.map((command) => command.written)).toEqual(['pnpm exec tsc -b', 'cargo clippy --workspace -- -D warnings']);
    expect(job('setup-only').commands).toEqual([]);
    expect(job('composite').commands).toMatchObject([{ kind: 'script', script: 'uses ./.github/actions/setup-playwright' }]);
    const caller = readable(read('a.yml', 'on: push\njobs:\n  publish:\n    uses: owner/repo/.github/workflows/p.yml@v1\n'));
    expect(caller.jobs[0].commands).toMatchObject([{ kind: 'script', script: 'uses owner/repo/.github/workflows/p.yml@v1' }]);
  });

  it('lists a published action that checks the code, and none that prepares or reports', () => {
    const steps = ['actions/checkout@v4', 'actions/setup-go@v5', 'golangci/golangci-lint-action@v8', 'github/codeql-action/analyze@v3', 'dorny/test-reporter@v2'];
    const facts = readable(read('a.yml', `on: push\njobs:\n  static:\n    steps:\n${steps.map((uses) => `      - uses: ${uses}\n`).join('')}`));
    expect(facts.jobs[0].commands.map((command) => command.written)).toEqual(['uses: golangci/golangci-lint-action@v8', 'uses: github/codeql-action/analyze@v3']);
  });

  it('spells a matrix value into the job name and its runner', () => {
    const matrix = readable(fixture('marks.yml')).jobs.find((entry) => entry.id === 'matrix')!;
    expect(matrix.name).toBe('Unit 1–3/3');
    expect(matrix.runsOn).toEqual(['ubuntu-latest']);
    const include = readable(
      read(
        'a.yml',
        'on: push\njobs:\n  build:\n    runs-on: ${{ matrix.runner }}\n    strategy:\n      matrix:\n        include:\n          - runner: macos-15\n          - runner: windows-2022\n    steps: []\n',
      ),
    );
    expect(include.jobs[0].runsOn).toEqual(['macos-15', 'windows-2022']);
  });
});

describe('jobCondition', () => {
  it.each([
    ["github.event_name == 'push'", { only: ['push'], except: [] }, null],
    ["${{ github.event_name != 'push' }}", { only: null, except: ['push'] }, null],
    ["${{ !cancelled() }}", { only: null, except: [] }, null],
    ["always() && github.event_name == 'pull_request'", { only: ['pull_request'], except: [] }, null],
    [
      "${{ (github.event_name == 'push' || github.event_name == 'workflow_dispatch') && github.event.pull_request.draft == false }}",
      { only: ['push', 'workflow_dispatch'], except: [] },
      'github.event.pull_request.draft == false',
    ],
    [
      "github.event_name != 'pull_request' || github.event.pull_request.draft == false",
      { only: null, except: [] },
      "github.event_name != 'pull_request' || github.event.pull_request.draft == false",
    ],
    ["github.repository == 'owner/repo'", { only: null, except: [] }, "github.repository == 'owner/repo'"],
    ["'push' == github.event_name && contains(github.ref, 'main')", { only: ['push'], except: [] }, "contains(github.ref, 'main')"],
  ])('reads %s as an event rule and a remaining condition', (text, events, condition) => {
    expect(jobCondition(text)).toEqual({ events, condition });
  });

  it('strips nested outer parentheses in work linear in their number', () => {
    const layers = 500_000;
    const text = `${'('.repeat(layers)}a${')'.repeat(layers)}`;
    const work = { scanned: 0 };
    expect(withoutOuterParens(text, work)).toBe('a');
    expect(work.scanned).toBeLessThanOrEqual(2 * text.length);
  });

  it('keeps (a) || (b) as written', () => {
    expect(withoutOuterParens(' (a) || (b) ')).toBe('(a) || (b)');
    expect(withoutOuterParens("(a == '(') || (b == ')')")).toBe("(a == '(') || (b == ')')");
    expect(withoutOuterParens("(contains(x, ')'))")).toBe("contains(x, ')')");
    expect(withoutOuterParens('( (a) )')).toBe('a');
  });

  it('quotes a condition past the length it reads, applying no event rule from it', () => {
    const long = `github.event_name == 'push' && ${'x'.repeat(MAX_CONDITION_LENGTH)}`;
    const { events, condition } = jobCondition(long);
    expect(events).toEqual({ only: null, except: [] });
    expect(condition!.length).toBeLessThanOrEqual(MAX_CONDITION_LENGTH + 1);
  });

  it('applies no rule when the job has no condition', () => {
    expect(jobCondition(undefined)).toEqual({ events: { only: null, except: [] }, condition: null });
  });
});
