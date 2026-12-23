import { describe, expect, it } from 'vitest';

import type { MapEvidence } from './use-map-evidence-states';
import { afterReviews, standingReviews, type StandingReview } from './reviewed-evidence';

const NOON = '2026-12-10T12:00:00';
const source = { root: '/code', connected: false, reached: true, cited: true };
const evidence = (stale: { gone?: boolean; changedAt?: string | null; docSlug?: string | null } = {}): MapEvidence => ({
  availability: 'measured',
  states: new Map([['capability:pay', 'stale'], ['capability:ship', 'stale']]),
  movedPaths: new Map([['capability:pay', 'src/pay.ts'], ['capability:ship', 'src/ship.ts']]),
  stalePaths: new Map(['pay', 'ship'].map((name) => [`capability:${name}`, {
    path: `src/${name}.ts`, gone: false, changedAt: NOON, documentChangedAt: null, commit: null, source, docSlug: `capabilities/${name}`, ...(name === 'pay' ? stale : {}),
  }])),
  unreached: [],
});
const paid = (review: StandingReview) => new Map([['capabilities/pay', review]]);

describe('the code evidence once people have reviewed', () => {
  it('takes a concept reviewed after its code moved off every list at once, and leaves the others', () => {
    const heard = afterReviews(evidence(), paid({ day: '2026-12-11' }));
    expect([...heard.stalePaths.keys()]).toEqual(['capability:ship']);
    expect([...heard.movedPaths.keys()]).toEqual(['capability:ship']);
    expect(heard.states.get('capability:pay')).toBe('current');
  });

  it.each([
    ['the day before', { day: '2026-12-09' }],
    ['that day, at a time nobody kept', { day: '2026-12-10' }],
    ['that day, before the code moved', { day: '2026-12-10', at: '2026-12-10T11:00:00' }],
  ])('keeps a concept reviewed %s', (_when, review) => {
    const before = evidence();
    expect(afterReviews(before, paid(review))).toBe(before);
  });

  it('hears a review written that same day once the code had moved', () => {
    expect(afterReviews(evidence(), paid({ day: '2026-12-10', at: '2026-12-10T12:30:00' })).stalePaths.has('capability:pay')).toBe(false);
  });

  it('keeps a concept whose file is gone, with the day it was reviewed since', () => {
    const day = (changedAt: string | null, reviewed: string) => afterReviews(evidence({ gone: true, changedAt }), paid({ day: reviewed })).stalePaths.get('capability:pay')!.reviewedOn;
    expect(day(NOON, '2026-12-09')).toBeUndefined();
    expect(day(NOON, '2026-12-10')).toBe('2026-12-10');
    expect(day(null, '2026-12-01')).toBe('2026-12-01');
  });

  it('gives no concept the review of a document that only names it', () => {
    expect(afterReviews(evidence({ docSlug: null }), paid({ day: '2026-12-11' })).stalePaths.has('capability:pay')).toBe(true);
  });

  it('counts a review only while its document stands as reviewed', () => {
    const doc = (slug: string, frontmatter: Record<string, string>) => ({ slug, frontmatter });
    const docs = [
      doc('stands', { review_state: 'confirmed', reviewed_at: '2026-12-10' }),
      doc('changed', { review_state: 'confirmed', reviewed_at: '2026-12-10' }),
      doc('asked', { review_state: 'human_decides', reviewed_at: '2026-12-10' }),
    ];
    expect([...standingReviews(docs, [{ slug: 'changed' }], { stands: NOON })]).toEqual([['stands', { day: '2026-12-10', at: NOON }]]);
  });
});
