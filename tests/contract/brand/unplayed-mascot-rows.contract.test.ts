import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { NATIVE_ROWS } from '../../../scripts/brand/build-moru-companion.mjs';

/**
 * Blocks a mascot row no screen plays. A row's address is built from its name, so the app-folder
 * check lets every `mascot-*` picture through and the app would carry one nothing asks for.
 */

const SRC = path.join(process.cwd(), 'src');
/** Lists every row that ships, so a name there plays nothing. */
const ROW_TABLE = 'shared/ui/marks/moru/moru-rows.ts';
/** A row name is a common word ("read", "stop"), so only a file that speaks of the mascot counts as a screen playing it. */
const DRAWS_MORU = /moru|mascot|BrandWaitingMark/i;

const rowsOf = (files: readonly string[]) => files.flatMap((file) => /^mascot-(.+)-row-128(?:-[a-z]+)?\.png$/.exec(file)?.slice(1) ?? []);

/** The rows no text names as a string, an object key or a file. O(rows × characters). */
const unplayed = (rows: readonly string[], screens: readonly string[]) =>
  rows.filter((row) => !screens.some((text) => new RegExp(`['"\`]${row}['"\`]|mascot-${row}-row|\\b${row}:`).test(text)));

describe('unplayed mascot rows', () => {
  const pictures = readdirSync(path.join(process.cwd(), 'public/brand')).filter((file) => /^mascot-.+-row-128/.test(file));

  it('ships one picture for each row the exporter names and no other', () => {
    expect(pictures.length, 'no row found').toBeGreaterThan(20);
    expect(pictures.toSorted()).toEqual(Object.keys(NATIVE_ROWS).map((row) => `mascot-${row}-row-128.png`).toSorted());
  });

  it('every shipped row is named by a file that draws the mascot', () => {
    const screens = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .map((file) => file.split(path.sep).join('/'))
      .filter((file) => /\.(?:tsx?|css)$/.test(file) && !/\.test\.tsx?$/.test(file) && file !== ROW_TABLE)
      .map((file) => readFileSync(path.join(SRC, file), 'utf8'))
      .filter((text) => DRAWS_MORU.test(text));
    expect(screens.length, 'no screen read').toBeGreaterThan(20);
    expect(unplayed(rowsOf(pictures), screens), 'no screen plays these rows; take them out of NATIVE_ROWS and the row tables, or play them').toEqual([]);
  });

  it('finds a row nothing names and leaves one a screen plays', () => {
    expect(unplayed(rowsOf(['mascot-hop-row-128.png', 'mascot-nod-off-row-128.png']), ["playMoru('hop')"])).toEqual(['nod-off']);
  });
});
