import { useEffect, useEffectEvent, useRef } from 'react';

interface Opened {
  /** Names the file in its folder's list. */
  key: string;
  title: string;
}

/**
 * Hears once that the file a person had open left the folder while this screen stood, or, for one
 * that waited for their return, while they were away. `isListed` is null until the folder is read.
 */
export function useOpenedGone({ folder, opened, isListed, onGone }: {
  folder: string | null;
  opened: Opened | null;
  isListed: ((key: string) => boolean) | null;
  onGone: (gone: Opened) => void;
}): void {
  const seen = useRef<(Opened & { folder: string | null }) | null>(null);
  const tell = useEffectEvent(onGone);
  const key = opened?.key ?? null;
  const title = opened?.title ?? '';
  useEffect(() => {
    if (isListed === null) return;
    const before = seen.current?.folder === folder ? seen.current : null;
    const now = key === null ? null : { key, title: before?.key === key && !isListed(key) ? before.title : title };
    const gone = before && !isListed(before.key) ? before : now && !isListed(now.key) ? now : null;
    seen.current = now && isListed(now.key) ? { ...now, folder } : null;
    if (gone) tell(gone);
  }, [folder, isListed, key, title]);
}
