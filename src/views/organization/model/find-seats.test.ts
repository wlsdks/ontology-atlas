import { describe, expect, it } from 'vitest';

import type { MeetingSeat } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { findSeats } from './find-seats';

const seat = (slug: string, title: string, holder: string | null, unit: string | null): MeetingSeat => ({
  slug, title, holder, unit: unit === null ? null : { slug: `organization/units/${unit}`, title: unit }, lines: 0,
});

const SEATS = [
  seat('lead', 'Claims team lead', 'Rui Costa', 'Claims team'),
  seat('finance', 'Finance lead', 'Mina Park', 'Finance'),
  seat('engineer', 'Engineer', null, 'Platform'),
  seat('manager', 'Operations manager', '김지안', null),
];
const slugs = (seats: readonly MeetingSeat[]) => seats.map((one) => one.slug);

describe('findSeats', () => {
  it('lists every seat in the brief order while nothing is typed', () => {
    expect(slugs(findSeats(SEATS, ['manager'], '  '))).toEqual(['lead', 'finance', 'engineer', 'manager']);
  });

  it.each([
    ['a title', 'finance lead', ['finance']],
    ['a holder', 'rui', ['lead']],
    ['a holder in Korean', '지안', ['manager']],
    ['a unit', 'PLATFORM', ['engineer']],
    ['every word, each anywhere in the seat', 'claims costa', ['lead']],
  ])('finds a seat by %s', (_, find, expected) => {
    expect(slugs(findSeats(SEATS, [], find))).toEqual(expected);
  });

  it('keeps ticked seats first, found or not', () => {
    expect(slugs(findSeats(SEATS, ['manager', 'finance'], 'lead'))).toEqual(['finance', 'manager', 'lead']);
  });

  it('finds nothing when no seat holds the words', () => {
    expect(findSeats(SEATS, [], 'auditor')).toEqual([]);
  });
});
