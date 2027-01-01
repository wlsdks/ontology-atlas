import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { buildChecksPath } from './build-checks-path';
import type { ChecksPath, ChecksPathInput, JobRow, PathStage, PathStageId, WorkflowRow } from './checks-path-types';

const FIXTURES = join(__dirname, '../../../../../tests/fixtures/harness-checks-path');
const workflowTexts = new Map(
  readdirSync(join(FIXTURES, 'workflows')).map((file) => [`.github/workflows/${file}`, readFileSync(join(FIXTURES, 'workflows', file), 'utf8')]),
);

function input(overrides: Partial<ChecksPathInput> = {}): ChecksPathInput {
  return {
    gitHookTexts: new Map([
      ['pre-push', readFileSync(join(FIXTURES, 'pre-push'), 'utf8')],
      ['pre-commit', '#!/bin/sh\npnpm lint\n'],
      ['post-merge', '#!/bin/sh\npnpm install\n'],
      ['commit-msg-language.mjs', 'export {}\n'],
    ]),
    workflowTexts,
    checkScriptCommands: new Map([['lint', 'eslint .']]),
    agentHookCommands: [],
    checkProgramsFile: null,
    host: 'macos',
    editCount: 3,
    ...overrides,
  };
}

const stage = (path: ChecksPath, id: PathStageId): PathStage => path.stages.find((entry) => entry.id === id)!;
const groupIds = (found: PathStage) => found.groups.map((group) => group.id);
const rowsOf = (found: PathStage, group: string) => found.groups.find((entry) => entry.id === group)?.rows ?? [];
const jobIn = (found: PathStage, group: string) => rowsOf(found, group).map((row) => (row as JobRow).id);

describe('buildChecksPath', () => {
  const path = buildChecksPath(input());

  it('draws the five stages in order, Edit counted by the hook list', () => {
    expect(path.stages.map((entry) => [entry.id, entry.zone])).toEqual([
      ['edit', 'local'],
      ['commit', 'local'],
      ['push', 'local'],
      ['pullRequest', 'ci'],
      ['merged', 'ci'],
    ]);
    expect(stage(path, 'edit')).toMatchObject({ count: 3, groups: [], empty: false });
  });

  it('counts commit-time Git hooks in Commit, lists after-pull hooks last and draws no helper file', () => {
    const commit = stage(path, 'commit');
    expect(commit.count).toBe(1);
    expect(groupIds(commit)).toEqual(['commit', 'afterPull']);
    expect(rowsOf(commit, 'afterPull').map((row) => row.id)).toEqual(['hook:.githooks/post-merge']);
    expect(JSON.stringify(commit)).not.toContain('commit-msg-language.mjs');
  });

  it('lists the pre-push hook, the checks it runs and the scripts it calls, counting the commands', () => {
    const push = stage(path, 'push');
    expect(groupIds(push)).toEqual(['hook', 'checks', 'scripts']);
    expect(push.count).toBe(5);
    const names = (group: string) => rowsOf(push, group).map((row) => (row.kind === 'command' ? row.command.name : row.kind));
    expect(names('checks')).toEqual(['tsc', 'eslint', 'cargo test']);
    expect(names('scripts')).toEqual(['prepush-unit-plan.mjs', 'docs-vault:build']);
    expect(rowsOf(push, 'checks')[0]).toMatchObject({ hook: 'pre-push', hookPath: '.githooks/pre-push' });
  });

  it('groups Pull request jobs by mark and counts Only in CI on the path', () => {
    const pullRequest = stage(path, 'pullRequest');
    expect(groupIds(pullRequest)).toEqual(['ciOnly', 'partlyLocal', 'local', 'cantTell', 'unreadable']);
    expect(jobIn(pullRequest, 'local')).toEqual(
      expect.arrayContaining(['job:.github/workflows/marks.yml#types', 'job:.github/workflows/pull-request.yml#build']),
    );
    expect(jobIn(pullRequest, 'ciOnly')).toEqual(
      expect.arrayContaining([
        'job:.github/workflows/marks.yml#rust-tests',
        'job:.github/workflows/marks.yml#windows',
        'job:.github/workflows/target-and-queue.yml#lint',
      ]),
    );
    expect(jobIn(pullRequest, 'partlyLocal')).toEqual(['job:.github/workflows/marks.yml#partly']);
    expect(jobIn(pullRequest, 'cantTell')).toEqual(['job:.github/workflows/marks.yml#scripts-only', 'job:.github/workflows/marks.yml#composite']);
    expect(pullRequest.onlyCiCount).toBe(rowsOf(pullRequest, 'ciOnly').length);
  });

  it('lists no job that runs no check, and only jobs whose event rule lets them run on a pull request', () => {
    const pullRequest = stage(path, 'pullRequest');
    const listed = pullRequest.groups.flatMap((group) => group.rows.map((row) => row.id));
    expect(listed).not.toContain('job:.github/workflows/marks.yml#setup-only');
    expect(listed).not.toContain('job:.github/workflows/job-conditions.yml#push-only');
    expect(listed).not.toContain('job:.github/workflows/job-conditions.yml#canary');
    expect(listed).toContain('job:.github/workflows/job-conditions.yml#not-push');
    const counted = pullRequest.groups.filter((group) => group.id !== 'unreadable').flatMap((group) => group.rows);
    expect(pullRequest.count).toBe(counted.length);
  });

  it('keeps a job with another condition in place and quotes it', () => {
    const jobs = stage(path, 'pullRequest').groups.flatMap((group) => group.rows);
    const condition = (id: string) => (jobs.find((row) => row.id === `job:.github/workflows/job-conditions.yml#${id}`) as JobRow).condition;
    expect(condition('other')).toBe("github.repository == 'owner/repo'");
    // A status check alone says nothing about which pull requests run the job.
    expect(condition('status')).toBeNull();
  });

  it('shows an unreadable workflow in place and keeps every other workflow', () => {
    for (const id of ['pullRequest', 'merged'] as const) {
      const rows = rowsOf(stage(path, id), 'unreadable') as WorkflowRow[];
      expect(rows.map((row) => [row.path, row.readable])).toEqual([['.github/workflows/unreadable.yml', false]]);
    }
    const repaired = buildChecksPath(
      input({ workflowTexts: new Map([...workflowTexts].filter(([workflowPath]) => !workflowPath.endsWith('unreadable.yml'))) }),
    );
    expect(groupIds(stage(repaired, 'pullRequest'))).not.toContain('unreadable');
    expect(stage(repaired, 'pullRequest').count).toBe(stage(path, 'pullRequest').count);
  });

  it('lists After merge workflows On main and Release or by hand, counting each workflow once', () => {
    const merged = stage(path, 'merged');
    const files = (group: string) => rowsOf(merged, group).map((row) => (row as WorkflowRow).file);
    expect(files('onMain')).toEqual(['job-conditions.yml', 'pull-request.yml', 'push-any.yml', 'push-main-and-tags.yml', 'schedule.yml']);
    expect(files('release')).toEqual(['call-only.yml', 'dispatch-only.yml', 'push-main-and-tags.yml', 'push-tags.yml', 'release.yml']);
    expect(merged.count).toBe(9);
  });

  it('selects the pull request while only CI runs some of its jobs, else Push, else the first stage with something', () => {
    expect(path.initialStage).toBe('pullRequest');
    expect(buildChecksPath(input({ workflowTexts: new Map() })).initialStage).toBe('push');
    const withoutPush = buildChecksPath(input({ gitHookTexts: new Map([['pre-commit', 'pnpm lint\n']]), workflowTexts: new Map(), editCount: 0 }));
    expect(withoutPush.initialStage).toBe('commit');
    expect(stage(withoutPush, 'push')).toMatchObject({ count: 0, empty: true, groups: [] });
  });

  it('draws every stage hollow when the repository has nothing', () => {
    const empty = buildChecksPath(input({ gitHookTexts: new Map(), workflowTexts: new Map(), editCount: 0 }));
    expect(empty.hasCi).toBe(false);
    expect(empty.stages.every((entry) => entry.empty && entry.count === 0)).toBe(true);
    expect(stage(empty, 'pullRequest').onlyCiCount).toBe(0);
  });

  it('counts an agent hook\'s command as run before CI', () => {
    const withHook = buildChecksPath(input({ agentHookCommands: [{ hook: 'PostToolUse', command: 'pnpm exec vitest run' }] }));
    const job = stage(withHook, 'pullRequest')
      .groups.flatMap((group) => group.rows)
      .find((row) => row.id === 'job:.github/workflows/push-any.yml#test') as JobRow;
    expect(job.verdict).toMatchObject({ mark: 'local', localChecks: [{ where: 'PostToolUse' }] });
  });

  it('reads declared checks from the programs file and reports an unreadable one', () => {
    const programs = { path: '.github/check-programs.yml', text: readFileSync(join(FIXTURES, 'check-programs.valid.yml'), 'utf8') };
    const declared = buildChecksPath(input({ checkProgramsFile: programs }));
    expect(declared.programs).toEqual({ state: 'read', path: '.github/check-programs.yml' });
    expect(declared.checkNames.get('unit-reached')).toEqual(expect.any(String));
    const plan = rowsOf(stage(declared, 'push'), 'scripts').find((row) => row.kind === 'command' && row.command.name === 'prepush-unit-plan.mjs');
    expect(plan).toMatchObject({ command: { declared: ['unit-reached'] } });

    const broken = buildChecksPath(input({ checkProgramsFile: { ...programs, text: 'version: 2\n' } }));
    expect(broken.programs).toEqual({ state: 'unreadable', path: '.github/check-programs.yml' });
    expect(stage(broken, 'pullRequest').count).toBe(stage(path, 'pullRequest').count);
  });

  it('leaves out of Push a script the programs file declares as running no check', () => {
    const programs = { path: '.github/check-programs.yml', text: readFileSync(join(FIXTURES, 'check-programs.valid.yml'), 'utf8') };
    const prePush = `${readFileSync(join(FIXTURES, 'pre-push'), 'utf8')}\nnode scripts/ci/classify-change.mjs\n`;
    const hooks = new Map([...input().gitHookTexts, ['pre-push', prePush]]);
    const withPlanner = buildChecksPath(input({ gitHookTexts: hooks, checkProgramsFile: programs }));
    const push = stage(withPlanner, 'push');
    const scripts = rowsOf(push, 'scripts').map((row) => (row.kind === 'command' ? row.command.name : row.kind));
    expect(scripts).not.toContain('classify-change.mjs');
    expect(push.count).toBe(rowsOf(push, 'checks').length + rowsOf(push, 'scripts').length);
    const undeclared = stage(buildChecksPath(input({ gitHookTexts: hooks })), 'push');
    expect(rowsOf(undeclared, 'scripts').map((row) => (row.kind === 'command' ? row.command.name : row.kind))).toContain('classify-change.mjs');
  });

  it('lists in Push a program outside the tool table that a pull request job matches there', () => {
    const matched = buildChecksPath(
      input({
        gitHookTexts: new Map([['pre-push', '#!/bin/sh\npytest -q\ngo build ./...\n']]),
        workflowTexts: new Map([['.github/workflows/ci.yml', 'on: pull_request\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: pytest -q\n']]),
      }),
    );
    const push = stage(matched, 'push');
    expect(rowsOf(push, 'scripts').map((row) => (row.kind === 'command' ? row.command.written : row.kind))).toEqual(['pytest -q']);
    expect(push.count).toBe(1);
    expect(rowsOf(stage(matched, 'pullRequest'), 'local')).toHaveLength(1);
  });

  it('gives every row a distinct id within its stage', () => {
    for (const found of path.stages) {
      const ids = found.groups.flatMap((group) => group.rows.map((row) => row.id));
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
