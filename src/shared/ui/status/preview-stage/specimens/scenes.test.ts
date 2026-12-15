import { describe, expect, it } from 'vitest';

import { BEAT, PREVIEW_SPRING } from '../preview-clock';
import { HARNESS_FILES, HARNESS_LANES, HARNESS_SCENE, GLYPH_CLEARANCE_PX, ROW_BAR_BOX, ROW_INK_BOX, crosses } from './harness-specimen';
import { TEXT_CLEARANCE_PX, harnessBarsAt, harnessTextsAt } from './harness-specimen.fixture';
import { MERGES, MERGE_CONCEPTS, MERGE_SCENE, conceptXs, dayFraction } from './merge-specimen';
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

  it('lifts every carried row in one frame, after the walk has written its last path', () => {
    const carried = HARNESS_SCENE.rows.filter(row => row.moves);
    expect(carried.length).toBeGreaterThan(0);
    for (const row of carried) expect(row.lifts).toBe(true);
    expect(HARNESS_SCENE.liftAt).toBeGreaterThanOrEqual(Math.max(...HARNESS_SCENE.rows.map(row => row.writeAt)) + BEAT.base);
    for (const row of HARNESS_SCENE.rows.filter(other => !other.moves)) expect(row.listY).toBe(row.laneY);
  });

  it('rides each bar in the seam under its row, clear of its glyphs and of the row below', () => {
    expect(ROW_BAR_BOX.top - ROW_INK_BOX.bottom).toBeGreaterThanOrEqual(2);
    expect(ROW_INK_BOX.top + 22 - ROW_BAR_BOX.bottom).toBeGreaterThanOrEqual(2);
  });

  it('never lets a bar cross a visible path, sampled every millisecond', () => {
    let worst = { overlap: -Infinity, at: 0, pair: '' };
    for (let t = 0; t <= HARNESS_SCENE.end + 1; t += 1) {
      const texts = harnessTextsAt(HARNESS_SCENE, t);
      for (const bar of harnessBarsAt(HARNESS_SCENE, t)) {
        const seam = { top: bar.y + ROW_BAR_BOX.top, bottom: bar.y + ROW_BAR_BOX.bottom };
        for (const text of texts) {
          const box = { top: text.y + ROW_INK_BOX.top, bottom: text.y + ROW_INK_BOX.bottom };
          const overlap = Math.min(seam.bottom, box.bottom) - Math.max(seam.top, box.top);
          if (overlap > worst.overlap) worst = { overlap, at: t, pair: `${bar.path} over ${text.path}` };
          expect(crosses(seam, box), `${bar.path} over ${text.path} at ${t} ms`).toBe(false);
        }
      }
    }
    // The closest any bar comes to any visible glyph, whatever overshoot the spring adds.
    expect(-worst.overlap, JSON.stringify(worst)).toBeGreaterThanOrEqual(GLYPH_CLEARANCE_PX);
  });

  it('writes each moving path back within two frames of its bar landing, and a passed-over one once the last bar has gone by', () => {
    expect(HARNESS_SCENE.rows.filter((row) => row.moves).length).toBeGreaterThan(0);
    expect(HARNESS_SCENE.rows.filter((row) => !row.moves && row.lifts).length).toBeGreaterThan(0);
    for (const row of HARNESS_SCENE.rows) {
      if (row.moves) expect(row.landAt - row.barLandAt).toBeGreaterThanOrEqual(0);
      if (row.moves) expect(row.landAt - row.barLandAt).toBeLessThanOrEqual(34);
      else if (row.lifts) expect(row.landAt).toBeGreaterThan(row.barLandAt);
    }
  });

  it('starts the bars in run order a stagger apart, once the lift has faded, and lands each on the surface spring', () => {
    const carried = [...HARNESS_SCENE.rows.filter(row => row.moves)].sort((a, b) => a.moveAt - b.moveAt);
    expect(carried[0].moveAt).toBe(HARNESS_SCENE.liftAt + BEAT.fast);
    carried.forEach((row, i) => {
      if (i > 0) expect(row.moveAt - carried[i - 1].moveAt).toBe(BEAT.stagger);
      expect(row.barLandAt - row.moveAt).toBe(PREVIEW_SPRING.surface.landMs);
    });
    expect(carried.at(-1)!.moveAt - carried[0].moveAt).toBeLessThanOrEqual(8 * BEAT.stagger);
  });

  it('keeps every two visible paths a row apart at every moment, sampled every 8 ms', () => {
    let closest = Infinity;
    for (let t = 0; t <= HARNESS_SCENE.end; t += 8) {
      const texts = harnessTextsAt(HARNESS_SCENE, t);
      for (let i = 0; i < texts.length; i += 1) {
        for (let j = i + 1; j < texts.length; j += 1) closest = Math.min(closest, Math.abs(texts[i].y - texts[j].y));
      }
    }
    expect(closest).toBeGreaterThanOrEqual(TEXT_CLEARANCE_PX);
  });

  it('shows every path once at rest, in its lane', () => {
    const rest = harnessTextsAt(HARNESS_SCENE, HARNESS_SCENE.end + 1);
    expect(rest.map(text => text.path).sort()).toEqual(HARNESS_FILES.map(file => file.path).sort());
    for (const text of rest) expect(text.y).toBe(HARNESS_SCENE.rows.find(row => row.path === text.path)!.laneY);
  });

  it('names a lane before its first row lands and draws its line after its last', () => {
    for (const lane of HARNESS_SCENE.lanes) {
      const rows = HARNESS_SCENE.rows.filter(row => row.lane === lane.lane);
      expect(lane.count).toBe(rows.length);
      expect(lane.nameAt).toBeLessThan(Math.min(...rows.map(row => row.landAt)));
      expect(lane.lineAt + BEAT.fast).toBe(Math.max(...rows.map(row => row.landAt)));
    }
    expect(HARNESS_LANES).toHaveLength(HARNESS_SCENE.lanes.length);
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
});

describe('merge columns', () => {
  /** Pairs of lines whose ends swap order between the merges and the concepts: each such pair crosses once. */
  function crossings(widthPx: number): number {
    const columns = conceptXs(widthPx);
    const lines = MERGE_SCENE.links.map(link => ({ from: dayFraction(MERGES[link.merge].minute) * widthPx, to: columns[link.concept] }));
    let count = 0;
    for (let i = 0; i < lines.length; i += 1) {
      for (let j = i + 1; j < lines.length; j += 1) if ((lines[i].from - lines[j].from) * (lines[i].to - lines[j].to) < 0) count += 1;
    }
    return count;
  }

  it.each([608, 640])('lets at most two lines cross at %i px', (widthPx) => {
    expect(crossings(widthPx)).toBeLessThanOrEqual(2);
  });

  it('falls back to the quarter centres where four labels cannot keep apart', () => {
    expect(MERGE_CONCEPTS.map(concept => conceptXs(480)[concept])).toEqual([60, 180, 300, 420]);
  });

  it('keeps every two labels apart and inside the plate', () => {
    for (const widthPx of [520, 608, 640]) {
      const xs = MERGE_CONCEPTS.map(concept => conceptXs(widthPx)[concept]).sort((a, b) => a - b);
      xs.forEach((x, i) => {
        expect(x).toBeGreaterThanOrEqual(56);
        expect(x).toBeLessThanOrEqual(widthPx - 56);
        if (i > 0) expect(x - xs[i - 1]).toBeGreaterThanOrEqual(127.5);
      });
    }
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
});
