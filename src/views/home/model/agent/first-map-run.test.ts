import { afterEach, describe, expect, it, vi } from 'vitest';

import { filesNamedBy, firstMapRuns } from './first-map-run';

const SHOP = '/work/shop';
const RUNS = { asking: false, stopping: false };
afterEach(() => firstMapRuns.forget(SHOP));

describe('the files a call names', () => {
  it.each([
    ['its own path', { file_path: '/work/shop/src/pay.ts' }, ['src/pay.ts']],
    ['a path below the project', { path: './src/pay.ts' }, ['src/pay.ts']],
    ['a survey of several files', { sourceReads: [{ path: 'src/a.ts' }, { path: 'src/b.ts' }] }, ['src/a.ts', 'src/b.ts']],
    ['a tool wrapped in its server', { tool: 'analyze', arguments: { sourceReads: [{ path: 'src/a.ts' }] } }, ['src/a.ts']],
    ['the project itself', { path: '/work/shop' }, []],
    ['a file of another project', { path: '/work/shop-old/src/pay.ts' }, []],
    ['a way out of the project', { path: '../secrets.txt' }, []],
    ['no path', { query: 'pay' }, []],
    ['nothing', null, []],
  ])('%s', (_, input, files) => expect(filesNamedBy(input, SHOP)).toEqual(files));
});

describe('a run', () => {
  it('keeps what it read and when it began through a change of screen, and forgets both when built again', () => {
    firstMapRuns.goOn(SHOP, RUNS, 100);
    firstMapRuns.name(SHOP, ['src/a.ts']);
    firstMapRuns.pause(SHOP);
    firstMapRuns.goOn(SHOP, RUNS, 200);
    firstMapRuns.name(SHOP, ['src/b.ts']);
    expect(firstMapRuns.read(SHOP)).toMatchObject({ startedAt: 100, reading: 'src/b.ts', turn: RUNS });
    expect([...firstMapRuns.read(SHOP)!.read]).toEqual(['src/a.ts', 'src/b.ts']);

    firstMapRuns.end(SHOP, 'stopped');
    expect(firstMapRuns.read(SHOP)).toMatchObject({ ended: 'stopped', turn: null, stop: null, reading: null });
    firstMapRuns.goOn(SHOP, RUNS, 300);
    expect(firstMapRuns.read(SHOP)).toMatchObject({ startedAt: 300, ended: null });
    expect(firstMapRuns.read(SHOP)!.read.size).toBe(0);
  });

  it('tells nobody of a report that changes nothing', () => {
    firstMapRuns.goOn(SHOP, RUNS, 100);
    firstMapRuns.name(SHOP, ['src/a.ts']);
    const heard = vi.fn();
    const leave = firstMapRuns.subscribe(heard);
    firstMapRuns.goOn(SHOP, { ...RUNS }, 200);
    firstMapRuns.name(SHOP, ['src/a.ts']);
    expect(heard).not.toHaveBeenCalled();
    leave();
  });
});
