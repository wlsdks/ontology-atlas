import { useEffect, useState } from 'react';

import type { RecordedUnknowns } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { exampleRecordedUnknowns } from './example-recorded-unknowns';

/**
 * The bundled example's unknowns, read from its in-memory files: the example has no folder for the
 * native reader to walk. `null` while reading, or when the example is not open.
 */
export function useExampleUnknowns(fileHandles: ReadonlyMap<string, FileSystemFileHandle> | null): RecordedUnknowns | null {
  const [read, setRead] = useState<{ files: ReadonlyMap<string, FileSystemFileHandle>; answer: RecordedUnknowns } | null>(null);
  useEffect(() => {
    if (!fileHandles) return;
    let current = true;
    void Promise.all(
      [...fileHandles].map(async ([slug, handle]) => [slug, await (await handle.getFile()).text()] as const),
    ).then((texts) => {
      if (current) setRead({ files: fileHandles, answer: exampleRecordedUnknowns(new Map(texts)) });
    });
    return () => {
      current = false;
    };
  }, [fileHandles]);
  return read && read.files === fileHandles ? read.answer : null;
}
