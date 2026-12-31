import { describe, expect, it } from 'vitest';

import type { PartPlace, ScopeLine } from '@/shared/contract/tickets';

import { GUTTER, PICTURE, placePicture, wireOf, type PlacedBox, type PlacedPicture } from './picture-places';

const concept = (slug: string): PartPlace => ({ kind: 'concept', concept: slug });
const folder = (path: string): PartPlace => ({ kind: 'folder', folder: path });
const line = (from: PartPlace, to: PartPlace): ScopeLine => ({ from, to, changed: 7, of: 8, work: { kind: 'none' } });

const boxesOf = ({ scopes, changed, weaker }: PlacedPicture): PlacedBox[][] => [[...scopes, ...(weaker?.scope ? [weaker.scope] : [])], [...changed, ...(weaker?.changed ? [weaker.changed] : [])]];
/** Which boxes of one column lie over another or past the picture's end. */
function wrongIn(picture: PlacedPicture): string[] {
  return boxesOf(picture).flatMap((column) => column.toSorted((one, other) => one.y - other.y).flatMap((box, at, all) => {
    const foot = box.y + box.height;
    const next = all[at + 1];
    return [...(next && foot >= next.y ? [`${JSON.stringify(box.place)} meets ${JSON.stringify(next.place)}`] : []), ...(foot + PICTURE.padBottom > picture.height ? [`${JSON.stringify(box.place)} ends under the picture`] : [])];
  }));
}

/** From the same seed the same numbers. */
function numbersFrom(seed: number) {
  let state = seed;
  return (below: number) => {
    // Exact in 32 bits: a plain product loses digits, and the numbers soon repeat.
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

describe('the places of the picture', () => {
  const real = [
    line(concept('starting'), folder('src/views/first-run')),
    line(folder('src/views/menu-bar'), folder('src-tauri/src/app_shell/tray')),
    line(concept('map'), concept('force-layout')),
    line(folder('src/views/menu-bar'), folder('scripts/walk')),
    line(concept('mcp'), folder('mcp/src')),
  ];

  it('stand where they were drawn, scope after scope and what changed beside its line', () => {
    const { scopes, changed, lines, height } = placePicture(real, { hasWeaker: true });
    expect(scopes.map(({ y, height: tall }) => [y, tall])).toEqual([[44, 48], [100, 68], [176, 48], [232, 48]]);
    expect(changed.map(({ y, height: tall }) => [y, tall])).toEqual([[62, 32], [118, 32], [156, 32], [194, 32], [250, 32]]);
    expect(lines.map(({ y1, y2 }) => [y1, y2])).toEqual([[78, 78], [134, 134], [210, 210], [154, 172], [266, 266]]);
    expect(height).toBe(334);
  });

  it('are 110 high for one line, and 370 for five scopes', () => {
    expect(placePicture([line(concept('a'), concept('b'))], { hasWeaker: false }).height).toBe(110);
    expect(placePicture(['a', 'b', 'c', 'd', 'e'].map((from) => line(concept(from), concept(`${from}-to`))), { hasWeaker: true }).height).toBe(370);
  });

  it('put the ends of several lines into one box 12 apart, in the order they leave', () => {
    const { changed, lines } = placePicture([line(concept('a'), concept('x')), line(concept('b'), concept('x')), line(concept('a'), concept('x-too'))], { hasWeaker: false });
    const [first, second] = [lines[0]!.y2, lines[1]!.y2];
    expect(second - first).toBe(PICTURE.entry);
    expect(changed.find(({ lines: into }) => into.length === 2)!.height).toBe(32);
  });

  it('tell a concept from a folder of the same name', () => {
    expect(placePicture([line(concept('src'), concept('a')), line(folder('src'), concept('b'))], { hasWeaker: false }).scopes).toHaveLength(2);
  });

  it.each([
    ['two new boxes under the rest', line(concept('new'), folder('else')), { scope: true, changed: true }],
    ['a box that stands already at the left', line(concept('map'), folder('else')), { scope: false, changed: true }],
    ['a box that stands already at the right', line(concept('new'), folder('mcp/src')), { scope: true, changed: false }],
  ])('give a weaker line %s, and move nothing for it', (_, opened, seats) => {
    const rest = placePicture(real, { hasWeaker: true });
    const picture = placePicture(real, { opened, hasWeaker: true });
    expect({ ...picture, weaker: null }).toEqual(rest);
    expect({ scope: picture.weaker!.scope !== null, changed: picture.weaker!.changed !== null }).toEqual(seats);
    expect(wrongIn(picture)).toEqual([]);
  });

  it('never lie over each other, whatever up to five lines and a weaker one join, and are the same each time', () => {
    const below = numbersFrom(20_261_231);
    const place = (): PartPlace => (below(2) === 0 ? concept(`c${below(5)}`) : folder(`f${below(5)}`));
    for (let round = 0; round < 1_000; round += 1) {
      const lines = Array.from({ length: 1 + below(5) }, () => line(place(), place()));
      const picture = placePicture(lines, { opened: line(place(), place()), hasWeaker: true });
      expect(wrongIn(picture), JSON.stringify(lines)).toEqual([]);
      expect(placePicture(structuredClone(lines), { opened: null, hasWeaker: true })).toEqual({ ...picture, weaker: null });
      for (const { y1, y2 } of picture.lines) expect(Number.isInteger(y1) && Number.isFinite(y2)).toBe(true);
    }
  });
});

it('leaves room for the number of a line, and none on a weaker one', () => {
  expect(wireOf({ y1: 78, y2: 90 }, GUTTER.narrow, true)).toBe('M0 78H10M30 78H34C58.5 78 58.5 90 83 90');
  expect(wireOf({ y1: 78, y2: 90 }, GUTTER.narrow, false)).toBe('M0 78H34C58.5 78 58.5 90 83 90');
});
