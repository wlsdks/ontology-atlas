import { countVaultContents, type VaultContents } from '../vault-shape';
import { summarizeVaultMap, type MapSummaryDoc, type VaultMapSummary } from './map-summary';

export type FolderContents = VaultContents & { mapSummary: VaultMapSummary };

/**
 * The recent-folder row's facts and the door's map picture, from one read's documents: the open
 * folder's full read and the door's idle read of a listed folder write the same record from it.
 */
export function readFolderContents(docs: ReadonlyArray<MapSummaryDoc>): FolderContents {
  return { ...countVaultContents(docs), mapSummary: summarizeVaultMap(docs) };
}
