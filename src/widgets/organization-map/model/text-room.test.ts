import { describe, expect, it } from 'vitest';

import { TextRoom } from './text-room';

const viewport = { width: 800, height: 600 };
const box = (id: string, left: number, top: number, width: number, height: number) => ({ id, left, top, right: left + width, bottom: top + height });
const fits = (room: TextRoom, b: ReturnType<typeof box>, owner?: string) => room.fits(b.left, b.top, b.right, b.bottom, owner);

describe('room for words on the organization map', () => {
  it('refuses a word that overlaps a taken one only across a cell edge, and one wholly off screen', () => {
    const room = new TextRoom(viewport);
    room.take(box('a', 60, 10, 10, 10));
    expect(fits(room, box('b', 66, 12, 30, 10))).toBe(false);
    expect(fits(room, box('c', -5, 100, 20, 10))).toBe(true);
    expect(fits(room, box('d', -30, 100, 20, 10))).toBe(false);
  });

  it('keeps a word off every outline but its own node', () => {
    const room = new TextRoom(viewport, [{ id: 'node', left: 200, top: 200, right: 220, bottom: 220 }]);
    expect(fits(room, box('title', 210, 215, 40, 12))).toBe(false);
    expect(fits(room, box('title', 210, 215, 40, 12), 'node')).toBe(true);
  });

  it('keeps the gap between two words: a word that would sit closer than it is refused, one past it fits', () => {
    const room = new TextRoom(viewport, [], 5);
    room.take(box('first', 100, 100, 40, 14));
    expect(fits(room, box('touching', 140, 100, 40, 14))).toBe(false);
    expect(fits(room, box('four away', 144, 100, 40, 14))).toBe(false);
    expect(fits(room, box('six away', 146, 100, 40, 14))).toBe(true);
  });
});
