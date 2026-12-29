import type { TicketFile } from '@/shared/contract/tickets';

/** A place where files changed; `files` holds at least one. */
export interface PlaceChanged {
  key: string;
  name: string;
  /** The name is a path, whose end tells it from its neighbours. */
  isPath?: boolean;
  files: readonly TicketFile[];
}

export interface Size {
  files: number;
  added: number;
  removed: number;
}

/** O(files). */
export function sizeOf(files: readonly TicketFile[]): Size {
  let added = 0;
  let removed = 0;
  for (const { lines } of files) {
    added += lines?.added ?? 0;
    removed += lines?.removed ?? 0;
  }
  return { files: files.length, added, removed };
}

/** When a file last changed on the disk, for sorting: one without a moment comes last. */
export const changedMs = ({ changedAt }: TicketFile): number => (changedAt ? Date.parse(changedAt) : -Infinity);

/** The file that changed last on the disk; `null` where no file tells when. */
export function lastChanged(files: readonly TicketFile[]): TicketFile | null {
  let last: TicketFile | null = null;
  for (const file of files) if (file.changedAt && (!last || changedMs(file) > changedMs(last))) last = file;
  return last;
}

/** Those with the most changed lines first. */
export function largestFirst<Place extends PlaceChanged>(places: readonly Place[]): Place[] {
  const linesOf = new Map(places.map((place) => {
    const { added, removed } = sizeOf(place.files);
    return [place.key, added + removed];
  }));
  return places.toSorted((one, other) => linesOf.get(other.key)! - linesOf.get(one.key)!);
}

export const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));
