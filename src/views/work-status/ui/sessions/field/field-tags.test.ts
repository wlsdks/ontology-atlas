import { describe, expect, it } from 'vitest';

import type { MonitorSession, StepTrailState } from '../../../model/monitor-view';
import { sessionOf } from '../../../model/monitor-fixture';
import { homeOf, pointOf, type Box } from './field-geometry';
import { dotAt, lightOf, openedBy, twoFolders } from './field-fixture';
import { marksOf } from './field-marks';
import { cutName, lightsUnder, placeTags, shortName, tagTargets, type PlaceInput } from './field-tags';

const NOW_MS = 1_000_000;
const NO_STEPS: StepTrailState = { status: 'read', hands: new Map() };
const session = (number: number, patch: Partial<MonitorSession> = {}): MonitorSession => ({ ...sessionOf(number, { pid: 100 + number, worktreeId: `w${number}`, ask: null }), ...patch });
const opened = (number: number, dot: number, agoMs = 5_000, path?: string) => lightOf(dot, { hands: [openedBy(100 + number, NOW_MS - agoMs)], ...(path ? { path } : {}) });
const field = twoFolders();

function placed(lights: ReturnType<typeof lightOf>[], sessions: MonitorSession[], patch: Partial<PlaceInput> = {}) {
  const lit = marksOf(lights, sessions, true);
  return placeTags({ field, targets: tagTargets(lit, sessions, NO_STEPS, NOW_MS), twice: lit.filter(mark => mark.twice), names: [], lit, advance: { body: 8, label: 7 }, ...patch });
}
const isInside = (home: Box, box: Box) => box.x >= home.x && box.y >= home.y && box.x + box.w <= home.x + home.w && box.y + box.h <= home.y + home.h;

describe('lightsUnder', () => {
  it('counts a light its box only touches, with the ring round it', () => {
    const box = { x: 10, y: 10, w: 20, h: 10 };
    const beside = (radius: number) => [{ x: 34, y: 15, radius }];
    expect(lightsUnder(box, beside(3))).toBe(0);
    expect(lightsUnder(box, beside(6))).toBe(1);
    expect(lightsUnder(box, [{ x: 12, y: 12, radius: 3 }, { x: 28, y: 18, radius: 3 }, { x: 90, y: 90, radius: 3 }])).toBe(2);
  });
});

describe('tagTargets', () => {
  it('takes the file a step still has open before a newer one, and names no file older than a minute', () => {
    const steps: StepTrailState = { status: 'read', hands: new Map([['101:0', { pid: 101, subagent: null, knownSinceMs: 0, steps: [{ startedAtMs: 0, endedAtMs: null, files: [{ path: 'folder-0/long.ts' }] }] }]]) } as unknown as StepTrailState;
    const lit = marksOf([opened(1, 3, 90_000, 'folder-0/long.ts'), opened(1, 4, 1_000)], [session(1)], true);
    expect(tagTargets(lit, [session(1)], steps, NOW_MS)).toMatchObject([{ dot: 3, isCurrent: true }]);
    expect(tagTargets(marksOf([opened(1, 3, 90_000)], [session(1)], true), [session(1)], NO_STEPS, NOW_MS)).toMatchObject([{ isCurrent: false }]);
  });

  it('gives a session that ended its lights and no tag', () => {
    const ended = session(1, { endedAtMs: NOW_MS });
    expect(tagTargets(marksOf([opened(1, 3)], [ended], true), [ended], NO_STEPS, NOW_MS)).toEqual([]);
  });
});

describe('placeTags', () => {
  it('names the newest file beside its light, with a line from the rim of the light', () => {
    const dot = dotAt(5, 5);
    const { tags: [tag] } = placed([opened(1, dot)], [session(1)]);
    expect(tag).toMatchObject({ name: `file-${dot}.ts` });
    const { x, y } = pointOf(field, dot);
    expect(Math.hypot(tag!.lead!.from.x - x, tag!.lead!.from.y - y)).toBeGreaterThan(3);
  });

  it('keeps every name inside its file’s folder, at each edge and corner', () => {
    for (const plate of [0, 1]) {
      for (const [column, row] of [[0, 0], [29, 0], [0, 19], [29, 19], [15, 0], [15, 19]] as const) {
        const dot = dotAt(column, row, plate);
        const { tags: [tag] } = placed([opened(1, dot)], [session(1)]);
        expect(isInside(homeOf(field, dot), tag!), `${column},${row} of ${plate}`).toBe(true);
      }
    }
  });

  it('hides no light in a crowded folder: a free side, else the number alone', () => {
    const at = dotAt(12, 10);
    const rowsAbove = Array.from({ length: 30 * 10 }, (_, dot) => opened(1, dot, 90_000));
    const everywhere = Array.from({ length: 600 }, (_, dot) => dot).filter(dot => dot !== at).map(dot => opened(1, dot, 90_000));
    const half = placed([...rowsAbove, opened(1, at)], [session(1)]).tags[0]!;
    expect(half.name).not.toBe('');
    expect(lightsUnder(half, [...rowsAbove.map(light => light.dot), at].map(dot => ({ ...pointOf(field, dot), radius: 3.1 })))).toBe(0);
    expect(placed([...everywhere, opened(1, at)], [session(1)]).tags).toMatchObject([{ name: '', lead: null }]);
  });

  it('names five sessions, those with the newest act, and numbers the others', () => {
    const sessions = Array.from({ length: 7 }, (_, index) => session(index + 1));
    const lights = sessions.map(({ number }) => opened(number, dotAt((number % 4) * 7, 2 + (number % 5) * 4, number % 2), number * 1_000));
    const { tags } = placed(lights, sessions);
    expect(tags.filter(tag => tag.name === '').map(tag => tag.session.number).sort()).toEqual([6, 7]);
  });

  it('labels a file changed twice with each owner once, off every light', () => {
    const uncommitted = [{ worktreeId: 'w1', changedAtMs: 1 }, { worktreeId: 'w2', changedAtMs: 2 }];
    const { labels } = placed([lightOf(dotAt(5, 5), { path: 'folder-0/a.ts', uncommitted })], [session(1), session(2)]);
    expect(labels).toMatchObject([{ name: 'a.ts', owners: [{ number: 1 }, { number: 2 }] }]);
    expect(lightsUnder(labels[0]!, [{ ...pointOf(field, dotAt(5, 5)), radius: 6 }])).toBe(0);
  });
});

describe('names', () => {
  it('cuts the middle and keeps the end longer, or says nothing in under twelve', () => {
    expect(cutName('session-list-homes.test.ts', 26)).toBe('session-list-homes.test.ts');
    expect(cutName('session-list-homes.test.ts', 15)).toBe('sessi…s.test.ts');
    expect(cutName('session-list-homes.test.ts', 11)).toBe('');
    expect(cutName('화면을그리는파일.ts', 14).length).toBeLessThan(14);
  });

  it('puts the folder before a name many folders share', () => {
    expect([shortName('src/map/index.ts'), shortName('src/map/paint.ts'), shortName('README.md')]).toEqual(['map/index.ts', 'paint.ts', 'README.md']);
  });
});
