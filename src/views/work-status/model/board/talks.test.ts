import { describe, expect, it } from 'vitest';

import { talksOf } from './talks';

const session = (key: string, pid: number | null, heardFrom: [fromPid: number, atMs: number][] = []) => ({ key, name: key, pid, heardFrom: heardFrom.map(([fromPid, atMs]) => ({ fromPid, atMs })) });

describe('who wrote with whom', () => {
  it('tells both sides of it, the latest first, from what each received', () => {
    const talks = talksOf([session('a', 1, [[2, 10], [3, 50]]), session('b', 2, [[1, 20], [1, 30]]), session('c', 3)]);
    expect(talks.get('a')).toEqual([
      { key: 'c', name: 'c', lastAtMs: 50, sent: 0, received: 1 },
      { key: 'b', name: 'b', lastAtMs: 30, sent: 2, received: 1 },
    ]);
    expect(talks.get('b')).toEqual([{ key: 'a', name: 'a', lastAtMs: 30, sent: 1, received: 2 }]);
    expect(talks.get('c')).toEqual([{ key: 'a', name: 'a', lastAtMs: 50, sent: 1, received: 0 }]);
  });

  it('leaves out a sender without a line and one that is itself', () => {
    expect(talksOf([session('a', 1, [[9, 10], [1, 20]]), session('b', null)]).size).toBe(0);
  });
});
