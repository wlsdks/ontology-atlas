import { describe, expect, it } from 'vitest';

import type { OrganizationWayHop, OrganizationWays } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { hopKey, wayCardOf, wayDocuments } from './way-card';

/** A way through `documents`, every hop forward and seen unless `differs` names a hop's index. */
function way(documents: string[], differs: number[] = []): { hops: OrganizationWayHop[]; weakest: 'seen' } {
  return {
    hops: documents.slice(1).map((to, index) => ({ from: documents[index], to, says: 'in', forward: true, basis: 'seen', differs: differs.includes(index) })),
    weakest: 'seen',
  };
}

const answer = (ways: ReturnType<typeof way>[], more = false): OrganizationWays => ({ ways, more, none: null });

describe('the way card', () => {
  it('writes the best way out and starts each other way where it parts from a way above', () => {
    const card = wayCardOf(answer([
      way(['me', 'account', 'system', 'team']),
      way(['me', 'account', 'system', 'owner']),
      way(['me', 'lead', 'unit', 'team']),
    ]));
    expect(card.kind).toBe('ways');
    if (card.kind !== 'ways') return;
    expect(card.rows.map((row) => row.partsAt)).toEqual([-1, 2, 0]);
    // The third row hangs from the first: its branch runs down through the second row's blank column.
    expect(card.rows.map((row) => row.rails)).toEqual([[], [0], []]);
    // Every row keeps all its documents; only the shown part differs.
    expect(card.rows[1].documents).toEqual(['me', 'account', 'system', 'owner']);
    expect(card.hops).toBe(3);
  });

  it('parts at the longest beginning shared with any row above, not only the first', () => {
    const card = wayCardOf(answer([
      way(['a', 'b', 'c', 'z']),
      way(['a', 'x', 'y', 'z']),
      way(['a', 'x', 'w', 'z']),
    ]));
    if (card.kind !== 'ways') throw new Error('ways expected');
    expect(card.rows.map((row) => row.partsAt)).toEqual([-1, 0, 1]);
    expect(card.rows.every((row) => row.rails.length === 0 && !row.branchContinues)).toBe(true);
  });

  it('runs a branch mark on down when a later row hangs from the same document', () => {
    const card = wayCardOf(answer([way(['a', 'b', 'z']), way(['a', 'c', 'z']), way(['a', 'd', 'z'])]));
    if (card.kind !== 'ways') throw new Error('ways expected');
    expect(card.rows.map((row) => [row.partsAt, row.branchContinues])).toEqual([[-1, false], [0, true], [0, false]]);
  });

  it('counts a differing link once however many ways cross it, and says when more ways exist', () => {
    const card = wayCardOf(answer([way(['a', 'b', 'z'], [0]), way(['a', 'b', 'y'], [0, 1])], true));
    if (card.kind !== 'ways') throw new Error('ways expected');
    expect(card.differs).toBe(2);
    expect(card.more).toBe(true);
  });

  it('answers no way with the reason and the nearest pair', () => {
    expect(wayCardOf({ ways: [], more: false, none: { beyond: false, nearest: ['u1', 'r1'] } })).toEqual({ kind: 'none', beyond: false, nearest: ['u1', 'r1'] });
    expect(wayCardOf({ ways: [], more: false, none: { beyond: true, nearest: null } })).toEqual({ kind: 'none', beyond: true, nearest: null });
  });

  it('names a link the same whichever way a hop runs it', () => {
    const forward: OrganizationWayHop = { from: 'a', to: 'b', says: 'in', forward: true, basis: 'said', differs: false };
    const backward: OrganizationWayHop = { from: 'b', to: 'a', says: 'in', forward: false, basis: 'said', differs: false };
    expect(hopKey(forward)).toBe(hopKey(backward));
    expect(hopKey({ ...backward, forward: true })).not.toBe(hopKey(forward));
    expect(wayDocuments(way(['a', 'b', 'c']).hops)).toEqual(['a', 'b', 'c']);
  });
});
