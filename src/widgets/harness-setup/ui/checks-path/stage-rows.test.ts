import { describe, expect, it } from 'vitest';

import type { AlsoInCi } from '../../model/checks-path/also-in-ci';
import type { PathGroup, PathStage, PathStageId } from '../../model/checks-path/checks-path-types';
import { stageSections } from './stage-rows';

const stage = (id: PathStageId, groups: Record<string, object[]>): PathStage => ({
  id,
  zone: 'local',
  count: 0,
  onlyCiCount: null,
  empty: false,
  groups: Object.entries(groups).map(([group, rows]) => ({ id: group, mark: null, rows }) as unknown as PathGroup),
});
const told = (of: PathStage, marks = new Map<string, AlsoInCi>()) =>
  stageSections(of, marks).map(({ id, side, rows, fact }) => [id, side, rows.map((row) => row.id), fact?.key.split('.').at(-1) ?? null]);

describe('stageSections', () => {
  it('puts the commands only this computer runs first, and those Atlas cannot tell last', () => {
    const marks = new Map<string, AlsoInCi>([['lint', { state: 'ci', jobs: [] }], ['fast', { state: 'local' }], ['plan', { state: 'cantTell' }], ['node', { state: 'local' }]]);
    const push = stage('push', { hook: [{ id: 'hook', kind: 'hook' }], checks: [{ id: 'plan' }, { id: 'lint' }, { id: 'fast' }], scripts: [{ id: 'build' }, { id: 'node' }] });
    expect(told(push, marks)).toEqual([['commands', 'right', ['fast', 'node', 'lint', 'plan', 'build'], 'onlyHere']]);
  });

  it('says that some commands also run here only where that is so of every job it stands over', () => {
    const job = (id: string, mark: string) => ({ id, verdict: { mark } });
    const partly = [job('a', 'partlyLocal')];
    const whole = [job('b', 'local')];
    expect(told(stage('pullRequest', { partlyLocal: partly }))).toEqual([['beforePush', 'right', ['a'], 'beforePushPartly']]);
    expect(told(stage('pullRequest', { local: whole }))).toEqual([['beforePush', 'right', ['b'], 'beforePushAll']]);
    expect(told(stage('pullRequest', { partlyLocal: partly, local: whole }))).toEqual([['beforePush', 'right', ['a', 'b'], null]]);
  });

  it('draws a workflow that runs on main and at a release once, on main', () => {
    const merged = stage('merged', { onMain: [{ id: 'm', path: 'a.yml' }], release: [{ id: 'r', path: 'a.yml' }, { id: 's', path: 'b.yml' }] });
    expect(told(merged)).toEqual([['onMain', 'left', ['m'], null], ['release', 'right', ['s'], null]]);
  });
});
