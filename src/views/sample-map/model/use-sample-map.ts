import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLocale } from 'use-intl';
import { bundledSamples, deriveOntologyFromVault } from '@/entities/docs-vault';
import type { FlatLayoutSource } from '@/shared/lib/open-vault/flat-layout-client';
import {
  createSampleFlatLayoutSource,
  loadSampleLayoutFile,
  type SampleLayoutFile,
} from '../lib/layout/sample-flat-layout-source';
import { buildSampleMapGraph, type SampleMapGraph } from '../lib/sample-map-graph';

export type SampleMap =
  | { status: 'loading' }
  | { status: 'failed'; retry: () => void }
  | { status: 'ready'; graph: SampleMapGraph; layout: FlatLayoutSource };

const SAMPLE = 'storefront';
const RETRY_DELAY_MS = 300;

/** Where the reader's positions file stands; `refused` when it does not answer the sample drawn. */
type Positions =
  | { locale: string; state: 'loading' }
  | { locale: string; state: 'failed' }
  | { locale: string; state: 'refused' }
  | { locale: string; state: 'ready'; file: SampleLayoutFile };

async function loadWithRetry(locale: string): Promise<SampleLayoutFile> {
  try {
    return await loadSampleLayoutFile(locale);
  } catch {
    // A chunk that failed once is often a dropped connection; one more try before saying so.
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return loadSampleLayoutFile(locale);
  }
}

function reloadThisDocument(): void {
  window.location.reload();
}

/**
 * The sample arrives as one file made at build time, with the reader's language overlay where the
 * build wrote one (`/ko/sample` reads Korean bodies), and its positions as a second file Rust wrote
 * ahead of time: both whole, or not at all. Each loader tries twice before it gives up, so `failed`
 * means the connection is the problem and a third try is the visitor's to ask for. A positions file
 * that does not answer the drawn sample also ends in `failed`, never in a map drawn from it.
 */
export function useSampleMap(): SampleMap {
  const locale = useLocale();
  const state = useSyncExternalStore(
    bundledSamples.subscribe,
    () => bundledSamples.state(SAMPLE, locale),
    () => 'idle' as const,
  );
  const [retrying, setRetrying] = useState(false);
  const [positions, setPositions] = useState<Positions>({ locale, state: 'loading' });
  const current: Positions = positions.locale === locale ? positions : { locale, state: 'loading' };

  useEffect(() => {
    void bundledSamples.load(SAMPLE, locale);
  }, [locale]);

  useEffect(() => {
    let live = true;
    loadWithRetry(locale).then(
      (file) => live && setPositions({ locale, state: 'ready', file }),
      () => live && setPositions({ locale, state: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [locale]);

  const source = state === 'ready' ? bundledSamples.peek(SAMPLE, locale) : null;
  const graph = useMemo(
    () => (source ? buildSampleMapGraph(deriveOntologyFromVault(source.manifest), locale) : null),
    [source, locale],
  );
  const file = current.state === 'ready' ? current.file : null;
  const layout = useMemo(
    () => (file ? createSampleFlatLayoutSource(file, locale, () => setPositions({ locale, state: 'refused' })) : null),
    [file, locale],
  );
  const positionsFailed = current.state === 'failed' || current.state === 'refused';
  const retry = useCallback(() => {
    // A browser answers a failed `import()` with the same failure while the document lives.
    if (positionsFailed) return reloadThisDocument();
    setRetrying(true);
    void bundledSamples.retry(SAMPLE, locale).then(() => setRetrying(false));
  }, [locale, positionsFailed]);

  if (positionsFailed) return { status: 'failed', retry };
  if (graph && layout) return { status: 'ready', graph, layout };
  if (state === 'failed' && !retrying) return { status: 'failed', retry };
  return { status: 'loading' };
}
