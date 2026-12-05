import { describe, expect, it } from 'vitest';

import { chooseTextRoom } from './text-room';

const box = (id: string, left: number, top: number, width: number, height: number, force = false) => ({ id, left, top, right: left + width, bottom: top + height, force });
const viewport = { width: 800, height: 600 };

describe('room for words on the organization map', () => {
  it('skips a word that overlaps a taken one only across a cell edge, and one partly off the left edge', () => {
    const chosen = chooseTextRoom([box('a', 60, 10, 10, 10), box('b', 66, 12, 30, 10), box('c', -5, 100, 20, 10), box('d', 0, 104, 8, 8)], viewport);
    expect([...chosen]).toEqual(['a', 'c']);
  });

  it('keeps every word off a reserved outline unless it is forced', () => {
    const outline = { id: 'node', left: 200, top: 200, right: 220, bottom: 220 };
    expect([...chooseTextRoom([box('title', 210, 215, 40, 12)], viewport, [outline])]).toEqual([]);
    expect([...chooseTextRoom([box('selected', 210, 215, 40, 12, true)], viewport, [outline])]).toEqual(['selected']);
  });

  it('places a word at the first of its places that fits, and only there', () => {
    const taken = box('title', 100, 100, 40, 12);
    const places = [{ ...box('name@middle', 110, 104, 30, 10), group: 'name' }, { ...box('name@near', 200, 104, 30, 10), group: 'name' }, { ...box('name@far', 300, 104, 30, 10), group: 'name' }];
    expect([...chooseTextRoom([taken, ...places], viewport)]).toEqual(['title', 'name@near']);
  });
});
