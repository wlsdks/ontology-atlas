import { readFileSync } from 'node:fs';
import path from 'node:path';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { readGlobalCss } from '../../../scripts/lib/design/global-css.mjs';
import {
  HARNESS_MARK_SHAPES,
  HarnessMark,
  type HarnessMarkShape,
} from '../../../src/widgets/harness-setup/ui/checks-path/HarnessMark';

/**
 * Harness › Checks marks (docs/specs/2026-12-14-harness-checks-path.md, criterion 11): every mark is
 * drawn at the one `--harness-mark-size` step, the four shapes differ by drawing (fill, stroke, dash)
 * and never by hue, and the token is declared once.
 */

const ROOT = process.cwd();
const TOKEN = '--harness-mark-size';
const SOURCE = readFileSync(
  path.join(ROOT, 'src/widgets/harness-setup/ui/checks-path/HarnessMark.tsx'),
  'utf8',
);

function render(shape: HarnessMarkShape, label?: string): string {
  return renderToStaticMarkup(createElement(HarnessMark, { shape, label }));
}

/** Every element after the root `<svg>`: its tag and attributes. */
function inkElements(markup: string): Array<{ tag: string; attrs: Record<string, string> }> {
  const out: Array<{ tag: string; attrs: Record<string, string> }> = [];
  for (const m of markup.matchAll(/<(circle|path|rect|ellipse|line|polyline|polygon)\b([^>]*)\/?>/g)) {
    const attrs: Record<string, string> = {};
    for (const a of m[2]!.matchAll(/([a-z-]+)="([^"]*)"/g)) attrs[a[1]!] = a[2]!;
    out.push({ tag: m[1]!, attrs });
  }
  return out;
}

/** What the eye tells apart: filled area, stroked outline, dashed outline, per element. */
function signature(markup: string): string {
  return inkElements(markup)
    .map(({ tag, attrs }) => {
      const filled = attrs.fill !== undefined && attrs.fill !== 'none';
      const stroked = attrs.stroke !== undefined && attrs.stroke !== 'none';
      const dashed = attrs['stroke-dasharray'] !== undefined;
      return `${tag}:${filled ? 'fill' : '-'}:${stroked ? 'stroke' : '-'}:${dashed ? 'dash' : '-'}`;
    })
    .sort()
    .join('|');
}

describe('Harness mark size and shapes', () => {
  it('lists the four shapes the Checks path draws', () => {
    expect([...HARNESS_MARK_SHAPES]).toEqual(['filled', 'half', 'ring', 'dashed']);
  });

  it('declares the size token once, as 12px', () => {
    const declarations = [...readGlobalCss().matchAll(/--harness-mark-size\s*:\s*([^;]+);/g)].map((m) =>
      m[1]!.trim(),
    );
    expect(declarations).toEqual(['12px']);
  });

  it.each(HARNESS_MARK_SHAPES)('draws %s at the token size on a 12-unit grid', (shape) => {
    const markup = render(shape);
    expect(markup).toMatch(/^<svg\b/);
    expect(markup).toContain(`size-[var(${TOKEN})]`);
    expect(markup).toContain('viewBox="0 0 12 12"');
    expect(markup, 'a fixed width or height would bypass the token').not.toMatch(/\s(width|height)="/);
    expect(markup).toContain(`data-harness-mark-shape="${shape}"`);
  });

  it('tells the four shapes apart by drawing alone', () => {
    const signatures = HARNESS_MARK_SHAPES.map((shape) => signature(render(shape)));
    expect(new Set(signatures).size, signatures.join('\n')).toBe(HARNESS_MARK_SHAPES.length);
    expect(signature(render('filled'))).toBe('circle:fill:stroke:-');
    expect(signature(render('ring'))).toBe('circle:-:stroke:-');
    expect(signature(render('dashed'))).toBe('circle:-:stroke:dash');
    expect(signature(render('half'))).toBe('circle:-:stroke:-|path:fill:-:-');
  });

  it('inks every shape in the surrounding text colour, never a hue', () => {
    for (const shape of HARNESS_MARK_SHAPES) {
      for (const { attrs } of inkElements(render(shape))) {
        for (const paint of [attrs.fill, attrs.stroke]) {
          if (paint !== undefined) expect(['currentColor', 'none']).toContain(paint);
        }
      }
    }
    expect(SOURCE, 'the mark takes its ink from the row; a colour token here would give it a hue').not.toMatch(
      /--color-|#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)\(/i,
    );
  });

  it('is decorative without a label and an image with one', () => {
    expect(render('ring')).toContain('aria-hidden="true"');
    const named = render('ring', 'Only in CI');
    expect(named).toContain('role="img"');
    expect(named).toContain('aria-label="Only in CI"');
    expect(named).not.toContain('aria-hidden');
  });

  it('probe: two marks that differ only by hue share one signature', () => {
    const ring = '<svg><circle cx="6" cy="6" r="5" fill="none" stroke="currentColor"></circle></svg>';
    const tinted = '<svg><circle cx="6" cy="6" r="5" fill="none" stroke="var(--x-hue)"></circle></svg>';
    expect(inkElements(ring)).toHaveLength(1);
    expect(signature(ring)).toBe(signature(tinted));
  });
});
