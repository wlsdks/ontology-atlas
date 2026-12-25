import { useMemo } from 'react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { useMapReadingContext } from '@/shared/lib/navigation/map-reading-context';
import { isMapCanvasRoute } from '@/shared/lib/navigation/nav-destination';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';

import { useLocalVault } from '../vault-provider/LocalVaultProvider';

/**
 * Where a door named Map leads: from another screen, to the map as the person left it in this folder,
 * with its lens, path, area and choice; from the map itself, to the whole map.
 */
export function useMapAddress(): AppAddress {
  const { handle } = useLocalVault('handle');
  const { place } = useMapReadingContext(handle);
  const { pathname } = useCommittedAddress();
  const isWhole = isMapCanvasRoute(pathname) || Object.keys(place).length === 0;
  return useMemo(() => (isWhole ? DESTINATION_ADDRESS.map : { ...DESTINATION_ADDRESS.map, search: place }), [isWhole, place]);
}
