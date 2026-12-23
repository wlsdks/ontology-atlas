import { OPENED_FROM_NEEDS_YOU, OPENED_FROM_REVIEW, parseOpenedFromProject } from '@/entities/docs-vault';
import { parseTopologyReturnMarker, topologyReturnAddress } from '@/entities/knowledge-graph';
import { projectDetailAddress } from '@/entities/project';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { AppAddress } from '@/shared/lib/navigation/app-address';

export interface DocumentReturn {
  to: 'review' | 'needsYou' | 'domains' | 'map';
  address: AppAddress;
}

/**
 * Where a document's way back leads: the screen its `via` names, else the map with the concept it
 * was opened from, or the one still selected there, selected. An organization folder has a map of its
 * own, which remembers what was selected.
 */
export function documentReturn(via: string | null | undefined, selectedOnMap: string | null, organizationFolder: boolean): DocumentReturn {
  if (via === OPENED_FROM_REVIEW) return { to: 'review', address: DESTINATION_ADDRESS.changes };
  if (via === OPENED_FROM_NEEDS_YOU) return { to: 'needsYou', address: DESTINATION_ADDRESS.forYou };
  const project = parseOpenedFromProject(via);
  if (project) return { to: 'domains', address: projectDetailAddress(project) };
  if (organizationFolder) return { to: 'map', address: DESTINATION_ADDRESS.organizationMap };
  const concept = parseTopologyReturnMarker(via) ?? selectedOnMap;
  return { to: 'map', address: concept ? topologyReturnAddress(concept) : DESTINATION_ADDRESS.map };
}
