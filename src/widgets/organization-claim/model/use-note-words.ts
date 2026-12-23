import { useEffect, useRef, useState } from 'react';

import { handNoteDay } from '@/shared/lib/agent-request/organization-request';
import { readSourceUnits } from '@/shared/lib/library/source-text-client';

const NO_WORDS: ReadonlyMap<string, string> = new Map();

/**
 * The first words of each hand-typed note among `shown`, by its path, read as a pressed source is:
 * inside the folder already granted, and only for the notes drawn. A note that cannot be read is
 * left out, and its row keeps its day.
 */
export function useNoteWords(rootPath: string | null, shown: readonly string[]): ReadonlyMap<string, string> {
  const [read, setRead] = useState<{ rootPath: string | null; words: ReadonlyMap<string, string> }>({ rootPath: null, words: NO_WORDS });
  const askedRef = useRef<{ rootPath: string | null; paths: Set<string> }>({ rootPath: null, paths: new Set() });
  const rootRef = useRef(rootPath);
  useEffect(() => {
    rootRef.current = rootPath;
    if (!rootPath) return;
    if (askedRef.current.rootPath !== rootPath) askedRef.current = { rootPath, paths: new Set() };
    const asked = askedRef.current.paths;
    // A number freed by Undo is taken by the next note, so a path that left is read again.
    for (const path of asked) if (!shown.includes(path)) asked.delete(path);
    for (const path of shown) {
      if (asked.has(path) || handNoteDay(path) === null) continue;
      asked.add(path);
      readSourceUnits(rootPath, path).then(({ units }) => {
        const first = units.find((unit) => unit.text.trim() !== '')?.text.trim();
        if (rootRef.current !== rootPath) return;
        setRead((last) => {
          const words = new Map(last.rootPath === rootPath ? last.words : NO_WORDS);
          if (first) words.set(path, first);
          else words.delete(path);
          return { rootPath, words };
        });
      }, () => undefined);
    }
  }, [rootPath, shown]);
  return read.rootPath === rootPath ? read.words : NO_WORDS;
}
