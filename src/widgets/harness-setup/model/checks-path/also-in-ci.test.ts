import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { alsoInCi } from './also-in-ci';
import { buildChecksPath } from './build-checks-path';
import type { ChecksPathInput, CommandRow } from './checks-path-types';

const FIXTURES = join(__dirname, '../../../../../tests/fixtures/harness-checks-path');
const workflowTexts = new Map(
  readdirSync(join(FIXTURES, 'workflows')).map((file) => [`.github/workflows/${file}`, readFileSync(join(FIXTURES, 'workflows', file), 'utf8')]),
);

function input(overrides: Partial<ChecksPathInput> = {}): ChecksPathInput {
  return {
    gitHookTexts: new Map([['pre-push', readFileSync(join(FIXTURES, 'pre-push'), 'utf8')]]),
    workflowTexts,
    checkScriptCommands: new Map(),
    agentHookCommands: [],
    checkProgramsFile: null,
    host: 'macos',
    editCount: 0,
    ...overrides,
  };
}

/** Each Push command as written, with its answer: the state, and the jobs that run it. */
function answers(path: ReturnType<typeof buildChecksPath>) {
  const marks = alsoInCi(path);
  const rows = path.stages.find((stage) => stage.id === 'push')!.groups.flatMap((group) => group.rows).filter((row): row is CommandRow => row.kind === 'command');
  return Object.fromEntries(
    rows.map((row) => {
      const answer = marks.get(row.id);
      return [row.command.written, answer ? [answer.state, ...(answer.state === 'ci' ? answer.jobs.map((job) => job.id) : [])] : null];
    }),
  );
}

describe('alsoInCi', () => {
  it('names the jobs that run a check with the same words, and marks a check no job runs as local', () => {
    const found = answers(buildChecksPath(input()));
    expect(found['pnpm exec tsc -b']?.[0]).toBe('ci');
    expect(found['pnpm exec tsc -b']).toContain('job:.github/workflows/pull-request.yml#build');
    // `cargo test -p b` in CI is the same tool with other arguments: not the same check.
    expect(found["cargo test -p a"]).toEqual(['local']);
  });

  it('cannot tell for a script Atlas does not read that no job runs as written', () => {
    const found = answers(buildChecksPath(input()));
    expect(found['node scripts/ci/prepush-unit-plan.mjs "--base=$MERGE_BASE"']).toEqual(['cantTell']);
  });

  it('answers nothing for a repository with no workflow', () => {
    expect(alsoInCi(buildChecksPath(input({ workflowTexts: new Map() }))).size).toBe(0);
  });
});
