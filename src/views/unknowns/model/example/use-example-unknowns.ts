import { useEffect, useState } from 'react';

import { recordedUnknownsInTexts, type RecordedUnknowns } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/**
 * The bundled example's unknowns, asked of its in-memory files: the example has no folder for Rust to
 * walk. `null` while reading, or when the example is not open.
 */
export function useExampleUnknowns(fileHandles: ReadonlyMap<string, FileSystemFileHandle> | null): RecordedUnknowns | null {
  const [read, setRead] = useState<{ files: ReadonlyMap<string, FileSystemFileHandle>; answer: RecordedUnknowns } | null>(null);
  useEffect(() => {
    if (!fileHandles) return;
    let current = true;
    void Promise.all([...fileHandles].map(async ([slug, handle]) => [slug, await (await handle.getFile()).text()] as const))
      .then(recordedUnknownsInTexts)
      .then((answer) => {
        if (current && answer) setRead({ files: fileHandles, answer });
      });
    return () => {
      current = false;
    };
  }, [fileHandles]);
  return read && read.files === fileHandles ? read.answer : null;
}
