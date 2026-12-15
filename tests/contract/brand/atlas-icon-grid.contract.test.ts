import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DESTINATION_IDS, type DestinationId } from '../../../src/shared/config/destinations';
import { DESTINATION_ICON } from '../../../src/shared/config/destination-icon';
import { ATLAS_GLYPHS, type AtlasIconName } from '../../../src/shared/ui/atlas-icon/atlas-glyphs';
import { AtlasIcon } from '../../../src/shared/ui/atlas-icon/atlas-icon';
import { readGlobalCss } from '../../../scripts/lib/design/global-css.mjs';

/**
 * The plotter grid (docs/DESIGN-SYSTEM.md, "Atlas icons"): every destination has a drawing, every
 * drawing keeps its ink inside the live area, one pen width draws every line, and only the
 * designated points are filled.
 */

const ATLAS_ICON_NAMES = Object.keys(ATLAS_GLYPHS) as AtlasIconName[];
/** The square inside the 20-unit grid that a glyph's ink stays in. */
const GLYPH_LIVE_AREA = { min: 2, max: 18 } as const;
const PEN_WIDTH = 1.5;
const HALF_PEN = PEN_WIDTH / 2;
const CURVE_SAMPLES = 48;

type Point = readonly [number, number];

/** Points along an SVG path, dense enough on curves and arcs to find its extent: O(commands × samples). */
function samplePath(d: string): Point[] {
  const tokens = d.match(/[MmLlHhVvAaQqCcZz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const points: Point[] = [];
  let index = 0;
  let command = '';
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  const read = () => Number(tokens[index++]);
  while (index < tokens.length) {
    if (/[A-Za-z]/.test(tokens[index]!)) command = tokens[index++]!;
    const relative = command === command.toLowerCase();
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    switch (command.toUpperCase()) {
      case 'M':
        x = ox + read();
        y = oy + read();
        startX = x;
        startY = y;
        points.push([x, y]);
        command = relative ? 'l' : 'L';
        break;
      case 'L':
        x = ox + read();
        y = oy + read();
        points.push([x, y]);
        break;
      case 'H':
        x = (relative ? x : 0) + read();
        points.push([x, y]);
        break;
      case 'V':
        y = (relative ? y : 0) + read();
        points.push([x, y]);
        break;
      case 'Z':
        x = startX;
        y = startY;
        break;
      case 'Q': {
        const [cx, cy, ex, ey] = [ox + read(), oy + read(), ox + read(), oy + read()];
        for (let step = 1; step <= CURVE_SAMPLES; step += 1) {
          const t = step / CURVE_SAMPLES;
          const u = 1 - t;
          points.push([u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey]);
        }
        [x, y] = [ex, ey];
        break;
      }
      case 'C': {
        const [c1x, c1y, c2x, c2y, ex, ey] = [ox + read(), oy + read(), ox + read(), oy + read(), ox + read(), oy + read()];
        for (let step = 1; step <= CURVE_SAMPLES; step += 1) {
          const t = step / CURVE_SAMPLES;
          const u = 1 - t;
          points.push([
            u ** 3 * x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t ** 3 * ex,
            u ** 3 * y + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t ** 3 * ey,
          ]);
        }
        [x, y] = [ex, ey];
        break;
      }
      case 'A': {
        const [rx, ry, rotation, largeArc, sweep] = [read(), read(), read(), read(), read()];
        const [ex, ey] = [ox + read(), oy + read()];
        points.push(...sampleArc(x, y, rx, ry, rotation, largeArc === 1, sweep === 1, ex, ey));
        [x, y] = [ex, ey];
        break;
      }
      default:
        throw new Error(`unsupported path command ${command} in ${d}`);
    }
  }
  return points;
}

/** The SVG endpoint arc converted to its centre form (SVG 1.1, F.6.5) and sampled. */
function sampleArc(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  rotationDeg: number,
  largeArc: boolean,
  sweep: boolean,
  x2: number,
  y2: number,
): Point[] {
  const phi = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  const scale = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (scale > 1) {
    rx *= Math.sqrt(scale);
    ry *= Math.sqrt(scale);
  }
  const numerator = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coefficient = (largeArc === sweep ? -1 : 1) * Math.sqrt(Math.max(0, numerator / denominator));
  const cxp = (coefficient * rx * y1p) / ry;
  const cyp = (-coefficient * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const start = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let delta = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  const points: Point[] = [];
  for (let step = 1; step <= CURVE_SAMPLES; step += 1) {
    const theta = start + (delta * step) / CURVE_SAMPLES;
    const px = rx * Math.cos(theta);
    const py = ry * Math.sin(theta);
    points.push([cos * px - sin * py + cx, sin * px + cos * py + cy]);
  }
  return points;
}

/** The square the glyph's ink covers: every line widened by half the pen, every point by its radius. */
function inkExtent(name: AtlasIconName) {
  const glyph = ATLAS_GLYPHS[name];
  const extent = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const cover = (x: number, y: number, reach: number) => {
    extent.minX = Math.min(extent.minX, x - reach);
    extent.minY = Math.min(extent.minY, y - reach);
    extent.maxX = Math.max(extent.maxX, x + reach);
    extent.maxY = Math.max(extent.maxY, y + reach);
  };
  for (const stroke of glyph.strokes) for (const [x, y] of samplePath(stroke.d)) cover(x, y, HALF_PEN);
  for (const point of glyph.points) cover(point.cx, point.cy, point.r);
  return extent;
}

const ROUNDING = 1e-6;
const markup = (name: AtlasIconName) => renderToStaticMarkup(createElement(AtlasIcon, { name }));

describe('Atlas icons', () => {
  it('give every destination a drawing from the set', () => {
    const ids: DestinationId[] = [...DESTINATION_IDS, 'docs', 'mcp'];
    for (const id of ids) expect(ATLAS_ICON_NAMES, id).toContain(DESTINATION_ICON[id]);
    expect(ATLAS_ICON_NAMES).toContain('settings');
  });

  it('draw each name differently', () => {
    const drawings = ATLAS_ICON_NAMES.map((name) => markup(name).replace(/data-atlas-icon="[^"]+"/, ''));
    expect(new Set(drawings).size).toBe(ATLAS_ICON_NAMES.length);
  });

  it.each(ATLAS_ICON_NAMES)('keeps the %s ink inside the live area', (name) => {
    const extent = inkExtent(name);
    expect(extent.minX, `${name} left edge`).toBeGreaterThanOrEqual(GLYPH_LIVE_AREA.min - ROUNDING);
    expect(extent.minY, `${name} top edge`).toBeGreaterThanOrEqual(GLYPH_LIVE_AREA.min - ROUNDING);
    expect(extent.maxX, `${name} right edge`).toBeLessThanOrEqual(GLYPH_LIVE_AREA.max + ROUNDING);
    expect(extent.maxY, `${name} bottom edge`).toBeLessThanOrEqual(GLYPH_LIVE_AREA.max + ROUNDING);
  });

  it.each(ATLAS_ICON_NAMES)('draws %s with one pen and fills only its points', (name) => {
    const html = markup(name);
    const root = html.match(/^<svg[^>]*>/)![0];
    expect(root).toContain('fill="none"');
    expect(root).toContain('stroke="currentColor"');
    expect(root).toContain('stroke-linecap="round"');
    expect(root).toContain('stroke-linejoin="round"');
    expect(root).toMatch(/style="stroke-width:var\(--icon-stroke, 1\.5px\)"/);
    // No element sets its own width, so one pen draws every line.
    expect(html.slice(root.length)).not.toMatch(/stroke-width|style=/);

    const paths = html.match(/<path [^>]*>/g) ?? [];
    expect(paths).toHaveLength(ATLAS_GLYPHS[name].strokes.length);
    for (const path of paths) expect(path).not.toMatch(/fill=/);

    const fills = html.match(/fill="currentColor"/g) ?? [];
    const dots = html.match(/<circle [^>]*>/g) ?? [];
    expect(fills).toHaveLength(ATLAS_GLYPHS[name].points.length);
    expect(dots).toHaveLength(ATLAS_GLYPHS[name].points.length);
    for (const dot of dots) expect(dot).toContain('stroke="none"');
  });

  it('reads the pen width at 1.5px on the 20-unit grid', () => {
    const match = readGlobalCss().match(/^\s*--icon-stroke\s*:\s*([0-9.]+)px;/m);
    expect(Number(match?.[1])).toBe(PEN_WIDTH);
  });

  it('finds an arc that bulges past the margin between ends inside it', () => {
    const points = samplePath('M10 3a7.5 7.5 0 0 0 0 15');
    expect(points[0]![0] - HALF_PEN).toBeGreaterThanOrEqual(GLYPH_LIVE_AREA.min);
    expect(Math.min(...points.map(([x]) => x)) - HALF_PEN).toBeLessThan(GLYPH_LIVE_AREA.min);
  });
});
