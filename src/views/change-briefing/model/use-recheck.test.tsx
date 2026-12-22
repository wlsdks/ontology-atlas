import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReviewMarks } from '@/features/vault-ontology';

import { useRecheck } from './use-recheck';

const world = vi.hoisted(() => ({ vault: {} as Record<string, unknown>, nodes: [] as unknown[], reviews: false, availability: 'measured', stalePaths: new Map<string, unknown>() }));

vi.mock('use-intl', () => ({ useLocale: () => 'en' }));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => world.vault, useVaultSessionIdentityScope: () => 'local:1' }));
vi.mock('@/features/library-rounds', () => ({ useMapCheckRecheck: () => ({ state: 'reading' }) }));
vi.mock('@/features/vault-ontology', () => ({
  useOntologyInsight: () => ({ insight: { nodes: world.nodes } }),
  useReviewRows: () => ({ rows: [], reading: world.reviews }),
  useMapEvidenceStates: () => ({ availability: world.availability, states: new Map(), stalePaths: world.stalePaths, unreached: [] }),
}));

const unread = () => renderHook(() => useRecheck(null, {})).result.current.unread;

describe('useRecheck', () => {
  beforeEach(() => {
    world.vault = { example: false, isReloadingSameVault: false, manifest: { docs: [] }, status: 'loaded' };
    world.reviews = false;
    world.availability = 'measured';
  });

  it('knows its rows only once the folder has opened and its reviews and its Git have answered', () => {
    expect(unread()).toBe(false);
    // An opening folder seems to hold no concepts, and so nothing to compare.
    world.vault = { ...world.vault, manifest: null, status: 'loading' };
    world.availability = 'no-paths';
    expect(unread()).toBe(true);
    world.vault = { ...world.vault, manifest: { docs: [] }, isReloadingSameVault: true };
    expect(unread()).toBe(false);
    world.vault = { ...world.vault, isReloadingSameVault: false, status: 'loaded' };
    world.reviews = true;
    expect(unread()).toBe(true);
    world.reviews = false;
    world.availability = 'reading';
    expect(unread()).toBe(true);
  });

  it('stops calling a part checked once its code moves after a review written in this run, until it is reviewed again', () => {
    const movedAt = (changedAt: string) => new Map([['capability:pay', { path: 'src/pay.ts', gone: false, commit: null, changedAt, source: { root: '/code', connected: false } }]]);
    world.nodes = [{ id: 'capability:pay', title: 'Pay', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/pay'] }];
    world.vault = { ...world.vault, manifest: { docs: [{ slug: 'capabilities/pay', frontmatter: { review_state: 'confirmed', reviewed_at: '2026-12-10' } }] } };
    world.stalePaths = movedAt('2026-12-10T12:00:00');
    const review = () => ({ 'capabilities/pay': { before: {}, after: {}, settled: false } }) as unknown as ReviewMarks;
    const first = review();
    const { result, rerender } = renderHook(({ marks }) => useRecheck(null, marks), { initialProps: { marks: first } });
    const checkedOn = () => result.current.recheck.groups[0].rows[0].checkedOn;
    expect(checkedOn()).toBe('2026-12-10');
    world.stalePaths = movedAt('2026-12-10T15:00:00');
    rerender({ marks: { ...first } });
    expect(checkedOn()).toBeUndefined();
    rerender({ marks: review() });
    expect(checkedOn()).toBe('2026-12-10');
  });
});
