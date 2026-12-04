import { describe, expect, it } from 'vitest';

import type { OrganizationMapDocument, OrganizationMapLink } from '../model/organization-map-input';
import { DIFFERS_SIGN, paintOrganizationMap } from './paint-organization-map';
import type { OrganizationMapTokens } from './read-organization-map-tokens';

type Stroke = { dash: number[]; ink: string };

/** A 2D context that records each line it strokes (its dash and ink) and each text it fills. */
function recordingContext() {
  const strokes: Stroke[] = [];
  const texts: Array<{ text: string; ink: string }> = [];
  let dash: number[] = [];
  const context = {
    strokeStyle: '', fillStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', font: '', textAlign: 'left', textBaseline: 'top',
    globalAlpha: 1, globalCompositeOperation: 'source-over',
    setLineDash(next: number[]) { dash = next; },
    stroke() { strokes.push({ dash, ink: context.strokeStyle }); },
    fillText(text: string) { texts.push({ text, ink: context.fillStyle }); },
    measureText: (text: string) => ({ width: text.length * 6 }),
  } as Record<string, unknown> & { strokeStyle: string; fillStyle: string };
  for (const name of ['setTransform', 'clearRect', 'beginPath', 'moveTo', 'lineTo', 'arc', 'roundRect', 'fill', 'fillRect', 'save', 'restore', 'translate', 'scale']) {
    context[name] = () => {};
  }
  return { context: context as unknown as CanvasRenderingContext2D, strokes, texts };
}

const INK = {
  nodeFill: 'fill', nodeRing: 'ring', glyph: 'glyph', title: 'title', titleStrong: 'title-strong', link: 'link', linkLit: 'link-lit',
  stub: 'stub', ground: 'ground', selectedRing: 'selected', focusRing: 'focus', differs: 'differs', pastDue: 'past-due',
};
const TOKENS = {
  ink: INK, radius: 9, radiusGain: 1.6, dotBelowPx: 7, pickMinPx: 6, titlePx: 11, titleGapPx: 4, linkLabelPx: 10, recedeAlpha: 0.16,
  stubLength: 9, stubRing: 2.6, fontFamily: 'sans-serif',
} as unknown as OrganizationMapTokens;

const doc = (slug: string, x: number): OrganizationMapDocument => ({
  slug, type: 'role', title: slug, x, y: 0, home: null, notKnown: [], pastDue: false, degree: 1,
});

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
