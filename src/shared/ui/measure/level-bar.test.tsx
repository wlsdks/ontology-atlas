import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LevelBar, levelGeometry } from './level-bar';

afterEach(cleanup);

const rects = (path: string) => path.match(/M/g)?.length ?? 0;
/** The x extent of every rect in a path, as [x0, x1] pairs. */
const extents = (path: string) => [...path.matchAll(/M([\d.]+) 0h([\d.]+)/g)].map(([, x, w]) => [Number(x), Number(x) + Number(w)]);

describe('levelGeometry', () => {
  it('draws one cell per core, so 12 cores is 12 cells whatever is in use', () => {
    expect(rects(levelGeometry([], 12, true).track)).toBe(12);
    expect(rects(levelGeometry([{ value: 11.6, tone: 'fill' }], 12, true).track)).toBe(12);
    expect(rects(levelGeometry([], 18, true).track)).toBe(18);
  });

  it('fills whole cells and the share of the next, agents first and other programs after', () => {
    const geometry = levelGeometry([{ value: 3.4, tone: 'fill' }, { value: 2.5, tone: 'rest' }], 12, true);
    expect(extents(geometry.tones.fill)).toEqual([[0, 8], [10, 18], [20, 28], [30, 33.2]]);
    // The rest starts inside the fourth cell where the agents' share stopped and ends 5.9 cells in.
    expect(extents(geometry.tones.rest)).toEqual([[33.2, 38], [40, 48], [50, 57.2]]);
    expect(geometry.tones.act).toBe('');
  });

  it('cuts parts at the capacity, so a figure past it never draws past the last cell', () => {
    const geometry = levelGeometry([{ value: 10, tone: 'fill' }, { value: 5, tone: 'rest' }], 12, true);
    expect(Math.max(...extents(geometry.tones.rest).map(([, x1]) => x1))).toBe(118);
    expect(geometry.width).toBe(118);
  });

  it('segments memory one part each with a seam, and keeps a small part visible', () => {
    const geometry = levelGeometry([{ value: 18.4, tone: 'act' }, { value: 0.1, tone: 'fill' }, { value: 40, tone: 'rest' }], 64, false);
    expect(rects(geometry.track)).toBe(1);
    const [act] = extents(geometry.tones.act);
    expect(act[0]).toBe(0);
    expect(act[1]).toBeCloseTo((18.4 / 64) * 1000 - 12, 1);
    const [small] = extents(geometry.tones.fill);
    expect(small[1] - small[0]).toBeGreaterThanOrEqual(6);
  });
});

describe('LevelBar', () => {
  it('paints the track and each tone used with a token, and no part that is empty', () => {
    const { container } = render(<LevelBar capacity={64} parts={[{ value: 20, tone: 'act' }, { value: 4, tone: 'fill' }, { value: 0, tone: 'rest' }]} />);
    const paths = [...container.querySelectorAll('path')];
    expect(paths.map(path => path.getAttribute('class'))).toEqual([
      'fill-[color:var(--workshop-level-track)]',
      'fill-[color:var(--workshop-level-fill)]',
      'fill-[color:var(--workshop-act)]',
    ]);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});
