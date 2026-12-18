import { describe, expect, it } from 'vitest';

import { buildDomeModel } from '../dome-model.fixture';
import type { DomeInputNode } from '../dome-shapes';
import { DOME_PITCH_DEFAULT, DOME_PITCH_MAX, DOME_PITCH_MIN, DOME_YAW_DEFAULT } from './orbit';
import { domeWorldBounds } from './projection';
import { domeTurnBounds, turnFitCentre, turnFitScale, type TurnFitRoom, type ViewBox } from './turn-fit';

const DEG = Math.PI / 180;

/** Three domains of unlike size, so no axis of the cloud is symmetric. */
function unevenCloud() {
  const nodes: DomeInputNode[] = [{ id: 'p', kind: 'project', x: 0, y: 0, parentId: null }];
  [12, 5, 2].forEach((members, d) => {
    nodes.push({ id: `d${d}`, kind: 'domain', x: d, y: 0, parentId: 'p' });
    for (let c = 0; c < members; c += 1) nodes.push({ id: `d${d}c${c}`, kind: 'capability', x: c, y: 1, parentId: `d${d}` });
  });
  const edges = nodes.flatMap((node) => (node.parentId === null ? [] : [{ sourceId: node.parentId, targetId: node.id }]));
  return buildDomeModel(nodes, edges);
}

describe('domeTurnBounds', () => {
  it.each([DOME_PITCH_MIN, DOME_PITCH_DEFAULT, DOME_PITCH_MAX])('is the box 360 drawn yaws fill at pitch %f, no larger', (pitch) => {
    const model = unevenCloud();
    const drawn: ViewBox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (let degree = 0; degree < 360; degree += 1) {
      const at = domeWorldBounds(model, DOME_YAW_DEFAULT + degree * DEG, pitch)!;
      drawn.minX = Math.min(drawn.minX, at.minX);
      drawn.minY = Math.min(drawn.minY, at.minY);
      drawn.maxX = Math.max(drawn.maxX, at.maxX);
      drawn.maxY = Math.max(drawn.maxY, at.maxY);
    }
    const turn = domeTurnBounds(model, pitch)!;
    const rounding = (drawn.maxX - drawn.minX) * 1e-3;
    for (const edge of ['minX', 'minY'] as const) {
      expect(turn[edge], edge).toBeLessThanOrEqual(drawn[edge] + 1e-9);
      expect(turn[edge], edge).toBeGreaterThan(drawn[edge] - rounding);
    }
    for (const edge of ['maxX', 'maxY'] as const) {
      expect(turn[edge], edge).toBeGreaterThanOrEqual(drawn[edge] - 1e-9);
      expect(turn[edge], edge).toBeLessThan(drawn[edge] + rounding);
    }
  });
});

describe('the turn-aware fit', () => {
  const rest: ViewBox = { minX: -100, maxX: 100, minY: -40, maxY: 40 };
  const room: TurnFitRoom = { centreX: 60, centreY: 50, halfW: 400, halfH: 250, canvasHalfW: 500, canvasHalfH: 400 };

  it('fills and centres on the free area while the turn has room', () => {
    const turn: ViewBox = { minX: -101, maxX: 101, minY: -50, maxY: 50 };
    const scale = turnFitScale(rest, turn, room);
    expect(scale).toBeCloseTo(4, 9);
    expect(turnFitCentre(rest, turn, room, scale)).toEqual({ tx: -60 / scale, ty: -50 / scale });
  });

  it('moves off the centre before it draws smaller, and holds both boxes when it must', () => {
    const turn: ViewBox = { minX: -101, maxX: 101, minY: -60, maxY: 110 };
    const scale = turnFitScale(rest, turn, room);
    const { tx, ty } = turnFitCentre(rest, turn, room, scale);
    expect((turn.maxY - ty) * scale).toBeLessThanOrEqual(room.canvasHalfH + 1e-6);
    expect((turn.minY - ty) * scale).toBeGreaterThanOrEqual(-room.canvasHalfH - 1e-6);
    expect((rest.minY - ty) * scale).toBeGreaterThanOrEqual(room.centreY - room.halfH - 1e-6);
    expect((rest.minX - tx) * scale).toBeGreaterThanOrEqual(room.centreX - room.halfW - 1e-6);
    // Centred, the turn would allow (400 - 50) / 110.
    expect(scale).toBeGreaterThan(350 / 110);
  });
});
