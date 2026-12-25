import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useRecheck } from './use-recheck';

const world = vi.hoisted(() => ({ vault: {} as Record<string, unknown>, nodes: [] as unknown[], reviews: false, availability: 'measured' }));

vi.mock('use-intl', () => ({ useLocale: () => 'en' }));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => world.vault }));
vi.mock('@/features/library-rounds', () => ({ useMapCheckRecheck: () => ({ state: 'reading' }) }));
vi.mock('@/features/vault-ontology', () => ({
  useOntologyInsight: () => ({ insight: { nodes: world.nodes } }),
  useReviewRows: () => ({ rows: [], reading: world.reviews }),
  useMapEvidenceStates: () => ({ availability: world.availability, states: new Map(), stalePaths: new Map(), unreached: [], untold: new Map() }),
}));

const unread = () => renderHook(() => useRecheck(null)).result.current.unread;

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
});
