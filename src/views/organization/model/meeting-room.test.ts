import { describe, expect, it } from 'vitest';

import { addressOfRoom, roomOfAddress, toggleSeat } from './meeting-room';

describe('the room in the address', () => {
  it('reads the slugs in order, each once, without blanks or spaces', () => {
    expect(roomOfAddress('organization/roles/b, organization/roles/a,,organization/roles/b')).toEqual(['organization/roles/b', 'organization/roles/a']);
  });

  it('reads an absent or empty room as no seat', () => {
    expect(roomOfAddress(undefined)).toEqual([]);
    expect(roomOfAddress('')).toEqual([]);
  });

  it('writes back what it reads', () => {
    const room = ['organization/roles/b', 'organization/roles/a'];
    expect(roomOfAddress(addressOfRoom(room))).toEqual(room);
  });

  it('ticks a seat last and unticks one already in the room, keeping the others in order', () => {
    expect(toggleSeat(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(toggleSeat(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
  });
});
