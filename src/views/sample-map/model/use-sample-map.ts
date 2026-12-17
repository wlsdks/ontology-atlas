import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale } from 'use-intl';
import type { FlatLayoutSource } from '@/shared/lib/open-vault/flat-layout-client';
import { loadSampleGraph, sampleMapGraph, type SampleMapGraph } from '../lib/graph/sample-graph-file';
import {
  createSampleFlatLayoutSource,
  loadSampleLayoutFile,
  type SampleLayoutFile,
} from '../lib/layout/sample-flat-layout-source';

export type SampleMap =
  | { status: 'loading' }
  | { status: 'failed'; retry: () => void }
  | { status: 'ready'; graph: SampleMapGraph; layout: FlatLayoutSource };

const RETRY_DELAY_MS = 300;

/** Where the reader's two files stand; `refused` when the positions do not answer the graph drawn. */
type Files =
  | { locale: string; state: 'loading' | 'failed' | 'refused' }
  | { locale: string; state: 'ready'; graph: SampleMapGraph; positions: SampleLayoutFile };

async function loadWithRetry<File>(load: () => Promise<File>): Promise<File> {
  try {
    return await load();
  } catch {
    // A chunk that failed once is often a dropped connection; one more try before saying so.
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return load();
  }
}

function reloadThisDocument(): void {
  window.location.reload();
}

/**
 * The sample arrives as two files Rust wrote ahead of time in the reader's language, its graph and
 * its positions: both whole, or not at all. Each is tried twice, so `failed` means the connection is
 * the problem and a third try is the visitor's to ask for. Positions that do not answer the drawn
 * graph also end in `failed`, never in a map drawn from them.
 */
export function useSampleMap(): SampleMap {
  const locale = useLocale();
  const [held, setFiles] = useState<Files>({ locale, state: 'loading' });
  const files: Files = held.locale === locale ? held : { locale, state: 'loading' };

  useEffect(() => {
    let live = true;
    Promise.all([loadWithRetry(() => loadSampleGraph(locale)), loadWithRetry(() => loadSampleLayoutFile(locale))]).then(
      ([graph, positions]) => live && setFiles({ locale, state: 'ready', graph: sampleMapGraph(graph), positions }),
      () => live && setFiles({ locale, state: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [locale]);

  const positions = files.state === 'ready' ? files.positions : null;
  const layout = useMemo(
    () => (positions ? createSampleFlatLayoutSource(positions, locale, () => setFiles({ locale, state: 'refused' })) : null),
    [positions, locale],
  );
  // A browser answers a failed `import()` with the same failure while the document lives, so the
  // third try is a new document.
  const retry = useCallback(reloadThisDocument, []);

  if (files.state === 'ready' && layout) return { status: 'ready', graph: files.graph, layout };
  return files.state === 'loading' ? { status: 'loading' } : { status: 'failed', retry };
}
