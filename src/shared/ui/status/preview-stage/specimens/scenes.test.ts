import { describe, expect, it } from 'vitest';

import { BEAT, PREVIEW_SPRING } from '../preview-clock';
import { HARNESS_FILES, HARNESS_LANES, HARNESS_SCENE } from './harness-specimen';
import { MERGES, MERGE_CONCEPTS, MERGE_SCENE, dayFraction } from './merge-specimen';
import { WORKSHOP_SCENE, WORKTREES } from './workshop-specimen';

const sorted = (values: readonly number[]) => [...values].sort((a, b) => a - b);

describe('harness scene', () => {
  it('lists the folder in byte order, as a directory walk returns it', () => {
    const paths = HARNESS_FILES.map(file => file.path);
    expect(paths).toEqual([...paths].sort());
  });

  it('writes each path as the head reaches it, top to bottom', () => {
    const writes = HARNESS_SCENE.rows.map(row => row.writeAt);
    expect(writes).toEqual(sorted(writes));
    expect(writes.at(-1)).toBeLessThanOrEqual(BEAT.expressive);
  });

  it('sorts lane by lane, each lane in its own order, after the walk', () => {
    const byLane = HARNESS_LANES.map(lane => HARNESS_SCENE.rows.filter(row => row.lane === lane));
    for (const rows of byLane) {
      const moves = sorted(rows.map(row => row.moveAt));
      expect(moves.every((at, i) => i === 0 || at - moves[i - 1] === BEAT.stagger)).toBe(true);
      expect(sorted(rows.map(row => row.laneY))).toEqual(rows.map(row => row.laneY).sort((a, b) => a - b));
    }
    for (let i = 1; i < byLane.length; i += 1) {
      expect(Math.min(...byLane[i].map(row => row.moveAt))).toBeGreaterThan(Math.min(...byLane[i - 1].map(row => row.moveAt)));
    }
    expect(Math.min(...HARNESS_SCENE.rows.map(row => row.moveAt))).toBeGreaterThan(BEAT.expressive);
  });

  it('names a lane before its first row lands and draws its line after its last', () => {
    for (const lane of HARNESS_SCENE.lanes) {
      const rows = HARNESS_SCENE.rows.filter(row => row.lane === lane.lane);
      expect(lane.count).toBe(rows.length);
      expect(lane.nameAt).toBeLessThan(Math.min(...rows.map(row => row.landAt)));
      expect(lane.lineAt).toBeLessThan(Math.max(...rows.map(row => row.landAt)));
      expect(lane.lineAt + BEAT.fast).toBe(Math.max(...rows.map(row => row.landAt)));
    }
  });

  it('leans no row past its cap and lands each a surface spring after it leaves', () => {
    for (const row of HARNESS_SCENE.rows) {
      expect(Math.abs(row.leanPx)).toBeLessThanOrEqual(12);
      expect(row.landAt - row.moveAt).toBe(PREVIEW_SPRING.surface.landMs);
    }
  });

  it('replays the sort from one fast leave and the pane crossfade', () => {
    const firstMove = Math.min(...HARNESS_SCENE.rows.map(row => row.moveAt));
    expect(firstMove + HARNESS_SCENE.replayShift).toBe(BEAT.fast + BEAT.base);
  });
});

describe('merge scene', () => {
  it('holds one sample day of fourteen merges inside the drawn hours', () => {
    expect(MERGES).toHaveLength(14);
    for (const merge of MERGES) {
      expect(dayFraction(merge.minute)).toBeGreaterThan(0);
      expect(dayFraction(merge.minute)).toBeLessThan(1);
      expect(merge.touched.length).toBeGreaterThan(0);
    }
  });

  it('drops the merges in time of day order', () => {
    const drops = MERGE_SCENE.ticks.map(tick => tick.dropAt);
    expect(drops).toEqual(sorted(drops));
  });

  it('draws one line per touched concept and counts them on each concept', () => {
    const touches = MERGES.flatMap(merge => merge.touched);
    expect(MERGE_SCENE.links).toHaveLength(touches.length);
    for (const concept of MERGE_SCENE.concepts) {
      expect(concept.count).toBe(touches.filter(touched => touched === concept.concept).length);
    }
    expect(MERGE_SCENE.concepts.map(concept => concept.concept).sort()).toEqual([...MERGE_CONCEPTS].sort());
  });

  it('gathers concepts in the order the day first touched them, after every merge has landed', () => {
    const firstTouch = (concept: string) => MERGES.findIndex(merge => merge.touched.some(touched => touched === concept));
    const gathers = [...MERGE_SCENE.concepts].sort((a, b) => a.gatherAt - b.gatherAt);
    expect(gathers.map(concept => firstTouch(concept.concept))).toEqual(sorted(gathers.map(concept => firstTouch(concept.concept))));
    const lastLand = Math.max(...MERGE_SCENE.ticks.map(tick => tick.landAt));
    expect(Math.min(...MERGE_SCENE.links.map(link => link.drawAt))).toBeGreaterThan(lastLand);
  });

  it('replays the lines from one fast leave', () => {
    expect(Math.min(...MERGE_SCENE.links.map(link => link.drawAt)) + MERGE_SCENE.replayShift).toBe(BEAT.fast);
  });
});

describe('workshop scene', () => {
  it('draws each worktree as one lane in its listed order', () => {
    expect(WORKSHOP_SCENE.lanes.map(lane => lane.branch)).toEqual(WORKTREES.map(tree => tree.branch));
    const lines = WORKSHOP_SCENE.lanes.map(lane => lane.lineAt);
    expect(lines).toEqual(sorted(lines));
  });

  it('writes each lane\'s files after its line, in order', () => {
    for (const lane of WORKSHOP_SCENE.lanes) {
      const writes = lane.files.map(file => file.writeAt);
      expect(writes).toEqual(sorted(writes));
      expect(writes[0]).toBeGreaterThan(lane.lineAt);
    }
  });

  it('replays the writes from one fast leave', () => {
    const firstWrite = Math.min(...WORKSHOP_SCENE.lanes.flatMap(lane => lane.files.map(file => file.writeAt)));
    expect(firstWrite + WORKSHOP_SCENE.replayShift).toBe(BEAT.fast);
  });
});
