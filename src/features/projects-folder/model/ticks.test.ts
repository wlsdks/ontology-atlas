import { expect, it } from 'vitest';

import type { Project } from '@/shared/contract/projects-folder';

import { isTicked, NO_TICKS, tick } from './ticks';

const project = (name: string, isBySight: boolean, isHere = true): Project => ({
  name, path: `/dev/${name}`, above: '', hasGit: true, worktrees: 0, isHere, isTicked: isBySight, facts: { kind: 'not-read' },
});
const [now, later] = [project('now', true), project('later', false)];
const laterTicked = project('later', true);

it('stands as the look ticked it, until the person does something to that row', () => {
  expect([now, later].map((one) => isTicked(NO_TICKS, one))).toEqual([true, false]);
  const ticks = tick(NO_TICKS, [now.path], false, null);
  expect([now, laterTicked].map((one) => isTicked(ticks, one))).toEqual([false, true]);
});

it('ticks nothing more by itself once the person chose while the look went on', () => {
  const thesis = project('thesis', false);
  let ticks = tick(NO_TICKS, [thesis.path], true, [now, later, thesis]);
  expect([now, laterTicked, thesis].map((one) => isTicked(ticks, one))).toEqual([true, false, true]);
  // What was ticked by itself then is decided once, not again at the next tick.
  ticks = tick(ticks, [thesis.path], false, [now, laterTicked, thesis]);
  expect(isTicked(ticks, laterTicked)).toBe(false);
});

it('never ticks what is only in the cloud', () => {
  const cloud = project('cloud', true, false);
  expect(isTicked(tick(NO_TICKS, [cloud.path], true, null), cloud)).toBe(false);
});
