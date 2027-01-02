import { describe, expect, it } from 'vitest';

import type { OrganizationMapDocument, OrganizationMapLink } from '../organization-map-input';
import { nextUnit } from './sheet-keys';
import { lightOfPress, lightOfWays, meetingUnit, unitSigns } from './sheet-light';
import { sheetLine } from './sheet-lines';
import { placeSheet, type SheetPlaces } from './sheet-places';
import { fitSheet, signWidth, type FittedSheet, type SheetNames } from './sheet-size';
import { slideSheet } from './sheet-slide';
import type { UnitSheet } from './unit-sheet';

const range = (count: number) => Array.from({ length: count }, (_, at) => at);

/** Eight divisions of four departments of five teams, packed in rows of divisions as `map-layout` answers it. */
const SHEET: UnitSheet = {
  above: ['top'],
  divisions: range(8).map((d) => ({
    id: `d${d}`,
    departments: range(4).map((p) => ({ id: `d${d}p${p}`, span: 1, teams: range(5).map((t) => ({ id: `d${d}p${p}t${t}`, depth: 0 })) })),
  })),
  loose: [],
  packings: [4, 8].map((columns) => ({
    columns,
    divisionLines: range(8).map(() => [{ departments: 4, lines: 6 }]),
    rows: range(32 / columns).map((row) => range(columns / 4).map((at) => [(row * columns) / 4 + at])),
  })),
};
const NAMES: SheetNames = { widthOf: (_slug, _weight, size) => 7 * size, signsOf: () => 1 };

const fit = (width: number, height: number): [FittedSheet, SheetPlaces] => {
  const fitted = fitSheet(SHEET, NAMES, { width, height }, 1)!;
  return [fitted, placeSheet(SHEET, fitted)];
};

describe('the sheet of a large organization', () => {
  it.each([[1660, 1000], [1440, 860], [980, 636]])('keeps every name on ground of its own in %i by %i', (width, height) => {
    const [fitted, places] = fit(width, height);
    const units = [...places.units.values()];
    expect(units).toHaveLength(8 + 32 + 160);
    expect(fitted.contentHeight).toBeLessThanOrEqual(height - fitted.step.head - fitted.step.margin);
    for (const unit of units) {
      if (unit.kind !== 'division') expect(NAMES.widthOf(unit.slug, 'team', fitted.step.nameSize) + signWidth(fitted.step)).toBeLessThanOrEqual(unit.width);
      for (const other of units) {
        if (other === unit || Math.abs(other.y - unit.y) >= fitted.linePx - 0.01) continue;
        expect(Math.min(unit.x + unit.width, other.x + other.width) - Math.max(unit.x, other.x)).toBeLessThanOrEqual(0.01);
      }
    }
  });

  it('keeps the lists beside it where the window has room, and lets them go before names are cut', () => {
    expect(fit(1660, 1000)[0].listsStand).toBe(true);
    expect(fit(980, 636)[0].listsStand).toBe(false);
  });

  it('takes smaller type before it lets the lists go from a window with room for both', () => {
    const wider: SheetNames = { widthOf: (_slug, _weight, size) => 11 * size, signsOf: () => 1 };
    const fitted = fitSheet(SHEET, wider, { width: 1660, height: 1200 }, 1)!;
    expect([fitted.listsStand, fitted.step.key]).toEqual([true, 'narrow']);
  });

  it('starts a line where a division title that moved on to stay in view stands', () => {
    const [fitted, places] = fit(980, 636);
    const still = sheetLine(places, fitted.step, 'd0', 'd7p3t4', false, false)!;
    const moved = sheetLine(places, fitted.step, 'd0', 'd7p3t4', false, false, (slug) => (slug === 'd0' ? 2 : 0))!;
    expect(moved[0].x - still[0].x).toBeCloseTo(2 * places.columnStep);
    expect(moved.at(-1)).toEqual(still.at(-1));
  });

  it('draws no line through a name, whichever two units it joins', () => {
    const [fitted, places] = fit(1660, 1000);
    const units = [...places.units.values()];
    for (const from of units.filter((_, at) => at % 7 === 0)) {
      for (const to of units.filter((_, at) => at % 5 === 0)) {
        const turns = sheetLine(places, fitted.step, from.slug, to.slug, false, false);
        if (from === to) continue;
        turns!.slice(1).forEach((turn, at) => {
          const before = turns![at];
          const [left, right] = [Math.min(before.x, turn.x), Math.max(before.x, turn.x)];
          const [top, bottom] = [Math.min(before.y, turn.y), Math.max(before.y, turn.y)];
          const crossed = units.filter((unit) => right > unit.x + 0.01 && left < unit.x + unit.width - 0.01 && bottom > unit.y - 8 && top < unit.y + 8);
          expect(crossed).toEqual([]);
        });
      }
    }
  });

  it('stands units that are part of none yet under the divisions, which keep their places', () => {
    const frame = { width: 1660, height: 1400 };
    const withNew = { ...SHEET, loose: range(10).map((at) => `new${at}`) };
    const [before, after] = [SHEET, withNew].map((sheet) => placeSheet(sheet, fitSheet(sheet, NAMES, frame, 1)!));
    expect(after.units.get('new0')!.y).toBeGreaterThan(Math.max(...[...after.units.values()].filter((unit) => !unit.slug.startsWith('new')).map((unit) => unit.y)));
    expect(after.units.get('new9')!.y).toBeLessThan(after.height);
    expect([...before.units.values()].every((unit) => after.units.get(unit.slug)!.column === unit.column)).toBe(true);
  });

  it('stands a new unit without teams under its division, and every other unit keeps its column', () => {
    const frame = { width: 1660, height: 1400 };
    const withNew: UnitSheet = {
      ...SHEET,
      divisions: SHEET.divisions.map((division, at) => (at === 3 ? { ...division, departments: [...division.departments, { id: 'new', span: 1, teams: [] }] } : division)),
      packings: SHEET.packings.map((packing) => ({ ...packing, divisionLines: packing.divisionLines.map((lines, at) => (at === 3 ? [...lines, { departments: 1, lines: 1 }] : lines)) })),
    };
    const [before, after] = [SHEET, withNew].map((sheet) => placeSheet(sheet, fitSheet(sheet, NAMES, frame, 1)!));
    expect(after.units.get('new')!.y).toBeGreaterThan(after.units.get('d3p0t4')!.y);
    expect([...before.units.values()].every((unit) => after.units.get(unit.slug)!.column === unit.column)).toBe(true);
  });

  it('walks a column by the arrows and lands on the nearest line of the next one', () => {
    const [, places] = fit(1660, 1000);
    expect(nextUnit(places, 'd0p1', 'down')).toBe('d0p1t0');
    expect(nextUnit(places, 'd0p1t2', 'right')).toBe('d0p2t2');
    expect(nextUnit(places, 'd0p0t2', 'left')).toBeNull();
    expect(nextUnit(places, nextUnit(places, 'd0p1t2', 'last')!, 'down')).toBeNull();
  });

  it('slides a narrow sheet by whole columns until what is wanted first is in view', () => {
    const [fitted, places] = fit(980, 636);
    const last = [...places.units.values()].reduce((most, unit) => (unit.column > most.column ? unit : most));
    const slide = slideSheet(places, fitted, 980, 1, [last.slug, 'd0']);
    const shift = slide.columns * places.columnStep;
    expect(last.x - shift + last.width).toBeLessThanOrEqual(slide.viewWidth);
    expect(slide.placeWidth).toBeGreaterThanOrEqual(300);
    expect(slideSheet(places, fitted, 980, 1, ['d0']).columns).toBe(0);
  });
});

const document = (slug: string, type: OrganizationMapDocument['type'], home: string | null, parent: string | null = null) =>
  ({ slug, type, title: slug, home, pastDue: slug === 'promise', unit: type === 'unit' ? { parent } : null }) as unknown as OrganizationMapDocument;
const DOCUMENTS = new Map([
  document('top', 'unit', null), document('a', 'unit', null, 'top'), document('b', 'unit', null, 'top'), document('c', 'unit', null, 'top'),
  document('a-lead', 'role', 'a'), document('b-lead', 'role', 'b'), document('c-lead', 'role', 'c'),
  document('limit', 'decision', 'a'), document('ledger', 'system', 'a'), document('claim', 'work', 'b'), document('promise', 'commitment', 'b'),
].map((each) => [each.slug, each]));
const link = (from: string, says: string, to: string, differs = false) => ({ from, says, to, bases: ['seen'], differs }) as OrganizationMapLink;
const LINKS = [link('limit', 'decided_by', 'a-lead', true), link('limit', 'decided_by', 'c-lead', true), link('claim', 'uses', 'ledger'), link('a', 'part_of', 'top')];

describe('what a press lights on the sheet', () => {
  it('reaches the units of the other documents, and says where accounts differ', () => {
    const light = lightOfPress('a', DOCUMENTS, LINKS);
    expect([...light.units]).toEqual([['a', null], ['c', 'differs'], ['b', 'work']]);
    expect(light.joins).toEqual([{ from: 'a', to: 'b', ink: 'lit' }, { from: 'a', to: 'c', ink: 'differs' }]);
  });

  it('keeps a late promise red between its two units, and the units under a pressed one in their ink', () => {
    const light = lightOfPress('b', DOCUMENTS, [...LINKS, link('promise', 'promised_to', 'c-lead')]);
    expect(light.units.get('c')).toBe('pastDue');
    expect(light.joins.at(-1)).toEqual({ from: 'b', to: 'c', ink: 'pastDue' });
    expect([...lightOfPress('top', DOCUMENTS, LINKS).under]).toEqual(['a', 'b', 'c']);
  });

  it('runs a way on past a unit over the sheet, which has no line of its own', () => {
    const hop = (from: string, to: string) => ({ from, to, differs: false });
    const light = lightOfWays(['a', 'b'], [[hop('a', 'top'), hop('top', 'b')]], DOCUMENTS, ['top']);
    expect([...light.units.keys()].sort()).toEqual(['a', 'b', 'top']);
    expect(light.joins).toEqual([{ from: 'a', to: 'b', ink: 'lit' }]);
  });

  it('names the unit two others meet in only where nothing but the chart joins them', () => {
    const [up, down] = [{ from: 'a', to: 'top', forward: true }, { from: 'top', to: 'b', forward: false }];
    expect(meetingUnit([up, down], DOCUMENTS)).toBe('top');
    expect(meetingUnit([down], DOCUMENTS)).toBe('top');
    expect(meetingUnit([{ from: 'a-lead', to: 'a', forward: true }, up, down], DOCUMENTS)).toBe('top');
    expect(meetingUnit([{ from: 'limit', to: 'c-lead', forward: true }, up], DOCUMENTS)).toBeNull();
  });

  it('marks a unit by what it holds, and one that holds only seats as not known', () => {
    const signs = unitSigns(DOCUMENTS, LINKS);
    expect(signs.get('a')).toEqual({ differs: true, pastDue: false, isUnknown: false });
    expect(signs.get('b')).toEqual({ differs: false, pastDue: true, isUnknown: false });
    expect(signs.get('c')).toEqual({ differs: false, pastDue: false, isUnknown: true });
  });
});
