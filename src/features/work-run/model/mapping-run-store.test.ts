import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mappingFraction, type MappingFigures } from './mapping-run';
import { folderMappingRun, libraryRingRun, seatRuns, workCardHoldsSeat } from './use-work-run';
import { workRuns } from './work-run-store';

/** A mapping run's folder is the open folder's root path, as its driver keys it; other runs key the session scope. */
const FOLDER = '/Users/probe/Ontology Atlas/launch';
const OTHER = '/Users/probe/Ontology Atlas/atlas';
const SCOPE = 'local:launch#1';
const KEY = `mapping:${FOLDER}`;

/** No rule here reads the share, so it never says one. */
const UNREAD = { mapped: 0, total: 0, percent: 0 };
const one = (uncovered: number, total = 120): MappingFigures => ({ abilitiesUncovered: uncovered, abilitiesTotal: total, share: UNREAD });
const begin = (folder = FOLDER, figures: MappingFigures | null = one(96)) =>
  workRuns.beginMapping({ folder, folderName: folder.split('/').at(-1) ?? folder, project: 'launch', agent: 'Claude Agent', figures, startedAt: 0 });
const completed = (uncovered: number, at = 120_000) =>
  ({ outcome: { kind: 'completed' } as const, figures: one(uncovered), draft: false, at, sessionId: `s-${at}` });
const mapping = (folder = FOLDER) => folderMappingRun(workRuns.read(), folder);
const waiting = { kind: 'writing', label: null, target: 'wiki/a.md', asking: true };

beforeEach(() => {
  workRuns.leaveFolder(SCOPE, 0);
  workRuns.enterFolderRoot(FOLDER);
});
afterEach(() => workRuns.reset());

describe('a mapping run held by the app session', () => {
  it('goes from a press through a report to the next request', () => {
    begin();
    workRuns.observeMappingWork(FOLDER, { kind: 'reading', label: null, target: 'src/a.ts', asking: false }, 30_000);
    expect(mapping()).toMatchObject({ phase: 'running', line: { kind: 'reading', page: 'src/a.ts' }, heardAt: 30_000 });
    const next = workRuns.endMappingBatch(FOLDER, completed(72));
    expect(next).toMatchObject({ phase: 'running', requestsSent: 2 });
    expect(mapping()).toBe(next);
  });

  it('keeps one run per folder: a second press while it runs starts nothing', () => {
    const first = begin();
    expect(begin()).toBeNull();
    expect(mapping()).toBe(first);
    expect(begin(OTHER)).not.toBeNull();
    workRuns.endMappingBatch(FOLDER, { ...completed(72), draft: true });
    const again = begin(FOLDER, one(72));
    expect(again?.id).not.toBe(first?.id);
    expect(mapping()).toBe(again);
  });

  it('stops while asking: the driver\'s Stop runs once and the end names the press', () => {
    const stop = vi.fn();
    begin();
    workRuns.setMappingStop(FOLDER, stop);
    workRuns.observeMappingWork(FOLDER, waiting, 10_000);
    expect(mapping()?.phase).toBe('asking');
    workRuns.stopRun(KEY);
    workRuns.stopRun(KEY);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(mapping()).toMatchObject({ phase: 'stopping', stopReason: 'press' });
    workRuns.endMappingBatch(FOLDER, { ...completed(72), outcome: { kind: 'cancelled' } });
    expect(mapping()).toMatchObject({ phase: 'stopped', stopReason: 'press', card: 'open' });
  });

  it('stops for the person\'s own message between requests, which a folder switch still outranks', () => {
    begin();
    const stop = vi.fn();
    workRuns.setMappingStop(FOLDER, stop);
    workRuns.stopMappingForMessage(FOLDER);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(mapping()).toMatchObject({ phase: 'stopping', stopReason: 'message' });
    workRuns.endMappingBatch(FOLDER, { outcome: { kind: 'cancelled' }, figures: one(96), draft: false, at: 1_000 });
    expect(mapping()).toMatchObject({ phase: 'stopped', stopReason: 'message' });

    workRuns.enterFolderRoot(OTHER);
    begin(OTHER);
    workRuns.enterFolderRoot(FOLDER);
    workRuns.stopMappingForMessage(OTHER);
    expect(mapping(OTHER)).toMatchObject({ stopReason: 'switched' });
  });

  it('keeps running while the same folder stays open, whatever its session scope says', () => {
    const stop = vi.fn();
    begin();
    workRuns.setMappingStop(FOLDER, stop);
    workRuns.leaveFolder(SCOPE, 10_000);
    workRuns.leaveFolder('local:launch#2', 20_000);
    workRuns.enterFolderRoot(FOLDER);
    expect(stop).not.toHaveBeenCalled();
    expect(mapping()?.phase).toBe('running');
  });

  it('stops a run of a folder that is no longer open as switched', () => {
    const stop = vi.fn();
    begin();
    workRuns.setMappingStop(FOLDER, stop);
    workRuns.enterFolderRoot(OTHER);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(mapping()).toMatchObject({ phase: 'stopping', stopReason: 'switched' });
    workRuns.endMappingBatch(FOLDER, { ...completed(72), outcome: { kind: 'cancelled' } });
    expect(mapping()).toMatchObject({ phase: 'stopped', stopReason: 'switched' });
  });

  it('removes an ended run on close, while closing a running one only lowers its card', () => {
    begin();
    workRuns.closeRun(KEY);
    expect(mapping()).toMatchObject({ phase: 'running', card: 'closed' });
    workRuns.endMappingBatch(FOLDER, completed(0));
    expect(mapping()?.phase).toBe('finished');
    workRuns.closeRun(KEY);
    expect(mapping()).toBeNull();
  });
});

describe('the conversations a mapping run sent its requests in', () => {
  it('keeps each run\'s own, oldest first, once each, after the run ends', () => {
    const first = begin();
    workRuns.noteMappingSession(FOLDER, 's-1');
    workRuns.noteMappingSession(FOLDER, 's-1');
    workRuns.noteMappingSession(FOLDER, 's-2');
    workRuns.stopRun(KEY);
    workRuns.endMappingBatch(FOLDER, { ...completed(72), outcome: { kind: 'cancelled' } });
    workRuns.noteMappingSession(FOLDER, 's-late');
    workRuns.closeRun(KEY);
    const second = begin();
    workRuns.noteMappingSession(FOLDER, 's-3');
    expect(workRuns.read().mappingSessions).toEqual([
      { runId: first?.id, sessionIds: ['s-1', 's-2'] },
      { runId: second?.id, sessionIds: ['s-3'] },
    ]);
  });
});

describe('what readers see of a mapping run', () => {
  it('takes the card over a working run while asking and stands down on its own stage', () => {
    workRuns.beginTurn({
      folder: FOLDER, folderName: 'launch', owner: 'owner', runtimeId: 'claude-acp', agent: 'Codex', door: 'typed', request: '', startedAt: 5, stop: null,
    });
    begin();
    workRuns.observeMappingWork(FOLDER, waiting, 10);
    workRuns.beginTurn({
      folder: FOLDER, folderName: 'launch', owner: 'later', runtimeId: 'claude-acp', agent: 'Codex', door: 'typed', request: '', startedAt: 20, stop: null,
    });
    expect(seatRuns(workRuns.read()).at(-1)?.kind).toBe('mapping');
    workRuns.enterMappingStage(FOLDER);
    expect(seatRuns(workRuns.read()).some((entry) => entry.kind === 'mapping')).toBe(false);
  });

  it('rings the map tile with abilities on the map over those found, not the Library tile', () => {
    begin();
    expect(workCardHoldsSeat(workRuns.read())).toBe(true);
    expect(libraryRingRun(workRuns.read(), FOLDER)).toBeNull();
    const run = mapping();
    expect(run && mappingFraction(run)).toBe(0.2);
    workRuns.endMappingBatch(FOLDER, completed(60));
    const next = mapping();
    expect(next && mappingFraction(next)).toBe(0.5);
  });
});
