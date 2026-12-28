import { useMemo } from 'react';

import type { RailDestinationId } from '@/shared/config/destinations';

import { useIsHandOffered } from './is-hand-offered';

/** The destinations a folder has, without Atlas Hand where this Atlas has no hand. */
export function useDestinationsHere(ofFolder: ReadonlySet<RailDestinationId>): ReadonlySet<RailDestinationId> {
  const isHandOffered = useIsHandOffered();
  return useMemo(() => (isHandOffered ? ofFolder : new Set([...ofFolder].filter((id) => id !== 'atlasHand'))), [isHandOffered, ofFolder]);
}
