import { describe, expect, it } from 'vitest';

import {
  READING_EDGE_GAP,
  READING_NODES,
  READING_SKY,
  READING_TOUR,
  READING_VIEW_HALF,
  boundaryDistance,
  readingEdgeSegments,
  readingHops,
  segmentBetween,
  settleOffset,
  type ReadingNode,
} from './reading-constellation';

const node = (id: string) => READING_NODES.find((candidate) => candidate.id === id)!;

function distanceFrom(target: ReadingNode, x: number, y: number) {
  return Math.hypot(x - target.x, y - target.y);
}

describe('reading constellation', () => {
  it('draws each of the four concept kinds once or more', () => {
    expect(new Set(READING_NODES.map((candidate) => candidate.kind))).toEqual(
      new Set(['project', 'domain', 'capability', 'element']),
    );
  });

  it('measures a hexagon to its corner on the vertical and to its side on the horizontal', () => {
    const hub = node('hub');
    expect(boundaryDistance(hub, -Math.PI / 2)).toBeCloseTo(hub.halfWidth);
    expect(boundaryDistance(hub, 0)).toBeCloseTo(hub.halfWidth * Math.cos(Math.PI / 6));
  });

  it('measures a rectangle to whichever side the ray meets first', () => {
    const domain = node('domain');
    expect(boundaryDistance(domain, 0)).toBeCloseTo(domain.halfWidth);
    expect(boundaryDistance(domain, Math.PI / 2)).toBeCloseTo(domain.halfHeight);
  });

  it('starts and ends every line clear of the outlines it joins', () => {
    for (const [fromId, toId] of [['hub', 'domain'], ['capability', 'element'], ['domain', 'leaf']] as const) {
      const segment = segmentBetween(fromId, toId);
      const angle = (segment.angleDeg * Math.PI) / 180;
      const endX = segment.x + Math.cos(angle) * segment.length;
      const endY = segment.y + Math.sin(angle) * segment.length;
      expect(distanceFrom(node(fromId), segment.x, segment.y)).toBeCloseTo(boundaryDistance(node(fromId), angle) + READING_EDGE_GAP);
      expect(distanceFrom(node(toId), endX, endY)).toBeCloseTo(boundaryDistance(node(toId), angle + Math.PI) + READING_EDGE_GAP);
      expect(segment.length).toBeGreaterThan(READING_EDGE_GAP * 4);
    }
  });

  it('tours only drawn relations and comes home to the hub', () => {
    const hops = readingHops();
    expect(hops).toHaveLength(READING_TOUR.length - 1);
    expect(READING_TOUR.at(-1)).toBe('hub');
    expect(hops.map((hop) => hop.to)).toEqual(READING_TOUR.slice(1));
  });

  it('runs a hop against a relation drawn the other way', () => {
    const inbound = readingHops()[0];
    const drawn = segmentBetween('hub', 'domain');
    expect(Math.abs(inbound.angleDeg - drawn.angleDeg)).toBeCloseTo(180);
    expect(inbound.length).toBeCloseTo(drawn.length);
  });

  it('keeps every concept, line and far point inside the view square', () => {
    const inside = (value: number) => Math.abs(value) <= READING_VIEW_HALF;
    for (const candidate of READING_NODES) {
      expect(inside(candidate.x + candidate.halfWidth) && inside(candidate.x - candidate.halfWidth)).toBe(true);
      expect(inside(candidate.y + candidate.halfHeight) && inside(candidate.y - candidate.halfHeight)).toBe(true);
    }
    for (const [x, y, radius] of READING_SKY) expect(inside(x + radius) && inside(y + radius)).toBe(true);
    expect(readingEdgeSegments().every((segment) => segment.length > 0)).toBe(true);
  });

  it('starts a concept toward the hub and the hub where it rests', () => {
    const hub = settleOffset(node('hub'));
    expect(Math.hypot(hub.x, hub.y)).toBe(0);
    const offset = settleOffset(node('capability'));
    expect(Math.sign(offset.x)).toBe(-Math.sign(node('capability').x));
    expect(Math.sign(offset.y)).toBe(-Math.sign(node('capability').y));
  });
});
