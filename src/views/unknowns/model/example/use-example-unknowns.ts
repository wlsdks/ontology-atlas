import { useEffect, useRef, useState } from 'react';

import { recordedUnknownsInTexts, type RecordedUnknowns } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/**
 * The bundled example's unknowns, asked of its in-memory files: the example has no folder for Rust to
 * walk. `null` while reading, or when the example is not open. While `live` is false new files wait;
 * turning live again reads only files not read yet.
 */
export function useExampleUnknowns(fileHandles: ReadonlyMap<string, FileSystemFileHandle> | null, live = true): RecordedUnknowns | null {
  const [read, setRead] = useState<{ files: ReadonlyMap<string, FileSystemFileHandle>; answer: RecordedUnknowns } | null>(null);
  const readFilesRef = useRef<ReadonlyMap<string, FileSystemFileHandle> | null>(null);
  useEffect(() => {
    if (!fileHandles || !live || readFilesRef.current === fileHandles) return;
    let current = true;
    void Promise.all([...fileHandles].map(async ([slug, handle]) => [slug, await (await handle.getFile()).text()] as const))
      .then(recordedUnknownsInTexts)
      .then((answer) => {
        if (!current || !answer) return;
        readFilesRef.current = fileHandles;
        setRead({ files: fileHandles, answer });
      });
    return () => {
      current = false;
    };
  }, [fileHandles, live]);
  return read && read.files === fileHandles ? read.answer : null;
}
