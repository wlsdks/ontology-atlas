import { useEffect, type RefObject } from 'react';

import type { MapPoint } from '../model/organization-map-input';

/**
 * `window.__organizationMap`, how automation reads this map from outside, beside the code map's
 * `window.__atlasMap`: a document's point in client pixels by slug, and whether the frame loop
 * sleeps. Only under the `e2e` query; it leaves with the map.
 */
export interface OrganizationMapTestability {
  pointOf(slug: string): MapPoint | null;
  isAsleep(): boolean;
}

export function useOrganizationMapTestability(source: RefObject<OrganizationMapTestability | null>): void {
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('e2e')) return;
    const target = window as unknown as { __organizationMap?: OrganizationMapTestability };
    const hook: OrganizationMapTestability = {
      pointOf: (slug) => source.current?.pointOf(slug) ?? null,
      isAsleep: () => source.current?.isAsleep() ?? true,
    };
    target.__organizationMap = hook;
    return () => {
      if (target.__organizationMap === hook) delete target.__organizationMap;
    };
  }, [source]);
}
