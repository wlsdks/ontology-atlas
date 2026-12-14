import { describe, expect, it } from 'vitest';

import type { CommandFact, GitHookRow, JobRow, JobVerdict, PathMarkId, WorkflowRow } from './checks-path-types';
import { detailFor, initialStageId, PATH_MARKS, PATH_STAGES } from './path-definition';

const verdict = (mark: PathMarkId): JobVerdict => ({
  mark,
  otherSystems: [],
  ciOnlyChecks: [],
  localChecks: [],
  unreadScripts: [],
  sameToolOtherArgs: [],
});

const command: CommandFact = {
  written: 'cargo test',
  tokens: ['cargo', 'test'],
  kind: 'check',
  tool: 'rustTests',
  toolCommand: 'cargo test',
  checkScript: null,
  script: null,
  declared: null,
  name: 'cargo test',
  programLength: 2,
  builds: false,
};

const job = (mark: PathMarkId, condition: string | null = null): JobRow => ({
  kind: 'job',
  id: `job:${mark}`,
  jobId: mark,
  name: mark,
  workflowPath: '.github/workflows/a.yml',
  workflowFile: 'a.yml',
  workflowName: 'A',
  runsOn: ['ubuntu-latest'],
  when: { events: ['pull_request'], paths: [], pathsIgnore: [], branches: [], tags: [], byHand: false },
  condition,
  commands: [command],
  verdict: verdict(mark),
});

const hook = (name: string): GitHookRow => ({ kind: 'hook', id: name, name, path: `.githooks/${name}`, folder: '.githooks', commands: [] });

describe('PATH_STAGES and PATH_MARKS', () => {
  it('puts every local stage before the boundary and every CI stage after it', () => {
    const zones = PATH_STAGES.map((stage) => stage.zone);
    expect(zones.lastIndexOf('local')).toBeLessThan(zones.indexOf('ci'));
  });

  it('draws each mark with its own shape', () => {
    expect(new Set(PATH_MARKS.map((mark) => mark.shape)).size).toBe(PATH_MARKS.length);
  });

  it('groups Pull request jobs by every mark, in the mark order', () => {
    const pullRequest = PATH_STAGES.find((stage) => stage.id === 'pullRequest')!;
    const markGroups = pullRequest.groups.filter((group) => PATH_MARKS.some((mark) => mark.id === group.id));
    expect(markGroups.map((group) => group.id)).toEqual(PATH_MARKS.map((mark) => mark.id));
  });
});

describe('detailFor', () => {
  it('offers Ask an agent on pre-push only among Git hooks', () => {
    expect(detailFor(hook('pre-push')).actions).toContain('askPush');
    expect(detailFor(hook('pre-commit')).actions).not.toContain('askPush');
  });

  it('offers Ask an agent on jobs CI runs that push does not, never on Also before push', () => {
    expect(detailFor(job('ciOnly')).actions).toContain('askJob');
    expect(detailFor(job('partlyLocal')).actions).toContain('askJob');
    expect(detailFor(job('cantTell')).actions).toContain('askJob');
    expect(detailFor(job('local')).actions).not.toContain('askJob');
  });

  it('quotes a job condition only when the job has one', () => {
    expect(detailFor(job('ciOnly', "github.repository == 'a/b'")).sections).toContain('condition');
    expect(detailFor(job('ciOnly')).sections).not.toContain('condition');
  });

  it('shows an unreadable workflow its path and the unreadable line, no jobs or When', () => {
    const row: WorkflowRow = { kind: 'workflow', id: 'w', path: '.github/workflows/a.yml', file: 'a.yml', name: 'a.yml', readable: false, when: null, jobs: [] };
    expect(detailFor(row)).toEqual({ sections: ['path', 'unreadable'], actions: ['copyPath'] });
  });

  it('explains a script by the programs file when it names it, else by Can\'t tell', () => {
    const script: CommandFact = { ...command, kind: 'script', tool: null, toolCommand: null, script: 'scripts/x.mjs', name: 'x.mjs' };
    const row = (fact: CommandFact) => ({ kind: 'command' as const, id: 'c', hook: 'pre-push', hookPath: '.githooks/pre-push', command: fact });
    expect(detailFor(row(script)).sections).toEqual(['commands', 'cantTellWhy']);
    expect(detailFor(row({ ...script, declared: ['typecheck'] })).sections).toEqual(['commands', 'declared']);
    expect(detailFor(row(command)).sections).toEqual(['commands']);
  });
});

describe('initialStageId', () => {
  const stages = (nonEmpty: string[]) => PATH_STAGES.map((stage) => ({ id: stage.id, empty: !nonEmpty.includes(stage.id) }));

  it('selects Push when it has something', () => {
    expect(initialStageId(stages(['edit', 'push', 'pullRequest']))).toBe('push');
  });

  it('falls back to the first stage with something', () => {
    expect(initialStageId(stages(['commit', 'pullRequest']))).toBe('commit');
  });

  it('selects Push when every stage is empty', () => {
    expect(initialStageId(stages([]))).toBe('push');
  });
});
