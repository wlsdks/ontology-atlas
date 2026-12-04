import { afterEach, describe, expect, it, vi } from 'vitest';

import type { OrganizationMapDocument, OrganizationMapLink } from '../model/organization-map-input';
import { DIFFERS_SIGN, paintOrganizationMap } from './paint-organization-map';
import type { OrganizationMapTokens } from './read-organization-map-tokens';

type Stroke = { dash: number[]; ink: string };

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
    stroke() { strokes.push({ dash, ink: context.strokeStyle }); },
    fill() { fills.push(context.fillStyle); },
    fillText(text: string) { texts.push({ text, ink: context.fillStyle }); },
    measureText: (text: string) => ({ width: text.length * 6 }),
  } as Record<string, unknown> & { strokeStyle: string; fillStyle: string };
  for (const name of ['setTransform', 'clearRect', 'beginPath', 'moveTo', 'lineTo', 'arc', 'roundRect', 'fillRect', 'save', 'restore', 'translate', 'scale']) {
    context[name] = () => {};
  }
  return { context: context as unknown as CanvasRenderingContext2D, strokes, fills, texts };
}

const INK = {
  nodeFill: 'fill', nodeRing: 'ring', glyph: 'glyph', title: 'title', titleStrong: 'title-strong', link: 'link', linkLit: 'link-lit',
  stub: 'stub', ground: 'ground', selectedRing: 'selected', focusRing: 'focus', differs: 'differs', pastDue: 'past-due',
};
const TOKENS = {
  ink: INK, radius: 9, radiusGain: 1.6, dotBelowPx: 5, pickMinPx: 6, titlePx: 11, titleGapPx: 4, linkLabelPx: 10, recedeAlpha: 0.16,
  stubLength: 9, stubRing: 2.6, fontFamily: 'sans-serif',
} as unknown as OrganizationMapTokens;

const doc = (slug: string, x: number, y = 0, extra: Partial<OrganizationMapDocument> = {}): OrganizationMapDocument => ({
  slug, type: 'role', title: slug, x, y, home: null, notKnown: [], pastDue: false, degree: 1, ...extra,
});

/** Paints documents at their own `x`/`y` (the camera at the origin) and returns what was drawn. */
function paintScene(scene: { documents: OrganizationMapDocument[]; links?: OrganizationMapLink[]; selectedSlug?: string | null; scale?: number }) {
  const recorder = recordingContext();
  paintOrganizationMap({
    ctx: recorder.context, viewport: { width: 800, height: 600 }, dpr: 1, view: { x: 0, y: 0, scale: scene.scale ?? 1 },
    documents: scene.documents, links: scene.links ?? [],
    positionOf: (slug) => scene.documents.find((document) => document.slug === slug) ?? null,
    emphasisOf: () => 1, selectedSlug: scene.selectedSlug ?? null, hoveredSlug: null, keyboardSlug: null, stubAngleOf: () => 0,
    tokens: TOKENS, relationLabel: (says) => says, typeLabel: (type) => type,
  });
  return recorder;
}

function paintLink(link: Omit<OrganizationMapLink, 'from' | 'to' | 'says'>) {
  const recorder = recordingContext();
  const documents = [doc('a', -100), doc('b', 100)];
  paintOrganizationMap({
    ctx: recorder.context, viewport: { width: 400, height: 300 }, dpr: 1, view: { x: 0, y: 0, scale: 1 },
    documents, links: [{ from: 'a', to: 'b', says: 'reports_to', ...link }],
    positionOf: (slug) => documents.find((document) => document.slug === slug) ?? null,
    emphasisOf: () => 1, selectedSlug: null, hoveredSlug: null, keyboardSlug: null, stubAngleOf: () => 0,
    tokens: TOKENS, relationLabel: (says) => says, typeLabel: (type) => type,
  });
  const line = recorder.strokes.find((stroke) => stroke.ink === 'link' || stroke.ink === 'differs')!;
  return { line, texts: recorder.texts };
}

describe('painting a relation on the organization map', () => {
  it.each([
    [['seen', 'said'] as const, 'solid'],
    [['written', 'said'] as const, 'dashed'],
    [['said'] as const, 'dotted'],
  ])('strokes bases %j by the first present, %s', (bases, expected) => {
    const { line } = paintLink({ bases: [...bases], differs: false });
    const stroke = line.dash.length === 0 ? 'solid' : line.dash[0] < 1 ? 'dotted' : 'dashed';
    expect(stroke).toBe(expected);
  });

  it('paints a link whose accounts differ in the differs ink with its sign, and a plain link without it', () => {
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

  it('skips a title that would cross another node and keeps it once that node is gone', () => {
    const below = doc('crossed', 0, 0, { title: 'a title that crosses', degree: 0 });
    const blocker = doc('blocker', 0, 28, { degree: 4 });
    expect(titlesDrawn(paintScene({ documents: [below, blocker] }))).not.toContain('a title that crosses');
    expect(titlesDrawn(paintScene({ documents: [below] }))).toContain('a title that crosses');
  });

  it('names only the units far out where every node is a dot, and every document closer in', () => {
    vi.stubGlobal('Path2D', class { addPath() {} });
    const documents = [doc('claims', -300, 0, { type: 'unit' }), doc('lead', 0), doc('finance', 300, 0, { type: 'unit' })];
    expect(titlesDrawn(paintScene({ documents, scale: 0.3 }))).toEqual(['claims', 'finance']);
    expect(titlesDrawn(paintScene({ documents, scale: 1 })).sort()).toEqual(['claims', 'finance', 'lead']);
  });

  it('draws one of two relation names whose boxes would overlap, and none over the selected title', () => {
    // d's name sits clear of d's disc but across the selected title under a.
    const recorder = paintScene({
      selectedSlug: 'a',
      documents: [doc('a', 0, 0, { degree: 3 }), doc('b', 0, 150), doc('c', 8, 150), doc('d', 0, 53)],
      links: [
        { from: 'a', to: 'b', says: 'first_name', bases: ['seen'], differs: false },
        { from: 'c', to: 'a', says: 'second_name', bases: ['seen'], differs: false },
        { from: 'a', to: 'd', says: 'covers_title', bases: ['seen'], differs: false },
      ],
    });
    const drawn = titlesDrawn(recorder);
    expect(drawn).toContain('a');
    expect(drawn).toContain('first_name');
    expect(drawn).not.toContain('second_name');
    expect(drawn).not.toContain('covers_title');
  });
});
