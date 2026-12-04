import { describe, expect, it } from 'vitest';

import { beginNodeDrag, createNodeMotion, drawnPosition, moveDraggedNode, neighbourMap, releaseNodeDrag, stepNodeMotion } from './node-motion';

const TOKENS = { tugOneHop: 0.45, tugTwoHop: 0.15, tugRadius: 600, mass: { heavyDegree: 12, angFreq: 16, heavyZeta: 0.55 }, dropMax: 14 };

/** A chain a — b — c — d, 60 apart: b is one hop from a, c two, d three. */
function chain() {
  const places = new Map([['a', { x: 0, y: 0 }], ['b', { x: 60, y: 0 }], ['c', { x: 120, y: 0 }], ['d', { x: 180, y: 0 }]]);
  const neighbours = neighbourMap([{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'd' }]);
  return { motion: createNodeMotion(places), neighbours };
}

function dragA(reducedMotion: boolean) {
  const { motion, neighbours } = chain();
  beginNodeDrag(motion, 'a', neighbours);
  for (let frame = 1; frame <= 20; frame += 1) {
    moveDraggedNode(motion, { x: 0, y: frame * 4 });
    stepNodeMotion(motion, 1 / 60, reducedMotion, TOKENS, () => 1);
  }
  return motion;
}

describe('dragging a document on the organization map', () => {
  it('tugs its one-hop neighbour along and leaves a document three links away still', () => {
    const motion = dragA(false);
    expect(drawnPosition(motion, 'a')).toEqual({ x: 0, y: 80 });
    expect(drawnPosition(motion, 'b')!.y).toBeGreaterThan(5);
    expect(drawnPosition(motion, 'd')).toEqual({ x: 180, y: 0 });
  });

  it('lets the neighbours spring home after the drop while the dropped document stays where it was left', () => {
    const motion = dragA(false);
    releaseNodeDrag(motion);
    let frames = 0;
    while (stepNodeMotion(motion, 1 / 60, false, TOKENS, () => 1) && frames < 600) frames += 1;
    expect(frames).toBeLessThan(600);
    expect(drawnPosition(motion, 'b')).toEqual({ x: 60, y: 0 });
    expect(drawnPosition(motion, 'a')).toEqual({ x: 0, y: 80 });
  });

  it('tugs nothing under reduced motion: the dragged document moves alone', () => {
    const motion = dragA(true);
    expect(drawnPosition(motion, 'a')).toEqual({ x: 0, y: 80 });
    expect(drawnPosition(motion, 'b')).toEqual({ x: 60, y: 0 });
    expect(drawnPosition(motion, 'c')).toEqual({ x: 120, y: 0 });
  });
});
