import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { FieldRead } from '@/shared/lib/work-status/tauri-work-status-field';

import { dotUnder, homeOf, nearestDot, openGeometry, plateNames, pointOf } from './field-geometry';
import { dotAt, readOfTwoFolders, twoFolders } from './field.fixture';

describe('openGeometry', () => {
  it('reads each dot in px and the folder it stands in', () => {
    const field = twoFolders();
    expect(pointOf(field, dotAt(2, 3))).toEqual({ x: 36, y: 54 });
    expect(homeOf(field, dotAt(2, 3, 1))).toMatchObject({ x: 300, w: 300 });
  });

  it('stands every dot of the sample Rust answers inside its folder, and leaves the hole out', () => {
    const sample = 'src-tauri/crates/work-screen/src/work_status/contract_samples/field.json';
    const read = JSON.parse(readFileSync(path.join(process.cwd(), sample), 'utf8')) as FieldRead;
    const field = openGeometry(read);
    const holes = [...field.x.keys()].filter((dot) => Number.isNaN(field.x[dot]));
    expect(holes).toEqual([6]);
    expect(field.x).toHaveLength(read.files + holes.length);
    for (const plate of read.folders) {
      for (let dot = plate.firstDot; dot < plate.firstDot + plate.dots; dot += 1) {
        if (holes.includes(dot)) continue;
        const { x, y } = pointOf(field, dot);
        expect(x > plate.x && x < plate.x + plate.w && y > plate.y && y < plate.y + plate.h, `dot ${dot}`).toBe(true);
      }
    }
  });

  it('gives every dot one radius, the one its closest neighbours leave room for', () => {
    const read = readOfTwoFolders();
    const grids = [{ firstDot: 0, dots: 600, pitch: 40 }, { firstDot: 600, dots: 600, pitch: 5 }];
    expect(openGeometry({ ...read, leaves: grids }).dotRadius).toBeCloseTo(1.1);
    expect(openGeometry({ ...read, leaves: grids.slice(0, 1) }).dotRadius).toBe(1.8);
  });
});

describe('the dot under the pointer', () => {
  it('finds none in place of a hole, nor between two grids', () => {
    const field = twoFolders({ hole: dotAt(5, 5) });
    const at = pointOf(twoFolders(), dotAt(5, 5));
    expect(dotUnder(twoFolders(), at)).toBe(dotAt(5, 5));
    expect(dotUnder(field, at)).toBeNull();
    expect(dotUnder(field, { x: 290, y: 100 })).toBeNull();
  });

  it('reaches a light a few px away and no further', () => {
    const field = twoFolders();
    const { x, y } = pointOf(field, dotAt(5, 5));
    expect(nearestDot(field, [dotAt(5, 5), dotAt(20, 5)], { x: x + 11, y }, 12)).toBe(dotAt(5, 5));
    expect(nearestDot(field, [dotAt(5, 5)], { x: x + 13, y }, 12)).toBeNull();
  });
});

describe('plateNames', () => {
  it('says the pooled plate only where it has room, and nothing on a plate Rust left unnamed', () => {
    const field = twoFolders();
    const plates = [{ ...field.plates[0]!, name: '' }, { ...field.plates[1]!, kind: 'other' as const, name: '' }, { ...field.plates[1]!, kind: 'other' as const, name: '', h: 40 }];
    expect(plateNames({ ...field, plates }, 'others').map(({ name }) => name)).toEqual(['others']);
  });
});
