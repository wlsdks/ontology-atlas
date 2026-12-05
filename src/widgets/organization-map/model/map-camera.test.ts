import { describe, expect, it } from 'vitest';

import { revealTarget, worldToScreen } from './map-camera';

/** 1000 by 600 with a panel covering the right 400: the free ground is x 40..560, y 40..560. */
const VIEWPORT = { width: 1000, height: 600 };
const COVERED = 400;
const MARGIN = 40;
const at = (x: number, y: number, radiusPx = 10) => ({ x, y, radiusPx });
const screenOf = (target: { tx: number; ty: number; tscale: number }, point: { x: number; y: number }) =>
  worldToScreen({ x: target.tx, y: target.ty, scale: target.tscale }, VIEWPORT, point);

describe('the camera making room for the panel', () => {
  const camera = { tx: 0, ty: 0, tscale: 1 };

  it('stays where it is when the pressed document and its neighbours already lie in the free ground', () => {
    expect(revealTarget(camera, VIEWPORT, COVERED, MARGIN, [at(-100, 0), at(-300, 50), at(0, -200)], 0.2)).toBeNull();
  });

  it('pans without zooming when the pressed document sits under the panel and everything fits', () => {
    const points = [at(300, 0), at(150, 40)];
    const next = revealTarget(camera, VIEWPORT, COVERED, MARGIN, points, 0.2)!;
    expect(next.tscale).toBe(1);
    expect(next.ty).toBe(0);
    for (const point of points) {
      const screen = screenOf(next, point);
      expect(screen.x + point.radiusPx).toBeLessThanOrEqual(VIEWPORT.width - COVERED - MARGIN + 1e-9);
      expect(screen.x - point.radiusPx).toBeGreaterThanOrEqual(MARGIN - 1e-9);
    }
    // The least pan: the rightmost point lands on the free ground's right edge, not its middle.
    expect(screenOf(next, points[0]).x + 10).toBeCloseTo(VIEWPORT.width - COVERED - MARGIN);
  });

  it('zooms out only as far as the neighbours need when they span more than the free ground', () => {
    const points = [at(300, 0), at(-500, 0), at(300, 100)];
    const next = revealTarget(camera, VIEWPORT, COVERED, MARGIN, points, 0.2)!;
    // 800 world units across 520 - 20 pixels of free ground.
    expect(next.tscale).toBeCloseTo(500 / 800);
    for (const point of points) {
      const screen = screenOf(next, point);
      expect(screen.x).toBeGreaterThanOrEqual(MARGIN + 10 - 1e-6);
      expect(screen.x).toBeLessThanOrEqual(VIEWPORT.width - COVERED - MARGIN - 10 + 1e-6);
    }
  });

  it('never zooms in, even when the points would fit at a larger scale', () => {
    const zoomedOut = { tx: 0, ty: 0, tscale: 0.3 };
    const next = revealTarget(zoomedOut, VIEWPORT, COVERED, MARGIN, [at(1500, 0), at(1450, 30)], 0.1)!;
    expect(next.tscale).toBe(0.3);
  });

  it('keeps the points below a card covering the top, and leaves them be when they already are', () => {
    const card = 160;
    // y -250 is 50 pixels from the top: under the card.
    const points = [at(-100, -250), at(-200, 50)];
    expect(revealTarget(camera, VIEWPORT, COVERED, MARGIN, points, 0.2)).toBeNull();
    const next = revealTarget(camera, VIEWPORT, COVERED, MARGIN, points, 0.2, card)!;
    for (const point of points) expect(screenOf(next, point).y - point.radiusPx).toBeGreaterThanOrEqual(card + MARGIN - 1e-6);
    expect(revealTarget(next, VIEWPORT, COVERED, MARGIN, points, 0.2, card)).toBeNull();
  });

  it('centres the pressed document in the free ground when even the least scale cannot hold its neighbours', () => {
    const next = revealTarget(camera, VIEWPORT, COVERED, MARGIN, [at(300, 0), at(-5000, 0)], 0.5)!;
    expect(next.tscale).toBe(0.5);
    expect(screenOf(next, { x: 300, y: 0 }).x).toBeCloseTo((MARGIN + VIEWPORT.width - COVERED - MARGIN) / 2);
  });

  it('keeps every point in the free ground when it zooms out to fit them exactly, rounding and all', () => {
    // The way the Map answered on the fixture at 1440 by 900 with the card at the bottom.
    const viewport = { width: 1376, height: 900 };
    const points = [at(-105, -34, 23), at(-129, -375, 36), at(-197, -409, 23), at(-61, -409, 29), at(3, 0, 36), at(-85, -140, 23)];
    const next = revealTarget({ tx: -54.5, ty: -186.5, tscale: 1.3024 }, viewport, 0, 56, points, 0.65, 0, 304, 211)!;
    for (const point of points) {
      const y = worldToScreen({ x: next.tx, y: next.ty, scale: next.tscale }, viewport, point).y;
      expect(y).toBeGreaterThanOrEqual(56);
      expect(y).toBeLessThanOrEqual(900 - 211 - 56);
    }
  });
});
