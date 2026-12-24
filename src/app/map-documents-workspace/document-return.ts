import { OPENED_FROM_NEEDS_YOU, OPENED_FROM_REVIEW, parseOpenedFromProject } from '@/entities/docs-vault';
import { parseTopologyReturnMarker, topologyReturnAddress } from '@/entities/knowledge-graph';
import { projectDetailAddress } from '@/entities/project';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { addressSearch, type AppAddress } from '@/shared/lib/navigation/app-address';

export interface DocumentReturn {
  to: 'review' | 'needsYou' | 'domains' | 'map';
  address: AppAddress;
}

/**
 * Where a document's way back leads: the screen its `via` names, else the map as it was left
 * (`mapAddress`), or with the concept the document was opened from when the map has another selected.
 * An organization folder has a map of its own, which remembers what was selected.
 */
export function documentReturn(via: string | null | undefined, mapAddress: AppAddress, organizationFolder: boolean): DocumentReturn {
  if (via === OPENED_FROM_REVIEW) return { to: 'review', address: DESTINATION_ADDRESS.changes };
  if (via === OPENED_FROM_NEEDS_YOU) return { to: 'needsYou', address: DESTINATION_ADDRESS.forYou };
  const project = parseOpenedFromProject(via);
  if (project) return { to: 'domains', address: projectDetailAddress(project) };
  if (organizationFolder) return { to: 'map', address: DESTINATION_ADDRESS.organizationMap };
  const concept = parseTopologyReturnMarker(via);
  const onConcept = concept === null ? mapAddress : topologyReturnAddress(concept);
  return { to: 'map', address: addressSearch(onConcept).p === addressSearch(mapAddress).p ? mapAddress : onConcept };
}
