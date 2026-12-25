import { useCallback, useState } from 'react';

import type { OrganizationOverview, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { arrangeBands, withNewBands, type HeldBands } from './held-bands';
import { documentsBySlug } from './organization-lists';

/** The bands of one folder as the person found them. */
interface FoundBands {
  rootPath: string;
  bands: HeldBands;
}

/**
 * The order of the bands, taken once when the folder's overview arrives and held after that.
 * `arrangeAgain` takes it anew, after a reading; `arrived` says a band it brought has come in.
 */
export function useHeldBands(rootPath: string | null, overview: OrganizationOverview | null, documents: ReadonlyMap<string, OverviewDocument>) {
  const [found, setFound] = useState<FoundBands | null>(null);
  const here = found && found.rootPath === rootPath ? found.bands : null;
  let bands = here;
  if (overview && rootPath) {
    bands = here ? withNewBands(here, overview, documents) : arrangeBands(overview, documents);
    if (bands !== here) setFound({ rootPath, bands });
  }
  const arrangeAgain = useCallback((after: OrganizationOverview, at: string) => {
    setFound((current) => ({ rootPath: at, bands: arrangeBands(after, documentsBySlug(after), current?.rootPath === at ? current.bands : null) }));
  }, []);
  const arrived = useCallback((slug: string) => {
    setFound((current) => (current?.bands.fresh.has(slug)
      ? { ...current, bands: { ...current.bands, fresh: new Set([...current.bands.fresh].filter((other) => other !== slug)) } }
      : current));
  }, []);
  return { bands, arrangeAgain, arrived };
}
