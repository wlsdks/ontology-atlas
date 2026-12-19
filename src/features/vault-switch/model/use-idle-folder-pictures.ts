import { useEffect, useState, type RefObject } from 'react';
import { useLocalVaultActions } from '@/entities/vault-session';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { recordListedLocalFsHandleContents, type LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { afterDelay } from '@/shared/lib/scheduling/sleep';

/** The door's own arrival plays first; reads start once it has rested this long. */
export const IDLE_PICTURES_START_MS = 1200;

/** Keys that move between rows or leave the list: pointing, not acting. */
const POINTING_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab', 'Shift', 'Meta', 'Control', 'Alt']);

/**
 * While the door's list waits untouched, the listed folders that lack a map picture are read in
 * the background, one at a time, so each row's stage shows its own map. Pointing at rows and
 * arrow keys keep it going; any other key, a press outside the list, or the list going busy
 * (a folder opening) stops it for as long as the list stays on screen, and unmounting stops it too.
 */
export function useIdleFolderPictures({
  listRef,
  ready,
  busy,
  readablePaths,
  activePath,
}: {
  listRef: RefObject<HTMLElement | null>;
  /** The rows have answered whether their folders are present. */
  ready: boolean;
  busy: boolean;
  /** Paths whose rows answered present and granted; no other folder is read. */
  readablePaths: ReadonlySet<string>;
  /** The path of the folder the stage shows, read first. */
  activePath: string | null;
}): void {
  const { readListedPictures } = useLocalVaultActions();
  const [acted, setActed] = useState(false);
  const readableRef = useLatestRef(readablePaths);
  const activeRef = useLatestRef(activePath);

  // A folder opening is the person acting: once busy, reads stay stopped while the list is shown.
  if (busy && !acted) setActed(true);

  useEffect(() => {
    if (!ready || busy || acted) return undefined;
    const controller = new AbortController();
    const act = () => {
      controller.abort();
      setActed(true);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !listRef.current?.contains(event.target)) act();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!POINTING_KEYS.has(event.key)) act();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    const start = afterDelay(() => {
      // An idle read never surfaces a failure: a folder it cannot read keeps its placeholder.
      Promise.resolve()
        .then(() =>
          readListedPictures({
            signal: controller.signal,
            readable: (record: LocalFsHandleRecord) =>
              typeof record.desktopRootPath === 'string' && readableRef.current.has(record.desktopRootPath),
            first: () => activeRef.current,
            record: recordListedLocalFsHandleContents,
          }),
        )
        .catch(() => undefined);
    }, IDLE_PICTURES_START_MS);
    return () => {
      start();
      controller.abort();
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [ready, busy, acted, listRef, readListedPictures, readableRef, activeRef]);
}
