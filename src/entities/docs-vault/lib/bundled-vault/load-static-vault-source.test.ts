import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadStaticVaultSource, resetStaticVaultSourcesForTests } from './load-static-vault-source';

describe('loadStaticVaultSource', () => {
  beforeEach(() => resetStaticVaultSourcesForTests());

  it('hands out one stable value once the sample has arrived', async () => {
    const first = await loadStaticVaultSource('storefront');
    expect(first?.manifest.docs.length).toBeGreaterThan(10);
    expect(await loadStaticVaultSource('storefront')).toBe(first);
  });

  it('starts one import for concurrent callers', async () => {
    const pending = [loadStaticVaultSource('storefront'), loadStaticVaultSource('storefront')];
    const [a, b] = await Promise.all(pending);
    expect(a).toBe(b);
    expect(a?.source).toBe('storefront');
  });

  it('reads the Korean overlay for ko, and the English sample for a locale with none', async () => {
    const [english, korean, japanese] = await Promise.all([
      loadStaticVaultSource('storefront'),
      loadStaticVaultSource('storefront', 'ko'),
      loadStaticVaultSource('storefront', 'ja'),
    ]);
    expect(japanese).toBe(english);
    expect(korean).not.toBe(english);
    expect(await loadStaticVaultSource('storefront', 'ko')).toBe(korean);
    const project = (source: typeof english) => source?.manifest.docs.find((doc) => doc.slug === 'storefront');
    expect(project(english)?.description).not.toMatch(/\p{Script=Hangul}/u);
    expect(project(korean)?.description).toMatch(/\p{Script=Hangul}/u);
    expect(korean?.content.storefront).toMatch(/\p{Script=Hangul}/u);
    expect(korean?.manifest.docs).toHaveLength(english?.manifest.docs.length ?? -1);
  });
});

describe('a sample that cannot be downloaded', () => {
  beforeEach(() => {
    resetStaticVaultSourcesForTests();
    vi.resetModules();
    vi.doUnmock('../../data/sample-storefront.manifest.json');
  });

  it('retries once, then reports a failure instead of an empty sample', async () => {
    let attempts = 0;
    vi.doMock('../../data/sample-storefront.manifest.json', () => {
      attempts += 1;
      throw new Error('chunk failed');
    });
    const loader = await import('./load-static-vault-source');
    const settled = await loader.loadStaticVaultSource('storefront');
    expect(settled).toBeNull();
    expect(attempts).toBe(2);
    // A failed sample is not asked for again on its own.
    expect(await loader.loadStaticVaultSource('storefront')).toBeNull();
    expect(attempts).toBe(2);
    vi.doUnmock('../../data/sample-storefront.manifest.json');
  });

  it("answers the person's retry with a new document, because the browser would replay the failed import", async () => {
    let attempts = 0;
    vi.doMock('../../data/sample-storefront.manifest.json', () => {
      attempts += 1;
      throw new Error('chunk failed');
    });
    const loader = await import('./load-static-vault-source');
    await loader.loadStaticVaultSource('storefront');
    const reloadDocument = vi.fn();

    void loader.retryStaticVaultSource('storefront', 'en', reloadDocument);

    expect(reloadDocument).toHaveBeenCalledTimes(1);
    expect(attempts).toBe(2);
    vi.doUnmock('../../data/sample-storefront.manifest.json');
  });

  it('asks for a sample that has not failed, without reloading anything', async () => {
    const loader = await import('./load-static-vault-source');
    const reloadDocument = vi.fn();

    const sample = await loader.retryStaticVaultSource('storefront', 'en', reloadDocument);

    expect(sample?.source).toBe('storefront');
    expect(reloadDocument).not.toHaveBeenCalled();
  });
});
