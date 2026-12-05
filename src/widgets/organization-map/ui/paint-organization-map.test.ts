import { afterEach, describe, expect, it, vi } from 'vitest';

import { fitTarget } from '../model/map-camera';
import type { OrganizationMapDocument, OrganizationMapLink } from '../model/organization-map-input';
import denseFolder from './most-documents-without-a-unit.map.json';
import { BETWEEN_GROUP_LINES_AT_REST_MAX, DIFFERS_SIGN, paintOrganizationMap, type MapCaption, type OrganizationMapFrameReport } from './paint-organization-map';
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
  context.createRadialGradient = () => ({ addColorStop() {} });
  for (const name of ['setTransform', 'clearRect', 'beginPath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'ellipse', 'arc', 'arcTo', 'closePath', 'roundRect', 'fillRect', 'save', 'restore', 'translate', 'scale']) {
    context[name] = () => {};
  }
  return { context: context as unknown as CanvasRenderingContext2D, strokes, fills, texts };
}

const INK = {
  nodeFill: 'fill', nodeRing: 'ring', glyph: 'glyph', title: 'title', titleHub: 'title-hub', titleAnchor: 'title-anchor', titleStrong: 'title-strong', link: 'link', linkFaint: 'link-faint', linkLit: 'link-lit',
  stub: 'stub', ground: 'ground', selectedRing: 'selected', focusRing: 'focus', differs: 'differs', pastDue: 'past-due',
};
const TOKENS = {
  ink: INK, radius: 9, stepRatio: 1.26, dotBelowPx: 5, pickMinPx: 6, titlePx: 11, titleGapPx: 4, linkLabelPx: 10, recedeAlpha: 0.16,
  stubLength: 9, stubRing: 2.6, fontFamily: 'sans-serif', hubRadiusTop: 28, hubRadiusChild: 22, titleMinPx: 8, lineClear: 4,
  pools: ['pool'], poolFlats: ['flat'], poolAlpha: 0.13, poolSolid: false,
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
  familyOf?: (slug: string) => string | null;
  captions?: Map<string, MapCaption>;
}) {
  const recorder = recordingContext();
  paintOrganizationMap({
    ctx: recorder.context, viewport: { width: 800, height: 600 }, dpr: 1, view: { x: 0, y: 0, scale: scene.scale ?? 1 },
    documents: scene.documents, links: scene.links ?? [],
    positionOf: (slug) => scene.documents.find((document) => document.slug === slug) ?? null,
    emphasisOf: () => 1, selectedSlug: scene.selectedSlug ?? null, hoveredSlug: null, keyboardSlug: null, stubAngleOf: () => 0,
    tokens: TOKENS, relationLabel: (says) => says, typeLabel: (type) => type, pointer: scene.pointer ?? null, report: scene.report,
    familyOf: scene.familyOf, captions: scene.captions,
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
  const lines = recorder.strokes.filter((stroke) => ['link', 'link-faint', 'link-lit', 'differs'].includes(stroke.ink));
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

describe('lines inside a family and between two', () => {
  it('draws a line inside one family in the line ink at rest and one between two families faint', () => {
    const family: Record<string, string> = { a: 'claims', b: 'claims', c: 'finance' };
    const recorder = paintScene({
      documents: [doc('a', -100), doc('b', 100), doc('c', 0, 200)],
      links: [{ from: 'a', to: 'b', says: 'in', bases: ['seen'], differs: false }, { from: 'a', to: 'c', says: 'uses', bases: ['said'], differs: false }],
      familyOf: (slug) => family[slug],
    });
    expect(recorder.strokes.filter((stroke) => stroke.ink.startsWith('link')).map((stroke) => stroke.ink).sort()).toEqual(['link', 'link-faint']);
  });
});

describe('lines between groups in a folder with many of them', () => {
  /**
   * A unit `u` with its member `m` in group `one`, and `count` documents of group `two` in a row,
   * each linked from `m`; then one line inside group `one` and one between the groups whose
   * accounts differ, from `u`. Returns the lines the frame drew, by their ends.
   */
  const drawnLines = (count: number, selectedSlug: string | null = null) => {
    const documents = [doc('u', 0, 0, { type: 'unit', group: 'one' }), doc('m', 0, -40, { home: 'u', group: 'one' }), doc('x', 40, 0, { group: 'two' })];
    for (let index = 0; index < count; index += 1) documents.push(doc(`q${index}`, 20 * index, 200, { group: 'two' }));
    const link = (from: string, to: string, differs = false): OrganizationMapLink => ({ from, to, says: 'uses', bases: ['said'], differs });
    const links = [link('m', 'u'), link('u', 'x', true), ...documents.filter((entry) => entry.slug.startsWith('q')).map((entry) => link('m', entry.slug))];
    const report: OrganizationMapFrameReport = { documents: [], links: [], titles: [], labels: [] };
    paintScene({ documents, links, selectedSlug, report, scale: 0.2 });
    return report.links.map((line) => `${line.from}-${line.to}`);
  };

  it('draws every line at rest while the folder has at most the limit between groups', () => {
    // The limit counts the line whose accounts differ too.
    const lines = drawnLines(BETWEEN_GROUP_LINES_AT_REST_MAX - 1);
    expect(lines).toHaveLength(BETWEEN_GROUP_LINES_AT_REST_MAX + 1);
  });

  it('rests the lines between groups beyond the limit, keeping the lines inside a group and the one whose accounts differ', () => {
    expect(drawnLines(BETWEEN_GROUP_LINES_AT_REST_MAX).sort()).toEqual(['m-u', 'u-x']);
  });

  it('draws the pressed document’s lines between groups, and a pressed unit’s documents’ lines', () => {
    expect(drawnLines(BETWEEN_GROUP_LINES_AT_REST_MAX, 'q3').sort()).toEqual(['m-q3', 'm-u', 'u-x']);
    expect(drawnLines(BETWEEN_GROUP_LINES_AT_REST_MAX, 'u')).toHaveLength(BETWEEN_GROUP_LINES_AT_REST_MAX + 2);
  });
});

describe('names at rest: the units, then the seats', () => {
  type Box = { left: number; top: number; right: number; bottom: number };
  const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const titledAt = (scene: Parameters<typeof paintScene>[0]) => {
    const report: OrganizationMapFrameReport = { documents: [], links: [], titles: [], labels: [] };
    paintScene({ ...scene, report });
    return new Map(report.titles.map((title) => [title.slug, title]));
  };

  /**
   * The folder mostly without units as the layout places it (written by the map-layout crate's
   * test), fitted as the Map fits it in a window `width` by `height`: the rail, the floating list
   * on the left and the key along the bottom cover the canvas's edges.
   */
  const denseAtRest = (width: number, height: number) => {
    const degree = new Map<string, number>();
    for (const link of denseFolder.links) for (const end of [link.from, link.to]) degree.set(end, (degree.get(end) ?? 0) + 1);
    const documents: OrganizationMapDocument[] = denseFolder.documents.map((entry) => ({
      slug: entry.slug, type: entry.type as OrganizationMapDocument['type'], title: 'n'.repeat(entry.titleChars), x: entry.x, y: entry.y,
      home: entry.home, notKnown: [], pastDue: false, degree: degree.get(entry.slug) ?? 0, titleSide: entry.titleSide as OrganizationMapDocument['titleSide'], group: entry.group,
      unit: entry.type === 'unit' ? { parent: entry.parent, subtree: { unit: 0, role: 0, system: 0, work: 0, decision: 0, commitment: 0, goal: 0 }, differs: 0, notKnown: 0, pastDue: 0 } : undefined,
    }));
    const links: OrganizationMapLink[] = denseFolder.links.map((link) => ({ ...link, says: 'uses', bases: ['said'], differs: false }));
    const viewport = { width: width - 64, height };
    const target = fitTarget(denseFolder.extent, viewport, 56, 3, { left: 300, top: 0, right: 0, bottom: 56 });
    const recorder = recordingContext();
    const report: OrganizationMapFrameReport = { documents: [], links: [], titles: [], labels: [] };
    paintOrganizationMap({
      ctx: recorder.context, viewport, dpr: 1, view: { x: target.tx, y: target.ty, scale: target.tscale },
      documents, links, positionOf: (slug) => documents.find((document) => document.slug === slug) ?? null,
      emphasisOf: () => 1, selectedSlug: null, hoveredSlug: null, keyboardSlug: null, stubAngleOf: () => 0,
      tokens: TOKENS, relationLabel: (says) => says, typeLabel: (type) => type, report,
    });
    return { documents, scale: target.tscale, titles: report.titles };
  };

  it.each([[1440, 900], [1920, 1080]])('names every unit and some seats of the folder mostly without units at its fit in a %i window, no name on another', (width, height) => {
    const { documents, scale, titles } = denseAtRest(width, height);
    // The premise: a document's own title is under the least legible size here.
    expect(11 * scale).toBeLessThan(8);
    const named = new Set(titles.map((title) => title.slug));
    expect(documents.filter((document) => document.type === 'unit' && !named.has(document.slug)).map((document) => document.slug)).toEqual([]);
    const seatNames = titles.filter((title) => documents.some((document) => document.slug === title.slug && document.type !== 'unit'));
    expect(seatNames.length).toBeGreaterThan(0);
    for (const title of seatNames) expect(title.bottom - title.top).toBeGreaterThanOrEqual(TOKENS.titleMinPx * (16 / 11) - 1e-9);
    for (const [index, a] of titles.entries()) for (const b of titles.slice(index + 1)) expect(overlaps(a, b), `${a.slug} on ${b.slug}`).toBe(false);
  });

  it('names a seat with members at a zoom too far for its members’ titles', () => {
    const titles = titledAt({
      scale: 0.3,
      documents: [doc('seat', 0, 0, { group: 'seat', titleSide: 'below' }), doc('member', 100, -100, { group: 'seat', titleSide: 'right' }), doc('alone', -300, 0, { titleSide: 'right' })],
    });
    expect([...titles.keys()]).toEqual(['seat']);
    // At the least legible size, the floor the units' names keep, not at its world size of 3.3 px.
    const box = titles.get('seat')!;
    expect(box.bottom - box.top).toBeGreaterThanOrEqual(TOKENS.titleMinPx * (16 / 11) - 1e-9);
  });

  it('skips a seat whose name at the least legible size would cover a unit’s name, and names it once there is room', () => {
    // At 0.3 a unit's name is drawn 8 px tall just under its mark; the seat sits left of it, its name running right across.
    const k = 0.3;
    const scene = (unitAt: number) => ({
      scale: k,
      documents: [
        doc('unit', unitAt / k, 0, { type: 'unit', title: 'Unit name here', group: 'unit', titleSide: 'below' }),
        doc('seat', -40 / k, 17 / k, { title: 'A seat with a long name', group: 'seat', titleSide: 'right' }),
        doc('member', -40 / k, -60 / k, { group: 'seat', titleSide: 'right' }),
      ],
    });
    const covered = titledAt(scene(0));
    expect(covered.has('unit')).toBe(true);
    expect(covered.has('seat')).toBe(false);
    const apart = titledAt(scene(300));
    expect(apart.has('unit')).toBe(true);
    expect(apart.has('seat')).toBe(true);
  });
});

describe('words on the organization map', () => {
  const titlesDrawn = (recorder: ReturnType<typeof recordingContext>) => recorder.texts.map((entry) => entry.text);
  // The camera centres world 0, 0 at canvas 400, 300.
  const X = 400;
  const Y = 300;
  const titlesOf = (scene: Parameters<typeof paintScene>[0]) => {
    const report: OrganizationMapFrameReport = { documents: [], links: [], titles: [], labels: [] };
    const recorder = paintScene({ ...scene, report });
    return { boxes: new Map(report.titles.map((title) => [title.slug, title])), report, texts: titlesDrawn(recorder) };
  };

  it('draws a title in the room the layout kept on its side, five out from its mark and on its line', () => {
    const { boxes } = titlesOf({ documents: [doc('l', 0, 0, { titleSide: 'left' }), doc('r', 0, 200, { titleSide: 'right' })] });
    const reach = 9 * 1.15 + 2;
    expect(boxes.get('l')!.right).toBeCloseTo(X - reach - 5);
    expect((boxes.get('l')!.top + boxes.get('l')!.bottom) / 2).toBeCloseTo(Y);
    expect(boxes.get('r')!.left).toBeCloseTo(X + reach + 5);
  });

  it('draws a title at its world size under the zoom, and leaves a document unnamed below the least legible size while a unit keeps its name', () => {
    const documents = [doc('claims', -300, 0, { type: 'unit' }), doc('lead', 0)];
    const near = titlesOf({ documents, scale: 1 });
    expect(near.texts.sort()).toEqual(['claims', 'lead']);
    // At 0.6 a title is 6.6 px tall, under the least legible 8.
    expect(titlesOf({ documents, scale: 0.6 }).texts).toEqual(['claims']);
  });

  it('moves the pressed document’s title clear of its own lit lines, and names each lit line on its curve touching no title', () => {
    const { boxes, report } = titlesOf({
      selectedSlug: 'a',
      documents: [doc('a', 0, 0, { degree: 1, titleSide: 'right' }), doc('b', 300, 0, { titleSide: 'right' })],
      links: [{ from: 'a', to: 'b', says: 'reports_to', bases: ['seen'], differs: false }],
    });
    const title = boxes.get('a')!;
    expect(title.right).toBeLessThan(X);
    expect(report.labels).toHaveLength(1);
    const label = report.labels[0];
    for (const box of report.titles) expect(label.right <= box.left || label.left >= box.right || label.bottom <= box.top || label.top >= box.bottom).toBe(true);
    expect((label.top + label.bottom) / 2).toBeCloseTo(Y, 0);
  });

  it('lets a receded title give way to what is lit', () => {
    const scene = (selected: string | null) =>
      titlesOf({
        selectedSlug: selected,
        documents: [doc('a', 0, 0, { degree: 1, titleSide: 'right' }), doc('b', 300, 0), doc('z', 150, 0, { titleSide: 'left', title: 'zzzzzzzz' })],
        links: [{ from: 'a', to: 'b', says: 'reports_to', bases: ['seen'], differs: false }],
      });
    expect(scene(null).texts).toContain('zzzzzzzz');
    expect(scene('a').report.documents.find((entry) => entry.slug === 'z')!.titled).toBe(false);
  });

  it('captions a unit with its counts by type and its signals, and with the total when the counts do not fit', () => {
    const unit = doc('team', 0, 0, { type: 'unit', title: 'Team' });
    const caption = (counts: string) => new Map([['team', { counts, total: '9 documents', signals: [{ kind: 'pastDue' as const, text: 'Past due 1' }] }]]);
    const fits = titlesOf({ documents: [unit], captions: caption('Role 2') });
    expect(fits.texts).toEqual(['Team', 'Role 2', 'Past due 1']);
    const wide = titlesOf({ documents: [unit], captions: caption('Role 2 · Work 1 · System 3') });
    expect(wide.texts).toEqual(['Team', '9 documents', 'Past due 1']);
  });

  it('draws a unit’s name in the anchor ink, a busy document’s in the hub ink and the rest quiet', () => {
    const recorder = paintScene({ documents: [doc('team', -200, 0, { type: 'unit', degree: 1 }), doc('busy', 0, 0, { type: 'work', degree: 9 }), doc('quiet', 200, 0, { type: 'goal', degree: 2 })] });
    expect(Object.fromEntries(recorder.texts.map((entry) => [entry.text, entry.ink]))).toEqual({ team: 'title-anchor', busy: 'title-hub', quiet: 'title' });
  });
});
