import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({ health: null as unknown, manifest: null as unknown }));
vi.mock('@/features/vault-ontology', () => ({ useVaultHealth: () => held.health }));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => ({ manifest: held.manifest }) }));

import { useChatSuggestions } from './use-chat-suggestions';

const kinds = () => renderHook(() => useChatSuggestions()).result.current.map((row) => row.kind);
const healthOf = (concepts: number) => ({ checks: [{ id: 'vault_present', status: 'pass', count: concepts }], islands: [] });

describe('useChatSuggestions', () => {
  it('offers a first build for an empty folder and for none, but not for one whose health is unknown', () => {
    const empty = kinds();
    expect(empty.length).toBeGreaterThan(0);
    held.manifest = { docs: [] };
    expect(kinds()).toEqual([]);
    held.health = healthOf(0);
    expect(kinds()).toEqual(empty);
    held.health = healthOf(30);
    expect(kinds()).not.toEqual(empty);
  });
});
