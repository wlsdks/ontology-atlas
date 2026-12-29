import { describe, expect, it } from 'vitest';

import { roomForWords, sideFor, standingX, wordsLeft } from './ledge';

const YEAR = 1214;
const WHOLE = { left: -24, right: 1238 };

describe('standingX', () => {
  it('stands over the middle of a week, and whole beside the first and the last', () => {
    expect([standingX(9, YEAR, WHOLE), standingX(700, YEAR, WHOLE), standingX(1205, YEAR, WHOLE)]).toEqual([24, 700, 1190]);
  });

  it('stays in the part of the year on view', () => {
    expect(standingX(410, YEAR, { left: 400, right: 1238 })).toBe(448);
    expect(standingX(780, YEAR, { left: -24, right: 800 })).toBe(752);
  });
});

describe('the words beside him', () => {
  it('stand on the side he does not come from', () => {
    expect([sideFor(1190, 700, 'right'), sideFor(200, 700, 'left'), sideFor(700, 700, 'right')]).toEqual(['left', 'right', 'right']);
    expect([wordsLeft(700, 300, 'left'), wordsLeft(700, 300, 'right')]).toEqual([366, 734]);
  });

  it('take the other side where there is no room, and the wider one, tight, where neither has it', () => {
    expect(roomForWords(700, 300, 'left', WHOLE)).toMatchObject({ side: 'left', isTight: false });
    expect(roomForWords(24, 300, 'left', WHOLE)).toMatchObject({ side: 'right', isTight: false });
    expect(roomForWords(1190, 300, 'right', WHOLE)).toMatchObject({ side: 'left', isTight: false });
    expect(roomForWords(150, 340, 'left', { left: 0, right: 400 })).toEqual({ side: 'right', room: 192, isTight: true });
  });
});
