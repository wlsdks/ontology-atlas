import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * `src/app/fonts.css` must carry, for every upstream dynamic subset that holds a
 * character of the Latin range, one face limited to exactly that intersection; together they
 * must cover every Latin-range character Pretendard has, or a Latin page would reach for the
 * whole font, and no face may reach outside the range, or it would draw a Hangul or kana glyph
 * the page expects from another family.
 */

const ROOT = process.cwd();
const LATIN = 'U+0000-024F, U+2010-2017, U+2019, U+2020-2025, U+2027-206F, U+2070-2BFF';
const UPSTREAM = path.join(ROOT, 'node_modules/pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css');
const FONT_RULES = path.join(ROOT, 'src/app/fonts.css');

type Range = [number, number];

function parseRanges(value: string): Range[] {
  return value.split(',').map((part) => {
    const [from, to] = part.trim().slice(2).split('-');
    return [parseInt(from!, 16), parseInt(to ?? from!, 16)];
  });
}

function intersect(a: Range[], b: Range[]): Range[] {
  return a.flatMap(([x1, y1]) => b.flatMap(([x2, y2]): Range[] => {
    const lo = Math.max(x1, x2);
    const hi = Math.min(y1, y2);
    return lo <= hi ? [[lo, hi]] : [];
  })).sort((p, q) => p[0] - q[0]);
}

function codepoints(ranges: Range[]): Set<number> {
  const out = new Set<number>();
  for (const [from, to] of ranges) for (let c = from; c <= to; c += 1) out.add(c);
  return out;
}

const upstream = [...readFileSync(UPSTREAM, 'utf8').matchAll(
  /src: url\(\.\/woff2-dynamic-subset\/(PretendardVariable\.subset\.\d+\.woff2)\)[^;]*;\s*unicode-range: ([^;]+);/g,
)].map(([, file, range]) => ({ file: file!, ranges: parseRanges(range!) }));

const declared = [...readFileSync(FONT_RULES, 'utf8').matchAll(
  /font-family: 'Pretendard Latin';[^}]*?woff2-dynamic-subset\/(PretendardVariable\.subset\.\d+\.woff2)\)[^}]*?unicode-range: ([^;]+);/g,
)].map(([, file, range]) => ({ file: file!, ranges: parseRanges(range!) }));

describe('Pretendard Latin subsets', () => {
  const latin = parseRanges(LATIN);

  it('probe: the upstream stylesheet and the font rules both parse', () => {
    expect(upstream.length).toBeGreaterThan(80);
    expect(declared.length).toBeGreaterThan(10);
  });

  it('declares one face per upstream subset that holds a Latin-range character, limited to it', () => {
    const expected = upstream
      .map(({ file, ranges }) => ({ file, ranges: intersect(ranges, latin) }))
      .filter(({ ranges }) => ranges.length > 0)
      .sort((a, b) => a.file.localeCompare(b.file));
    const actual = [...declared].sort((a, b) => a.file.localeCompare(b.file));
    expect(actual.map((face) => face.file)).toEqual(expected.map((face) => face.file));
    for (const [index, face] of actual.entries()) {
      expect([...codepoints(face.ranges)].sort(), face.file).toEqual([...codepoints(expected[index]!.ranges)].sort());
    }
  });

  it('the faces cover every Latin-range character Pretendard has and nothing outside the range', () => {
    const latinPoints = codepoints(latin);
    const fontPoints = codepoints(upstream.flatMap(({ ranges }) => ranges));
    const covered = codepoints(declared.flatMap(({ ranges }) => ranges));
    expect([...covered].filter((c) => !latinPoints.has(c))).toEqual([]);
    expect([...fontPoints].filter((c) => latinPoints.has(c) && !covered.has(c))).toEqual([]);
  });
});

describe('Pretendard beyond the Latin range', () => {
  const stylesheet = readFileSync(UPSTREAM, 'utf8');
  const families = new Set([...stylesheet.matchAll(/font-family: '([^']+)'/g)].map(([, family]) => family));
  const rules = readFileSync(FONT_RULES, 'utf8');

  it('loads every upstream subset as one family, from the stylesheet the entry imports', () => {
    expect(readFileSync(path.join(ROOT, 'src/app/main.tsx'), 'utf8')).toContain(
      "import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';",
    );
    expect([...families]).toHaveLength(1);
    expect(upstream).toHaveLength([...stylesheet.matchAll(/@font-face/g)].length);
    expect(rules).toContain(`--font-pretendard: '${[...families][0]}';`);
  });

  it('never ships the whole file beside its own parts', () => {
    expect(rules).not.toMatch(/url\([^)]*PretendardVariable\.woff2\)/);
  });

  // The letters were taken from this version of the package; a newer one may hold others.
  it('takes the rare letters from the installed Pretendard, and none a subset already has', () => {
    const { version } = JSON.parse(readFileSync(path.join(ROOT, 'node_modules/pretendard/package.json'), 'utf8')) as { version: string };
    expect(version, 'run scripts/design/build-rare-letters-font.py, then name the new version here').toBe('1.3.9');
    const rare = /font-family: 'Atlas Rare Letters';[^}]*?unicode-range: ([^;]+);/.exec(rules);
    const points = codepoints(parseRanges(rare?.[1] ?? 'U+0'));
    const inSubsets = codepoints(upstream.flatMap(({ ranges }) => ranges));
    expect(points.size).toBeGreaterThan(2000);
    expect([...points].filter((point) => inSubsets.has(point))).toEqual([]);
    for (const letter of 'áñöüčłőşžÅÉ') if (!inSubsets.has(letter.codePointAt(0)!)) expect(points, letter).toContain(letter.codePointAt(0)!);
  });
});
