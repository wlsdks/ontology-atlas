import { useCallback, useEffect, useRef, useState } from 'react';

import { daysBefore, todayStamp } from '@/shared/lib/organization/today-stamp';
import { nativeOrganizationToday, type OrganizationToday } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { afterRest, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** A burst of folder changes (an agent writing several files) is read once, this long after its last change. */
const SETTLE_MS = 300;

/** "New" is what arrived in this many days before today; the page says the window in words. */
export const NEW_WINDOW_DAYS = 7;

/** One folder's last answer for one seat, and the reason the read after it failed, if it did. */
interface TodayReadState {
  key: string;
  value: OrganizationToday | null;
  failure: string | null;
}

export interface TodayRead {
  /** The last answer read for this folder and seat; kept while a re-read runs and after one fails. */
  value: OrganizationToday | null;
  /** Nothing has been read for this folder yet, and nothing failed. */
  reading: boolean;
  /** The read failed with nothing read before it. */
  failed: boolean;
  retry: () => void;
  /** Reads now, as after the app's own write; ends once the answer is held. */
  reread: () => Promise<void>;
}

/**
 * Today's answer for the organization folder at `rootPath`, for the person sitting in `seat`: read
 * when the folder opens or the seat changes, and once per burst of changes to `folderStamp`,
 * `SETTLE_MS` after the last. Today and the start of the seven-day window are taken at each read.
 * The newest read wins; a failed re-read keeps what was read. Outside the installed app nothing is
 * read.
 */
export function useTodayRead(rootPath: string | null, folderStamp: unknown, seat: string | null): TodayRead {
  const [read, setRead] = useState<TodayReadState | null>(null);
  const serialRef = useRef(0);
  const readKeyRef = useRef<string | null>(null);
  const stampRef = useRef<unknown>(undefined);
  const timerRef = useRef<CancelDelay | null>(null);
  const key = rootPath === null ? null : `${rootPath}\u0000${seat ?? ''}`;

  const readNow = useCallback((path: string, wanted: string, sitting: string | null) => {
    const serial = ++serialRef.current;
    const today = todayStamp();
    return nativeOrganizationToday(path, today, daysBefore(today, NEW_WINDOW_DAYS), sitting).then(
      (answer) => {
        if (serial !== serialRef.current) return;
        setRead({ key: wanted, value: answer, failure: answer ? null : 'outside the app' });
      },
      (error: unknown) => {
        if (serial !== serialRef.current) return;
        const failure = error instanceof Error ? error.message : String(error);
        setRead((last) => ({ key: wanted, value: last?.key === wanted ? last.value : null, failure }));
      },
    );
  }, []);

  useEffect(() => {
    const clear = () => {
      timerRef.current?.();
      timerRef.current = null;
    };
    if (!rootPath || !key) {
      readKeyRef.current = null;
      clear();
      return clear;
    }
    if (readKeyRef.current !== key) {
      readKeyRef.current = key;
      stampRef.current = folderStamp;
      clear();
      void readNow(rootPath, key, seat);
      return undefined;
    }
    if (stampRef.current === folderStamp) return undefined;
    stampRef.current = folderStamp;
    clear();
    timerRef.current = afterRest(() => {
      timerRef.current = null;
      void readNow(rootPath, key, seat);
    }, SETTLE_MS);
    return undefined;
  }, [rootPath, key, seat, folderStamp, readNow]);

  useEffect(() => () => {
    timerRef.current?.();
  }, []);

  const reread = useCallback(async () => {
    // An Undo pressed after another folder opened would read the folder it was offered in.
    if (rootPath && key && readKeyRef.current === key) await readNow(rootPath, key, seat);
  }, [readNow, rootPath, key, seat]);
  const shown = read && read.key === key ? read : null;
  return {
    value: shown?.value ?? null,
    reading: key !== null && shown === null,
    failed: shown !== null && shown.value === null && shown.failure !== null,
    retry: () => void reread(),
    reread,
  };
}
