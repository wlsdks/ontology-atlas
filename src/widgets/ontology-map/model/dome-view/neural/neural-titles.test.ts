import { describe, expect, it } from 'vitest';

import { domeEgoWorldBounds, projectDomeCoord } from '../camera/projection';
import { DOME_PITCH_DEFAULT, DOME_YAW_DEFAULT } from '../camera/orbit';
import { layOutDome, type DomeInputNode } from '../dome-model.fixture';
import type { DomeModel } from '../dome-shapes';
import { standingDomainTitles, type TitleCandidate } from './neural-titles';

const TITLE_W = 150;
const TITLE_H = 40;
const SCREEN_PX_PER_UNIT = 2.4;

/** The cloud of one domain per entry of `members`, each holding that many capabilities. */
function cloudOf(members: readonly number[]): DomeModel {
  const nodes: DomeInputNode[] = [{ id: 'p', kind: 'project', x: 0, y: 0, parentId: null }];
  members.forEach((count, d) => {
    nodes.push({ id: `d${d}`, kind: 'domain', x: 0, y: 0, parentId: 'p' });
    for (let c = 0; c < count; c += 1) nodes.push({ id: `d${d}-${c}`, kind: 'capability', x: 0, y: 0, parentId: `d${d}` });
  });
  return { ...layOutDome(nodes), centerX: 0, centerY: 0, unit: SCREEN_PX_PER_UNIT };
}

/** Each domain's title over its cluster, as the painter offers them. */
function candidatesAt(cloud: DomeModel, members: readonly number[], yaw: number): TitleCandidate[] {
  return members.map((count, d) => {
    const id = `d${d}`;
    const around = domeEgoWorldBounds(cloud, [id, ...Array.from({ length: count }, (_, c) => `${id}-${c}`)], yaw, DOME_PITCH_DEFAULT)!;
    const disc = {
      x: (around.minX + around.maxX) / 2,
      y: (around.minY + around.maxY) / 2,
      r: Math.max(around.maxX - around.minX, around.maxY - around.minY) / 2,
    };
    const bottom = disc.y - disc.r - 4;
    return {
      id,
      box: { minX: disc.x - TITLE_W / 2, maxX: disc.x + TITLE_W / 2, minY: bottom - TITLE_H, maxY: bottom },
      disc,
      depth: projectDomeCoord(cloud, cloud.coords.get(id)!, yaw, DOME_PITCH_DEFAULT).z,
    };
  });
}

describe('standingDomainTitles', () => {
  const sizes = [24, 24, 18, 25, 40, 3, 17, 9, 26, 5, 12];

  it.each([4, 11])('keeps %i clusters\' standing titles off each other and off other clusters at 12 yaws', (count) => {
    const members = sizes.slice(0, count);
    const cloud = cloudOf(members);
    for (let k = 0; k < 12; k += 1) {
      const candidates = candidatesAt(cloud, members, DOME_YAW_DEFAULT + (k * Math.PI) / 6);
      const standing = candidates.filter((c) => standingDomainTitles(candidates).has(c.id));
      expect(standing.length).toBeGreaterThan(0);
      for (const a of standing) {
        for (const b of standing) {
          if (a === b) continue;
          const meet = a.box.minX < b.box.maxX && a.box.maxX > b.box.minX && a.box.minY < b.box.maxY && a.box.maxY > b.box.minY;
          expect(meet, `${a.id} and ${b.id} at turn ${k}`).toBe(false);
        }
        for (const o of candidates) {
          if (o === a) continue;
          const nx = Math.min(Math.max(o.disc.x, a.box.minX), a.box.maxX);
          const ny = Math.min(Math.max(o.disc.y, a.box.minY), a.box.maxY);
          expect(Math.hypot(o.disc.x - nx, o.disc.y - ny), `${a.id} on ${o.id} at turn ${k}`).toBeGreaterThanOrEqual(o.disc.r);
        }
      }
    }
  });

  it.each([4, 9])('names every one of %i clusters at the rest pose', (count) => {
    const members = [17, 12, 14, 15, 7, 18, 15, 16, 10].slice(0, count);
    const candidates = candidatesAt(cloudOf(members), members, DOME_YAW_DEFAULT);
    expect(standingDomainTitles(candidates).size).toBe(count);
  });

  it('lets a fixed label such as the project name stand over a title it meets', () => {
    const title: TitleCandidate = { id: 'd0', box: { minX: 0, minY: 0, maxX: 100, maxY: 20 }, disc: { x: 50, y: 200, r: 10 }, depth: -5 };
    expect(standingDomainTitles([title], [{ minX: 90, minY: 10, maxX: 160, maxY: 26 }]).size).toBe(0);
    expect(standingDomainTitles([title], [{ minX: 110, minY: 10, maxX: 160, maxY: 26 }]).size).toBe(1);
  });

  it('lets the nearer of two colliding titles stand', () => {
    const near: TitleCandidate = { id: 'near', box: { minX: 0, minY: 0, maxX: 100, maxY: 20 }, disc: { x: 50, y: 200, r: 10 }, depth: -5 };
    const far: TitleCandidate = { id: 'far', box: { minX: 50, minY: 10, maxX: 150, maxY: 30 }, disc: { x: 400, y: 200, r: 10 }, depth: 5 };
    expect([...standingDomainTitles([far, near]).keys()]).toEqual(['near']);
  });

  it('drops a title moved off its own cluster, and lets one over its own cluster stand before a nearer moved one', () => {
    // A domain at the right edge of a 1040 px window, its title pushed 168 px left to stand above another.
    const moved: TitleCandidate = { id: 'delivery', box: { minX: 729, minY: 280, maxX: 903, maxY: 326 }, disc: { x: 984, y: 387, r: 54 }, depth: -9 };
    const own: TitleCandidate = { id: 'marketing', box: { minX: 740, minY: 280, maxX: 910, maxY: 326 }, disc: { x: 825, y: 395, r: 66 }, depth: 2 };
    expect([...standingDomainTitles([moved, own]).keys()]).toEqual(['marketing']);
    expect(standingDomainTitles([moved]).size, 'alone, it still names empty space').toBe(0);
    const nudged: TitleCandidate = { ...own, id: 'nudged', depth: -9, box: { minX: 700, minY: 280, maxX: 870, maxY: 326 } };
    expect([...standingDomainTitles([nudged, { ...own, disc: { x: 825, y: 520, r: 66 } }]).keys()], 'over its own centre goes first').toEqual(['marketing']);
  });

  it('drops a standing title\'s count line when it alone keeps another name off the map', () => {
    // Two domains side by side at 1040 px: the first one's longer count line reaches the second one's name.
    const long: TitleCandidate = { id: 'pay', box: { minX: 0, minY: 0, maxX: 180, maxY: 40 }, nameOnly: { minX: 70, minY: 5, maxX: 110, maxY: 30 }, disc: { x: 90, y: 200, r: 10 }, depth: -5 };
    const name: TitleCandidate = { id: 'points', box: { minX: 170, minY: 0, maxX: 290, maxY: 40 }, nameOnly: { minX: 172, minY: 5, maxX: 288, maxY: 30 }, disc: { x: 230, y: 200, r: 10 }, depth: 5 };
    expect([...standingDomainTitles([long, name])]).toEqual([['pay', 'name'], ['points', 'name']]);
  });

  it('drops the count line before the name where only the name fits', () => {
    const nearer: TitleCandidate = { id: 'near', box: { minX: 0, minY: 0, maxX: 100, maxY: 40 }, disc: { x: 50, y: 200, r: 10 }, depth: -5 };
    const wide: TitleCandidate = {
      id: 'wide', box: { minX: 90, minY: 0, maxX: 290, maxY: 40 }, nameOnly: { minX: 160, minY: 20, maxX: 220, maxY: 40 }, disc: { x: 190, y: 200, r: 10 }, depth: 5,
    };
    expect([...standingDomainTitles([wide, nearer])]).toEqual([['near', 'whole'], ['wide', 'name']]);
  });
});
