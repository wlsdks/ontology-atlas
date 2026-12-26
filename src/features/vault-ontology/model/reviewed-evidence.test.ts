import { describe, expect, it } from 'vitest';

import { readReviewTime } from '@/entities/vault-session';
import { reviewMoment } from '@/entities/vault-session/model/review-mark/review-time';

import type { MapEvidence } from './use-map-evidence-states';
import { afterReviews, standingReviews } from './reviewed-evidence';

const NOON = '2026-12-10T12:00:00+09:00';
/** Three days after: no review below is of the future. */
const NOW = Date.parse('2026-12-13T12:00:00Z');
const source = { root: '/code', connected: false, reached: true, cited: true };
const evidence = (stale: { gone?: boolean; changedAt?: string | null; docSlug?: string | null } = {}): MapEvidence => ({
  availability: 'measured',
  states: new Map([['capability:pay', 'stale'], ['capability:ship', 'stale']]),
  movedPaths: new Map([['capability:pay', 'src/pay.ts'], ['capability:ship', 'src/ship.ts']]),
  stalePaths: new Map(['pay', 'ship'].map((name) => [`capability:${name}`, {
    path: `src/${name}.ts`, gone: false, changedAt: NOON, documentChangedAt: null, commit: null, source, docSlug: `capabilities/${name}`, ...(name === 'pay' ? stale : {}),
  }])),
  unreached: [],
  untold: new Map(),
});
const PAY = 'capabilities/pay';
const reviewed = (reviewed_at: unknown, current: readonly string[] = [PAY]) =>
  standingReviews([{ slug: PAY, frontmatter: { review_state: 'confirmed', reviewed_at } }] as never, current, NOW);
const isListed = (reviewed_at: unknown, stale?: Parameters<typeof evidence>[0]) => afterReviews(evidence(stale), reviewed(reviewed_at)).stalePaths.has('capability:pay');

describe('the code evidence once people have reviewed', () => {
  it('takes a concept reviewed after its code moved off every list at once, and leaves the others', () => {
    const heard = afterReviews(evidence(), reviewed('2026-12-11'));
    expect([...heard.stalePaths.keys()]).toEqual(['capability:ship']);
    expect([...heard.movedPaths.keys()]).toEqual(['capability:ship']);
    expect(heard.states.get('capability:pay')).toBe('current');
  });

  it.each([
    ['the day before', '2026-12-09'],
    ['that day, with no time written', '2026-12-10'],
    ['that day, before the code moved', '2026-12-10T11:59:59+09:00'],
    ['before the code moved, though its own clock reads later', '2026-12-10T12:30:00+14:00'],
  ])('keeps a concept reviewed %s', (_when, at) => expect(isListed(at)).toBe(true));

  it.each(['2026-12-10T12:00:00+09:00', '2026-12-10T03:30:00Z', '2026-12-09T22:30:00-05:00'])('hears a review written at %s, from the file alone', (at) => {
    expect(isListed(at)).toBe(false);
  });

  it('keeps a concept whose file is gone, with the day it was reviewed since', () => {
    const day = (changedAt: string | null, at: string) => afterReviews(evidence({ gone: true, changedAt }), reviewed(at)).stalePaths.get('capability:pay')!.reviewedOn;
    expect(day(NOON, '2026-12-09')).toBeUndefined();
    expect(day(NOON, '2026-12-10')).toBe('2026-12-10');
    expect(day(NOON, '2026-12-10T11:00:00+09:00')).toBeUndefined();
    expect(day(null, '2026-12-01')).toBe('2026-12-01');
  });

  it('gives no concept the review of a document that only names it', () => {
    expect(isListed('2026-12-11', { docSlug: null })).toBe(true);
  });

  it.each(['zzzz', '9', '2026-13-01', '2026-02-31', '2026-12-11 or so', '2026-12-11T25:00:00Z', '2027-01-01', '2026-12-13T12:00:01Z', '', null, 20261211])('hears nothing in %j, which is no day or time that has been', (at) => {
    expect(isListed(at)).toBe(true);
  });

  it('counts a review only while Rust says that its approval still describes the document', () => {
    expect(reviewed('2026-12-11', []).size).toBe(0);
    expect(reviewed('2026-12-11').size).toBe(1);
  });

  it('writes a moment that reads back as itself, to the second', () => {
    const at = new Date('2026-12-10T03:04:05.678Z');
    expect(readReviewTime(reviewMoment(at))).toEqual({ day: at.toLocaleDateString('sv-SE'), at: Date.parse('2026-12-10T03:04:05Z') });
  });
});
