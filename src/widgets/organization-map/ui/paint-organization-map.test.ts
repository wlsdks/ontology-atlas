import { afterEach, describe, expect, it, vi } from 'vitest';

import type { OrganizationMapDocument, OrganizationMapLink } from '../model/organization-map-input';
import { DIFFERS_SIGN, paintOrganizationMap, type OrganizationMapFrameReport } from './paint-organization-map';
import type { OrganizationMapTokens } from './read-organization-map-tokens';

type Stroke = { dash: number[]; ink: string; alpha: number };

/** A 2D context that records each line it strokes (its dash and ink), each shape it fills, and each text. */
function recordingContext() {
  const strokes: Stroke[] = [];
  const fills: string[] = [];
  const texts: Array<{ text: string; ink: string }> = [];
  let dash: number[] = [];
  const context = {
    strokeStyle: '', fillStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', font: '', textAlign: 'left', textBaseline: 'top',
    globalAlpha: 1, globalCompositeOperation: 'source-over',
    setLineDash(next: number[]) { dash = next; },
    stroke() { strokes.push({ dash, ink: context.strokeStyle, alpha: context.globalAlpha as number }); },
    fill() { fills.push(context.fillStyle); },
    fillText(text: string) { texts.push({ text, ink: context.fillStyle }); },
    measureText: (text: string) => ({ width: text.length * 6 }),
  } as Record<string, unknown> & { strokeStyle: string; fillStyle: string };
  for (const name of ['setTransform', 'clearRect', 'beginPath', 'moveTo', 'lineTo', 'arc', 'arcTo', 'closePath', 'roundRect', 'fillRect', 'save', 'restore', 'translate', 'scale']) {
    context[name] = () => {};
  }
  return { context: context as unknown as CanvasRenderingContext2D, strokes, fills, texts };
}

const INK = {
  nodeFill: 'fill', nodeRing: 'ring', glyph: 'glyph', title: 'title', titleHub: 'title-hub', titleAnchor: 'title-anchor', titleStrong: 'title-strong', link: 'link', linkLit: 'link-lit',
  stub: 'stub', ground: 'ground', selectedRing: 'selected', focusRing: 'focus', differs: 'differs', pastDue: 'past-due',
};
const TOKENS = {
  ink: INK, radius: 9, stepRatio: 1.26, dotBelowPx: 5, pickMinPx: 6, titlePx: 11, titleGapPx: 4, linkLabelPx: 10, recedeAlpha: 0.16,
  stubLength: 9, stubRing: 2.6, fontFamily: 'sans-serif',
} as unknown as OrganizationMapTokens;

const doc = (slug: string, x: number, y = 0, extra: Partial<OrganizationMapDocument> = {}): OrganizationMapDocument => ({
  slug, type: 'role', title: slug, x, y, home: null, notKnown: [], pastDue: false, degree: 1, ...extra,
});

/** Paints documents at their own `x`/`y` (the camera at the origin) and returns what was drawn. */
function paintScene(scene: {
  documents: OrganizationMapDocument[];
  links?: OrganizationMapLink[];
  selectedSlug?: string | null;
  scale?: number;
  pointer?: { x: number; y: number };
  report?: OrganizationMapFrameReport;
}) {
  const recorder = recordingContext();
  paintOrganizationMap({
    ctx: recorder.context, viewport: { width: 800, height: 600 }, dpr: 1, view: { x: 0, y: 0, scale: scene.scale ?? 1 },
    documents: scene.documents, links: scene.links ?? [],
    positionOf: (slug) => scene.documents.find((document) => document.slug === slug) ?? null,
    emphasisOf: () => 1, selectedSlug: scene.selectedSlug ?? null, hoveredSlug: null, keyboardSlug: null, stubAngleOf: () => 0,
    tokens: TOKENS, relationLabel: (says) => says, typeLabel: (type) => type, pointer: scene.pointer ?? null, report: scene.report,
  });
  return recorder;
}

/** Paints one line between two documents, `lit` 0 at rest to 1 lit, and returns its strokes and texts. */
function paintLink(link: Omit<OrganizationMapLink, 'from' | 'to' | 'says'>, lit = 0) {
  const recorder = recordingContext();
  const documents = [doc('a', -100), doc('b', 100)];
  paintOrganizationMap({
    ctx: recorder.context, viewport: { width: 400, height: 300 }, dpr: 1, view: { x: 0, y: 0, scale: 1 },
    documents, links: [{ from: 'a', to: 'b', says: 'reports_to', ...link }],
    positionOf: (slug) => documents.find((document) => document.slug === slug) ?? null,
    emphasisOf: () => 1, lineLitOf: (slug) => (slug === 'a' ? lit : 0), selectedSlug: null, hoveredSlug: null, keyboardSlug: null, stubAngleOf: () => 0,
    tokens: TOKENS, relationLabel: (says) => says, typeLabel: (type) => type,
  });
  const lines = recorder.strokes.filter((stroke) => ['link', 'link-lit', 'differs'].includes(stroke.ink));
  return { line: lines[0], lines, texts: recorder.texts };
}

const styleOf = (stroke: Stroke) => (stroke.dash.length === 0 ? 'solid' : stroke.dash[0] < 1 ? 'dotted' : 'dashed');

describe('painting a relation on the organization map', () => {
  it.each([
    [['seen', 'said'] as const, 'solid'],
    [['written', 'said'] as const, 'dashed'],
    [['said'] as const, 'dotted'],
  ])('strokes a lit line of bases %j by the first present, %s, in the lit ink', (bases, expected) => {
    const { lines } = paintLink({ bases: [...bases], differs: false }, 1);
    expect(lines.map((line) => [styleOf(line), line.ink])).toEqual([[expected, 'link-lit']]);
  });

  it.each([[['seen'] as const], [['written'] as const], [['said'] as const]])('strokes a line of bases %j at rest as one solid line in the quiet ink', (bases) => {
    const { lines } = paintLink({ bases: [...bases], differs: false }, 0);
    expect(lines.map((line) => [styleOf(line), line.ink])).toEqual([['solid', 'link']]);
  });

  it('cross-fades the quiet stroke into the pattern while a line lights, so the pattern never snaps in', () => {
    const { lines } = paintLink({ bases: ['said'], differs: false }, 0.25);
    expect(lines.map((line) => [styleOf(line), line.ink, line.alpha])).toEqual([['solid', 'link', 0.75], ['dotted', 'link-lit', 0.25]]);
  });

  it('paints a link whose accounts differ in the differs ink with its sign at rest and lit, and a plain link without it', () => {
    const lit = paintLink({ bases: ['said'], differs: true }, 1);
    expect(lit.lines.map((line) => [styleOf(line), line.ink])).toContainEqual(['dotted', 'differs']);
    expect(lit.texts).toContainEqual({ text: DIFFERS_SIGN, ink: 'differs' });
    const differing = paintLink({ bases: ['written'], differs: true });
    expect(differing.line.ink).toBe('differs');
    expect(differing.texts).toContainEqual({ text: DIFFERS_SIGN, ink: 'differs' });
    const plain = paintLink({ bases: ['written'], differs: false });
    expect(plain.line.ink).toBe('link');
    expect(plain.texts.map((entry) => entry.text)).not.toContain(DIFFERS_SIGN);
  });
});

describe('nodes on the organization map at a far zoom', () => {
  afterEach(() => vi.unstubAllGlobals());

  const glyphStrokes = (scale: number) => {
    vi.stubGlobal('Path2D', class { addPath() {} });
    const recorder = paintScene({
      documents: [doc('quiet', -200, 0, { degree: 0 }), doc('busy', 0, 0, { degree: 16 }), doc('late', 200, 0, { degree: 0, pastDue: true })],
      scale,
    });
    return { glyphs: recorder.strokes.filter((stroke) => stroke.ink === 'glyph').length, fills: recorder.fills };
  };

  it('turns every node to a dot at the same zoom, however connected, in the quiet fill', () => {
    // At 0.5 the busiest node is still drawn 7.7 px wide while the least is 4.5: all dots or none.
    const far = glyphStrokes(0.5);
    expect(far.glyphs).toBe(0);
    expect(far.fills).toEqual(['fill', 'fill', 'fill']);
    expect(glyphStrokes(0.6).glyphs).toBe(3);
  });
});

describe('words on the organization map', () => {
  const titlesDrawn = (recorder: ReturnType<typeof recordingContext>) => recorder.texts.map((entry) => entry.text);

  /** Paints a scene at rest and returns each drawn title's box by slug, in canvas pixels. */
  const titleBoxes = (documents: OrganizationMapDocument[]) => {
    const report: OrganizationMapFrameReport = { documents: [], links: [], titles: [], labels: [] };
    paintScene({ documents, report });
    return { boxes: new Map(report.titles.map((title) => [title.slug, title])), report };
  };
  // The camera centres world 0, 0 at canvas 400, 300.
  const X = 400;
  const Y = 300;

  it('moves a title off another node to its next place, and back below once that node is gone', () => {
    const crossed = doc('crossed', 0, 0, { title: 'a title that crosses', degree: 0 });
    const blocker = doc('blocker', 0, 28, { degree: 4, title: '' });
    const moved = titleBoxes([crossed, blocker]).boxes.get('crossed')!;
    expect(moved.left).toBeGreaterThan(X);
    expect(moved.bottom).toBeLessThan(Y + 28 - 12);
    expect(titleBoxes([crossed]).boxes.get('crossed')!.top).toBeGreaterThan(Y);
  });

  it('gives the room both want to the hub, moves the quiet title to its next place, and leaves it out with none', () => {
    const hub = doc('hub', 0, 0, { type: 'work', degree: 8, title: 'hubhubhub' });
    const quiet = doc('quiet', 40, 0, { type: 'work', degree: 0, title: 'quiet' });
    const both = titleBoxes([quiet, hub]).boxes;
    expect(both.get('hub')!.top).toBeGreaterThan(Y);
    expect(both.get('quiet')!.left).toBeGreaterThan(X + 40);
    // Marks to its right and above: below is the hub's, left is the hub's mark, so the quiet title is left out.
    const walled = titleBoxes([quiet, hub, doc('z-right', 70, 0, { type: 'work', title: '' }), doc('z-above', 40, -30, { type: 'work', title: '' })]);
    expect(walled.boxes.get('hub')!.top).toBeGreaterThan(Y);
    expect(walled.report.documents.find((entry) => entry.slug === 'quiet')!.titled).toBe(false);
  });

  it('names a unit before a busier quiet document that wants the same room', () => {
    const unit = doc('unit', 0, 0, { type: 'unit', degree: 0, title: 'unitunitunit' });
    const busier = doc('busier', 60, 0, { type: 'work', degree: 3, title: 'busier' });
    const boxes = titleBoxes([busier, unit]).boxes;
    expect(boxes.get('unit')!.top).toBeGreaterThan(Y);
    expect(boxes.get('busier')!.top).toBeLessThan(Y);
  });

  it('keeps a third of a line between two titles: one two pixels from another moves, one twelve away stays below', () => {
    const a = doc('a', 0, 0, { type: 'work', degree: 0, title: 'aaaa' });
    const near = titleBoxes([a, doc('b', 30, 0, { type: 'work', degree: 0, title: 'bbbb' })]).boxes;
    expect(near.get('b')!.top).toBeLessThan(Y);
    const apart = titleBoxes([a, doc('b', 40, 0, { type: 'work', degree: 0, title: 'bbbb' })]).boxes;
    expect(apart.get('b')!.top).toBeGreaterThan(Y);
  });

  it('names only the units far out where every node is a dot, and every document closer in', () => {
    vi.stubGlobal('Path2D', class { addPath() {} });
    const documents = [doc('claims', -300, 0, { type: 'unit' }), doc('lead', 0), doc('finance', 300, 0, { type: 'unit' })];
    expect(titlesDrawn(paintScene({ documents, scale: 0.3 }))).toEqual(['claims', 'finance']);
    expect(titlesDrawn(paintScene({ documents, scale: 1 })).sort()).toEqual(['claims', 'finance', 'lead']);
  });

  // Two lines so short and close that each name has one place, and the two places overlap.
  const twoNames = (pointer?: { x: number; y: number }) =>
    titlesDrawn(paintScene({
      selectedSlug: 'a',
      pointer,
      documents: [doc('a', 0, 0, { degree: 2 }), doc('near', 46, 0), doc('far', 47, 1)],
      links: [
        { from: 'a', to: 'far', says: 'l', bases: ['seen'], differs: false },
        { from: 'a', to: 'near', says: 's', bases: ['seen'], differs: false },
      ],
    }));

  it('keeps the name of the shorter of two lines whose names would overlap, or of the line nearer the pointer', () => {
    expect(twoNames()).toContain('s');
    expect(twoNames()).not.toContain('l');
    // The pointer just past the longer line's end: that line is nearer it (the camera centres 0, 0 at 400, 300).
    const byPointer = twoNames({ x: 400 + 47, y: 300 + 3 });
    expect(byPointer).toContain('l');
    expect(byPointer).not.toContain('s');
  });

  it('moves a name along its line when its middle is taken, rather than leave it to the panel', () => {
    const scene = (blocked: boolean) => paintScene({
      selectedSlug: 'a',
      documents: [doc('a', 0, 0, { degree: 1 }), doc('b', 300, 0), ...(blocked ? [doc('blocker', 150, 0, { degree: 8, title: '' })] : [])],
      links: [{ from: 'a', to: 'b', says: 'reports_to', bases: ['seen'], differs: false }],
    });
    expect(titlesDrawn(scene(false))).toContain('reports_to');
    expect(titlesDrawn(scene(true))).toContain('reports_to');
  });

  it('draws every title on an opaque ground backing, in the step its type and lines give it', () => {
    const report: OrganizationMapFrameReport = { documents: [], links: [], titles: [], labels: [] };
    const recorder = paintScene({
      documents: [doc('team', -200, 0, { type: 'unit', degree: 1 }), doc('busy', 0, 0, { type: 'work', degree: 9 }), doc('quiet', 200, 0, { type: 'goal', degree: 2 })],
      report,
    });
    expect(Object.fromEntries(recorder.texts.map((entry) => [entry.text, entry.ink]))).toEqual({ team: 'title-anchor', busy: 'title-hub', quiet: 'title' });
    expect(report.titles.map((title) => title.backingAlpha)).toEqual([1, 1, 1]);
  });
});
