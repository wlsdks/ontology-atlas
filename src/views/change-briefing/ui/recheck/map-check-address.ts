import type { MapCheckRecheck } from '@/features/library-rounds';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';

/** Where the nightly check is scheduled, or its row in Automations once one is. */
export function mapCheckAddress(found: Pick<MapCheckRecheck, 'state'>, scheduleId: string | null): AppAddress {
  if (scheduleId) return withSearch(DESTINATION_ADDRESS.automations, { kind: 'ontology', round: scheduleId });
  return withSearch(DESTINATION_ADDRESS.automations, found.state === 'none' ? { kind: 'ontology', start: 'map-check' } : { kind: 'ontology' });
}
