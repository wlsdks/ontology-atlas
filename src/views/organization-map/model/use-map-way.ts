import { useCallback, useRef, useState } from 'react';

import { nativeOrganizationMapWays, type OrganizationWays } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { ofOpenFolder } from './of-open-folder';
import { todayStamp } from './use-organization-map-read';

/** An answered way, held for the folder it was asked in. */
export interface WayAnswer {
  rootPath: string | null;
  from: string;
  to: string;
  answer: OrganizationWays;
}

interface WayPick {
  rootPath: string | null;
  from: string;
}

/**
 * "Find the way to…" on the organization map: the pick of the other end, which starts from a
 * document, and the answer, each held for the folder they began in. Asking ends the pick; a
 * newer question, or ending the answer, drops an answer still on its way.
 * `apartFromChart`: the sheet shows the organization chart, so it asks for another way first.
 */
export function useMapWay(rootPath: string | null, apartFromChart: boolean, onFailed: () => void) {
  const [heldPick, setPick] = useState<WayPick | null>(null);
  const [heldAnswer, setAnswer] = useState<WayAnswer | null>(null);
  const asked = useRef(0);
  const pick = ofOpenFolder(heldPick, rootPath);
  const answer = ofOpenFolder(heldAnswer, rootPath);

  const startPicking = useCallback((from: string) => {
    asked.current += 1;
    setAnswer(null);
    setPick({ rootPath, from });
  }, [rootPath]);
  const leavePicking = useCallback(() => setPick(null), []);
  const ask = useCallback((from: string, to: string) => {
    setPick(null);
    if (from === to || rootPath === null) return;
    const question = ++asked.current;
    nativeOrganizationMapWays(rootPath, todayStamp(), from, to, apartFromChart).then(
      (ways) => {
        if (question !== asked.current || !ways) return;
        setAnswer({ rootPath, from, to, answer: ways });
      },
      () => {
        if (question === asked.current) onFailed();
      },
    );
  }, [apartFromChart, onFailed, rootPath]);
  const end = useCallback(() => {
    asked.current += 1;
    setAnswer(null);
  }, []);

  return { pickingFrom: pick?.from ?? null, startPicking, leavePicking, ask, answer, end };
}
