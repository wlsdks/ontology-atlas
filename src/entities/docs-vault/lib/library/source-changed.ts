import type { LibrarySourceRow } from '../../model/library-rows';

/** Whether a page recorded another version of the source. A `stale` source may only have pages that recorded none. */
export function isKnownChanged({ writeUps = [] }: Pick<LibrarySourceRow, 'writeUps'>): boolean {
  return writeUps.some(({ freshness, unhashed }) => freshness === 'behind' && !unhashed);
}
