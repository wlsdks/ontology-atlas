import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { VaultManifest } from '@/entities/docs-vault';
import { heldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';

const mocks = vi.hoisted(() => ({
  locale: 'en',
  vault: {
    status: 'loaded',
    manifest: null as VaultManifest | null,
    isReloadingSameVault: false,
  },
}));

vi.mock('use-intl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('use-intl')>()),
  useLocale: () => mocks.locale,
}));
vi.mock('@/entities/vault-session/model/vault-provider/LocalVaultProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session/model/vault-provider/LocalVaultProvider')>()),
  useLocalVault: () => mocks.vault,
  useLocalVaultState: () => mocks.vault,
  useLocalVaultActions: () => mocks.vault,
}));

import { useOntologyInsight } from './use-ontology-insight';

/** The manifest of a folder Rust opened, made anew each time as a reload does. */
const manifest = async () =>
  (await heldVaultThroughRust({ 'domains/payment.md': '---\nkind: domain\ntitle: 결제\ndisplay_en: Payments\n---\n' })).vault().manifest!;

const display = (insight: ReturnType<typeof useOntologyInsight>['insight']) =>
  insight?.nodes.find((node) => node.id === 'domain:payment')?.display;

describe('useOntologyInsight on a local vault', () => {
  it('gives every consumer of one vault and locale the same insight', async () => {
    mocks.locale = 'en';
    mocks.vault.manifest = await manifest();
    const first = renderHook(() => useOntologyInsight());
    const second = renderHook(() => useOntologyInsight());
    expect(second.result.current.insight).toBe(first.result.current.insight);
  });

  it('maps each locale on its own', async () => {
    mocks.vault.manifest = await manifest();
    mocks.locale = 'en';
    const en = renderHook(() => useOntologyInsight()).result.current.insight;
    mocks.locale = 'ko';
    const ko = renderHook(() => useOntologyInsight()).result.current.insight;
    expect(ko).not.toBe(en);
    expect(display(en)).toBe('Payments');
    expect(display(ko)).toBe('결제');
  });

  it('maps a reloaded vault anew', async () => {
    mocks.locale = 'en';
    mocks.vault.manifest = await manifest();
    const before = renderHook(() => useOntologyInsight()).result.current.insight;
    mocks.vault.manifest = await manifest();
    const after = renderHook(() => useOntologyInsight()).result.current.insight;
    expect(after).not.toBe(before);
    expect(display(after)).toBe('Payments');
  });
});
