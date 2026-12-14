import { readSourceUnits, type SourceUnits } from '@/shared/lib/library/source-text-client';

/** Sources read at once, over every search on the page. */
export const SOURCE_READS_AT_ONCE = 4;

let reading = 0;
const waiting: Array<() => void> = [];

function takeSlot(): Promise<void> {
  if (reading < SOURCE_READS_AT_ONCE) {
    reading += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(resolve));
}

function giveSlot(): void {
  const next = waiting.shift();
  if (next) next();
  else reading -= 1;
}

/**
 * Reads each source's units and hands them to `onRead` as they land, in no set order; `null` is a
 * file that could not be read. Once `wanted` answers false no further file is asked for and no
 * reply still in flight is handed on.
 */
export async function readSourcesUnits<T extends { path: string }>({ rootPath, sources, wanted, onRead }: {
  /** The opened folder, which every source's path is inside; without one no file can be read. */
  rootPath: string | null;
  sources: readonly T[];
  wanted: () => boolean;
  onRead: (source: T, read: SourceUnits | null) => void;
}): Promise<void> {
  if (rootPath === null) {
    for (const source of sources) onRead(source, null);
    return;
  }
  let next = 0;
  const reader = async () => {
    while (next < sources.length) {
      await takeSlot();
      const source = sources[next];
      if (!source || !wanted()) {
        giveSlot();
        return;
      }
      next += 1;
      const read = await readSourceUnits(rootPath, source.path).catch(() => null);
      giveSlot();
      if (!wanted()) return;
      onRead(source, read);
    }
  };
  await Promise.all(Array.from({ length: Math.min(SOURCE_READS_AT_ONCE, sources.length) }, reader));
}
