import { useCallback, useEffect, useRef, useState } from 'react';

import {
  nativeOrganizationDeliverables,
  type Deliverable,
  type DeliverableListed,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { todayStamp } from '../use-organization-overview';

/** One read of the folder's deliverables: the list, and each one judged line by line from the same read. */
export interface DeliverablesRead {
  rootPath: string;
  items: DeliverableListed[];
  /** By path. */
  documents: ReadonlyMap<string, Deliverable>;
}

/**
 * The deliverables of the folder at `rootPath`, read each time `overview` is a new read of the
 * folder (a file written changes it) and on `readNow`: one command, one read of the folder, the
 * list and every document judged whole, so the list can draw a mark for every line in its order
 * and a row never disagrees with its document. The last read stays on screen while the next runs;
 * a read that fails with none to keep is `failed`, with its reason. Outside the app nothing is read.
 */
export function useDeliverables(rootPath: string | null, overview: unknown) {
  const [read, setRead] = useState<DeliverablesRead | null>(null);
  const [failedFor, setFailedFor] = useState<{ rootPath: string; reason: string } | null>(null);
  const serialRef = useRef(0);
  const shownSerialRef = useRef(0);

  const readFolder = useCallback((root: string): Promise<DeliverablesRead | null> => {
    const serial = (serialRef.current += 1);
    const today = todayStamp();
    return nativeOrganizationDeliverables(root, today)
      .then((answer) => ({
        rootPath: root,
        items: answer?.items ?? [],
        documents: new Map<string, Deliverable>((answer?.documents ?? []).map((document) => [document.path, document])),
      }))
      .then(
        (next) => {
          // Whoever asked acts on this answer, so it is shown too, though a later read still runs.
          if (serial > shownSerialRef.current) {
            shownSerialRef.current = serial;
            setRead(next);
            setFailedFor(null);
          }
          return next;
        },
        (error: unknown) => {
          if (serial === serialRef.current) setFailedFor({ rootPath: root, reason: error instanceof Error ? error.message : String(error) });
          return null;
        },
      );
  }, []);

  useEffect(() => {
    if (!rootPath || overview === null) return;
    void readFolder(rootPath);
  }, [overview, readFolder, rootPath]);

  const readNow = useCallback(() => (rootPath ? readFolder(rootPath) : Promise.resolve(null)), [readFolder, rootPath]);
  const shown = read && read.rootPath === rootPath ? read : null;
  const failed = shown === null && failedFor !== null && failedFor.rootPath === rootPath;
  return { read: shown, failed, failedReason: failed ? failedFor.reason : null, readNow };
}
