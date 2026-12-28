import { describe, expect, it } from 'vitest';

import { fitBar, type BarForm } from './bar-fit';

/** A bar of a 60 name, a 110 folder (30 without its name), 300 tabs, 200 actions (80 as icons) and a 150 fact. */
const wanted = ({ tabs, isLastAway, level }: BarForm) =>
  60 + (level > 1 ? 30 : 110) + (tabs === 'bar' ? 300 : 0) + (level > 0 ? 80 : 200) + (isLastAway ? 0 : 150);
const inRoom = (room: number, hasTabs = true, hasLast = true) => fitBar({ hasTabs, hasLast, isRoomy: (form) => wanted(form) <= room });

describe('what gives way in a narrow title bar', () => {
  it.each([
    [820, { tabs: 'bar', isLastAway: false, level: 0 }],
    [819, { tabs: 'bar', isLastAway: false, level: 1 }],
    [699, { tabs: 'bar', isLastAway: false, level: 2 }],
    [619, { tabs: 'bar', isLastAway: true, level: 1 }],
    [549, { tabs: 'bar', isLastAway: true, level: 2 }],
    [469, { tabs: 'below', isLastAway: false, level: 1 }],
    [399, { tabs: 'below', isLastAway: false, level: 2 }],
    [319, { tabs: 'below', isLastAway: true, level: 1 }],
  ])('in %i', (room, form) => {
    expect(inRoom(room)).toEqual(form);
  });

  it('gives the words and the folder back once the tabs have left the bar', () => {
    expect(inRoom(520, true, false)).toEqual({ tabs: 'below', isLastAway: false, level: 0 });
  });

  it('cuts a text that may be cut before anything leaves whole', () => {
    const form = fitBar({ hasTabs: false, hasLast: true, isRoomy: (each, texts) => texts === 'cut' && !each.isLastAway });
    expect(form).toEqual({ tabs: 'bar', isLastAway: false, level: 2 });
  });

  it('ends with everything given way where nothing fits', () => {
    expect(inRoom(10)).toEqual({ tabs: 'below', isLastAway: true, level: 2 });
  });
});
