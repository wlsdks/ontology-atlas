import { describe, expect, it } from 'vitest';
import { underCollation } from '../../../../tests/helpers/under-collation';
import { captionNormal, captionWithinFlatBudget, placeRelationCaptions, relationCaptionText, SLIDES_PER_FRAME, type PlacedRelationCaption, type RelationCaption } from './relation-captions';

interface Box { minX: number; minY: number; maxX: number; maxY: number }
const meets = (a: Box, b: Box) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;

function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** A focus with `lines` bent lines to named discs, among `count` marks in all. */
function randomScene(random: () => number, lines: number, count: number) {
  const width = 1512;
  const height = 900;
  const box = (x: number, y: number, w: number, h: number): Box => ({ minX: x - w / 2, maxX: x + w / 2, minY: y - h / 2, maxY: y + h / 2 });
  const focus = { x: width * (0.3 + random() * 0.4), y: height * (0.3 + random() * 0.4) };
  const marks = [box(focus.x, focus.y, 52, 52)];
  const captions: RelationCaption[] = [];
  for (let i = 0; i < lines; i += 1) {
    const far = { x: random() * width, y: random() * height };
    const c = { x: (focus.x + far.x) / 2 + (random() - 0.5) * 80, y: (focus.y + far.y) / 2 + (random() - 0.5) * 80 };
    const [a, b] = random() < 0.5 ? [focus, far] : [far, focus];
    captions.push({ edgeId: `edge ${Math.floor(random() * 1e9)}`, text: ['Depends on', 'Is a', 'Related to'][i % 3]!, x: (a.x + 2 * c.x + b.x) / 4, y: (a.y + 2 * c.y + b.y) / 4, priority: 4, normal: captionNormal(a, b), line: { a, c, b } });
    marks.push(box(far.x, far.y, 22, 22), box(far.x, far.y + 20, 40 + random() * 90, 16));
  }
  while (marks.length < count) marks.push(random() < 0.35 ? box(random() * width, random() * height, 40 + random() * 90, 16) : box(random() * width, random() * height, 10, 10));
  return { captions, marks, safe: { left: 60, right: width - 380, top: 90, bottom: height - 40 } };
}

describe('map relation meaning captions', () => {
  it('preserves subject-to-target direction without inventing direction for association', () => {
    expect(relationCaptionText('depends on', { x: 0, y: 0 }, { x: 10, y: 0 }, true)).toBe('→ depends on');
    expect(relationCaptionText('depends on', { x: 10, y: 0 }, { x: 0, y: 0 }, true)).toBe('← depends on');
    expect(relationCaptionText('related to', { x: 10, y: 0 }, { x: 0, y: 0 }, false)).toBe('related to');
  });
  it('protects concept labels and bounds while giving the selected predicate priority', () => {
    const result = placeRelationCaptions([
      { edgeId: 'contains', text: 'contains', x: 150, y: 80, priority: 0 },
      { edgeId: 'depends', text: 'depends on', x: 150, y: 80, priority: 2 },
      { edgeId: 'occluded', text: 'contains', x: 80, y: 80, priority: 0 },
      { edgeId: 'offscreen', text: 'contains', x: 290, y: 80, priority: 0 },
    ], [{ minX: 60, maxX: 100, minY: 60, maxY: 100 }], { left: 16, right: 284, top: 16, bottom: 180 }, (text) => text.length * 6, 20);
    expect(result.map((item) => item.edgeId)).toEqual(['depends']);
  });
  it('moves a caption beside its line when the line midpoint is under a concept label', () => {
    const normal = captionNormal({ x: 100, y: 80 }, { x: 200, y: 80 });
    expect(normal).toEqual({ x: 0, y: -1 });
    const reversed = captionNormal({ x: 200, y: 80 }, { x: 100, y: 80 })!;
    expect([reversed.x + 0, reversed.y]).toEqual([0, -1]);
    const label = { minX: 140, maxX: 220, minY: 74, maxY: 86 };
    const safe = { left: 16, right: 284, top: 16, bottom: 180 };
    const under = { edgeId: 'depends', text: 'depends on', x: 150, y: 80, priority: 5 };
    expect(placeRelationCaptions([under], [label], safe, (text) => text.length * 6, 20)).toEqual([]);
    const [placed] = placeRelationCaptions([{ ...under, normal }], [label], safe, (text) => text.length * 6, 20);
    expect(placed).toMatchObject({ edgeId: 'depends', x: 150, y: 60, minY: 50, maxY: 70 });
    expect(placed).not.toHaveProperty('normal');
    const [far] = placeRelationCaptions([{ ...under, normal }], [label, { minX: 0, maxX: 300, minY: 55, maxY: 72 }, { minX: 0, maxX: 300, minY: 88, maxY: 120 }], safe, (text) => text.length * 6, 20);
    expect(far).toMatchObject({ x: 150, y: 40 });
    expect(placeRelationCaptions([{ ...under, normal }], [label, { minX: 0, maxX: 300, minY: 20, maxY: 72 }, { minX: 0, maxX: 300, minY: 88, maxY: 140 }], safe, (text) => text.length * 6, 20)).toEqual([]);
  });
  it('slides a caption along its own line to the clear place nearest the middle when every place there is taken', () => {
    const safe = { left: 0, right: 400, top: 0, bottom: 200 };
    const measure = (text: string) => text.length * 6;
    const line = { a: { x: 50, y: 100 }, c: { x: 200, y: 100 }, b: { x: 350, y: 100 } };
    const caption = { edgeId: 'depends', text: 'depends on', x: 200, y: 100, priority: 4, normal: captionNormal(line.a, line.b) };
    const name = { minX: 160, maxX: 240, minY: 40, maxY: 160 };
    expect(placeRelationCaptions([caption], [name], safe, measure, 20)).toEqual([]);
    const [slid] = placeRelationCaptions([{ ...caption, line, slides: true }], [name], safe, measure, 20);
    expect(slid).toMatchObject({ edgeId: 'depends', x: 125, y: 100, minX: 91, maxX: 159 });
    expect(slid).not.toHaveProperty('line');
    const [middle] = placeRelationCaptions([{ ...caption, line, slides: true }], [{ ...name, minY: 40, maxY: 85 }], safe, measure, 20);
    expect(middle).toMatchObject({ x: 200, y: 100 });
    expect(placeRelationCaptions([{ ...caption, line, slides: true }], [{ minX: 0, maxX: 400, minY: 40, maxY: 160 }], safe, measure, 20)).toEqual([]);
  });
  describe('for a caption that stood somewhere the frame before', () => {
    const safe = { left: 0, right: 400, top: 0, bottom: 200 };
    const measure = (text: string) => text.length * 6;
    const line = { a: { x: 50, y: 100 }, c: { x: 200, y: 100 }, b: { x: 350, y: 100 } };
    const caption = { edgeId: 'depends', text: 'depends on', x: 200, y: 100, priority: 4, normal: captionNormal(line.a, line.b), line, slides: true };
    const held = { along: 0.75, row: 0 };
    const onHeldSeat = { minX: 260, maxX: 290, minY: 90, maxY: 110 };

    it('keeps its place while that place stays clear, even once the middle is free', () => {
      const [kept] = placeRelationCaptions([{ ...caption, held }], [], safe, measure, 20);
      expect(kept).toMatchObject({ x: 275, y: 100, seat: held, leaving: false });
    });
    it('keeps its place ahead of a newcomer that ranks before it', () => {
      const newcomer = { ...caption, edgeId: 'a newcomer', x: 275, y: 100, line: undefined, normal: undefined, priority: 5 };
      const placed = placeRelationCaptions([newcomer, { ...caption, held }], [], safe, measure, 20);
      expect(placed.map((item) => item.edgeId)).toEqual(['depends']);
    });
    it('leaves from where it stands when a mark takes its place, and no other caption comes there meanwhile', () => {
      const other = { ...caption, edgeId: 'other', x: 275, y: 130, line: undefined, normal: { x: 0, y: -1 } };
      const placed = placeRelationCaptions([{ ...caption, held }, other], [onHeldSeat, { minX: 240, maxX: 310, minY: 121, maxY: 139 }], safe, measure, 20);
      expect(placed[0]).toMatchObject({ edgeId: 'depends', x: 275, y: 100, seat: held, leaving: true });
      expect(placed[1]).toMatchObject({ edgeId: 'other', leaving: false });
      expect(placed[1]!.minY).toBeGreaterThanOrEqual(placed[0]!.maxY);
    });
    it('takes its new place at once where nothing fades', () => {
      const placed = placeRelationCaptions([{ ...caption, held }], [onHeldSeat], safe, measure, 20, { fades: false });
      expect(placed).toHaveLength(1);
      expect(placed[0]).toMatchObject({ x: 200, y: 100, seat: { along: 0.5, row: 0 }, leaving: false });
    });
    it('leaves a place along a line that is no longer drawn whole', () => {
      const [placed] = placeRelationCaptions([{ ...caption, slides: false, held }], [], safe, measure, 20);
      expect(placed).toMatchObject({ seat: held, leaving: true });
    });
  });
  it('slides without moving or dropping a caption that fits at its middle, in 2,000 random scenes', () => {
    const random = randomFrom(12345);
    const seen = { fitting: 0, slid: 0 };
    for (let scene = 0; scene < 2000; scene += 1) {
      const { captions, marks, safe } = randomScene(random, 3 + Math.floor(random() * 14), 30 + Math.floor(random() * 170));
      const place = (slides: boolean, held?: readonly PlacedRelationCaption[]) => placeRelationCaptions(
        captions.map((caption) => ({ ...caption, slides, held: held?.find((item) => item.edgeId === caption.edgeId)?.seat })), marks, safe, (text) => text.length * 6.2, 20);
      const fitting = place(false);
      const placed = place(true);
      for (const caption of fitting) expect(placed.find((item) => item.edgeId === caption.edgeId), `scene ${scene}`).toEqual(caption);
      for (const [i, caption] of placed.entries()) {
        expect([...marks, ...placed.slice(i + 1)].some((box) => meets(caption, box)), `scene ${scene}: ${caption.edgeId} stands clear`).toBe(false);
      }
      const byId = (items: readonly PlacedRelationCaption[]) => items.toSorted((a, b) => a.edgeId.localeCompare(b.edgeId));
      expect(byId(place(true, placed)), `scene ${scene}: the next frame holds every seat`).toEqual(byId(placed));
      seen.fitting += fitting.length;
      seen.slid += placed.length - fitting.length;
    }
    expect(seen.fitting).toBeGreaterThan(10_000);
    expect(seen.slid).toBeGreaterThan(1000);
  });
  it('lets a set number of captions look along their lines in one frame, first come by rank', () => {
    const safe = { left: 0, right: 400, top: 0, bottom: 4000 };
    // One line per 100 px of height: all but the last are covered whole, the last only at its middle.
    const drawnBehind = (covered: number) => {
      const lines = Array.from({ length: covered + 1 }, (_, i) => ({ a: { x: 50, y: 50 + i * 100 }, c: { x: 200, y: 50 + i * 100 }, b: { x: 350, y: 50 + i * 100 } }));
      const captions = lines.map((line, i) => ({ edgeId: `line ${String(i).padStart(3, '0')}`, text: 'depends on', ...line.c, priority: 4, normal: captionNormal(line.a, line.b), line, slides: true }));
      const marks = lines.map((line, i) => ({ minX: i < covered ? 0 : 160, maxX: i < covered ? 400 : 240, minY: line.a.y - 49, maxY: line.a.y + 49 }));
      return placeRelationCaptions(captions, marks, safe, (text) => text.length * 6, 20).length;
    };
    expect(drawnBehind(SLIDES_PER_FRAME - 1)).toBe(1);
    expect(drawnBehind(SLIDES_PER_FRAME)).toBe(0);
  });
  it('under the path lens covers only what the lens sank, never a path member or another caption', () => {
    const safe = { left: 16, right: 284, top: 16, bottom: 180 };
    const measure = (text: string) => text.length * 6;
    const caption = { edgeId: 'shown', text: 'depends on', x: 150, y: 80, priority: 5 };
    const name = { minX: 140, maxX: 220, minY: 74, maxY: 86 };
    expect(placeRelationCaptions([caption], [{ ...name, sunk: true }], safe, measure, 20).map((item) => item.edgeId)).toEqual(['shown']);
    expect(placeRelationCaptions([caption], [{ ...name, sunk: false }], safe, measure, 20)).toEqual([]);
    expect(placeRelationCaptions([caption, { ...caption, edgeId: 'later', priority: 1 }], [{ ...name, sunk: true }], safe, measure, 20).map((item) => item.edgeId)).toEqual(['shown']);
  });
  it('gives a contested spot to the same caption whatever the machine locale', () => {
    const place = () => placeRelationCaptions([
      { edgeId: 'edge:결제', text: 'pays', x: 150, y: 80, priority: 1 },
      { edgeId: 'edge:auth', text: 'signs in', x: 150, y: 80, priority: 1 },
    ], [], { left: 16, right: 284, top: 16, bottom: 180 }, (text) => text.length * 6, 20).map((item) => item.edgeId);
    expect(underCollation('ko', place)).toEqual(underCollation('en', place));
  });
});

describe('the flat caption budget in a view that draws every concept', () => {
  const base = { attended: false, touchesFocus: false, spine: false, folded: false };
  it('at rest names the spine and nothing else', () => {
    expect(captionWithinFlatBudget({ ...base, spine: true })).toBe(true);
    expect(captionWithinFlatBudget(base)).toBe(false);
  });
  it("names the focused concept's relations, except those the flat map folds behind a chip", () => {
    expect(captionWithinFlatBudget({ ...base, touchesFocus: true })).toBe(true);
    expect(captionWithinFlatBudget({ ...base, touchesFocus: true, folded: true })).toBe(false);
    expect(captionWithinFlatBudget({ ...base, spine: true, folded: true })).toBe(false);
  });
  it('always names the relation a person is reading', () => {
    expect(captionWithinFlatBudget({ ...base, attended: true, folded: true })).toBe(true);
  });
});
