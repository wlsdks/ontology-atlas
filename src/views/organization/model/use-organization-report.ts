import { useCallback, useEffect, useRef, useState } from 'react';

import {
  nativeOrganizationReport,
  type OrganizationReport,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { todayStamp } from './use-organization-overview';

/** Outside the installed app nothing is read: the folder answers as holding nothing to report. */
const NOTHING_FOUND: OrganizationReport = {
  basis: { sources: 0, claims: 0, from: null, to: null },
  measures: [],
  paperAndPractice: [],
  moreThanOneAnswer: [],
  heldByNoOne: [],
  goalsPull: [],
  notKnown: [],
  pastDue: [],
  leftOut: { spoken: 0, secondhand: 0, openQuestions: 0, readings: 0, measuresWithoutValue: 0 },
};

/**
 * The report of the folder at `rootPath`, read while `shown` each time `overview` is a new read of
 * the folder. Once read, it is not read again while `turnRunning`, however the overview changes,
 * and is read once after the turn with the overview as it is then. One read is in flight at a time;
 * a newer overview meanwhile is read once after it. A re-read keeps the last report on screen; a
 * read that fails with none to keep is `failed`, which `readNow` reads again.
 */
export function useOrganizationReport(rootPath: string | null, overview: unknown, shown: boolean, turnRunning: boolean) {
  const [read, setRead] = useState<{ rootPath: string; report: OrganizationReport | null } | null>(null);
  const wantedRef = useRef<{ rootPath: string; overview: unknown } | null>(null);
  const askedRef = useRef<{ rootPath: string; overview: unknown } | null>(null);
  const runningRef = useRef(false);
  const turnRef = useRef(turnRunning);
  useEffect(() => {
    turnRef.current = turnRunning;
  }, [turnRunning]);

  const start = useCallback(() => {
    const readReport = () => {
      const wanted = wantedRef.current;
      if (!wanted || runningRef.current) return;
      runningRef.current = true;
      askedRef.current = wanted;
      void nativeOrganizationReport(wanted.rootPath, todayStamp())
        .then((report) => report ?? NOTHING_FOUND, () => null)
        .then((report) => {
          runningRef.current = false;
          setRead((last) => (report === null && last?.rootPath === wanted.rootPath && last.report ? last : { rootPath: wanted.rootPath, report }));
          const now = wantedRef.current;
          if (!now || turnRef.current) return;
          if (now.rootPath !== wanted.rootPath || now.overview !== wanted.overview) readReport();
        });
    };
    readReport();
  }, []);

  useEffect(() => {
    if (!rootPath || !shown || overview === null) return;
    wantedRef.current = { rootPath, overview };
    const asked = askedRef.current;
    if (asked?.rootPath === rootPath && (turnRunning || asked.overview === overview)) return;
    start();
  }, [overview, rootPath, shown, start, turnRunning]);

  const readNow = useCallback(() => {
    askedRef.current = null;
    start();
  }, [start]);

  const shownRead = read && read.rootPath === rootPath ? read : null;
  return { report: shownRead?.report ?? null, failed: shownRead !== null && shownRead.report === null, readNow };
}
