import { useCallback, useEffect, useRef, useState } from 'react';

import {
  nativeOrganizationChart,
  type OrganizationChart,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { todayStamp } from './use-organization-overview';

/** Outside the installed app nothing is read: the folder answers as holding nothing. */
const NOTHING_DRAWN: OrganizationChart = { units: [], seats: [], goals: [], heldByNoOne: [] };

/**
 * The org chart of the folder at `rootPath`, read while `shown` each time `overview` is a new read
 * of the folder: the overview's own rules decide when the folder is read again (once per burst of
 * changes, never during a turn, once when it ends), and the chart follows them. One read is in
 * flight at a time; a newer overview meanwhile is read once after it. A re-read keeps the last chart
 * on screen; a read that fails is `failed`, which `readNow` reads again.
 */
export function useOrganizationChart(rootPath: string | null, overview: unknown, shown: boolean) {
  const [read, setRead] = useState<{ rootPath: string; chart: OrganizationChart | null } | null>(null);
  const wantedRef = useRef<{ rootPath: string; overview: unknown } | null>(null);
  const askedRef = useRef<{ rootPath: string; overview: unknown } | null>(null);
  const runningRef = useRef(false);

  const start = useCallback(() => {
    const readChart = () => {
      const wanted = wantedRef.current;
      if (!wanted || runningRef.current) return;
      runningRef.current = true;
      askedRef.current = wanted;
      void nativeOrganizationChart(wanted.rootPath, todayStamp())
        .then((chart) => chart ?? NOTHING_DRAWN, () => null)
        .then((chart) => {
          runningRef.current = false;
          setRead((last) => (chart === null && last?.rootPath === wanted.rootPath && last.chart ? last : { rootPath: wanted.rootPath, chart }));
          const now = wantedRef.current;
          if (now && (now.rootPath !== wanted.rootPath || now.overview !== wanted.overview)) readChart();
        });
    };
    readChart();
  }, []);

  useEffect(() => {
    if (!rootPath || !shown || overview === null) return;
    wantedRef.current = { rootPath, overview };
    const asked = askedRef.current;
    if (asked && asked.rootPath === rootPath && asked.overview === overview) return;
    start();
  }, [overview, rootPath, shown, start]);

  const readNow = useCallback(() => {
    askedRef.current = null;
    start();
  }, [start]);

  const shownRead = read && read.rootPath === rootPath ? read : null;
  return { chart: shownRead?.chart ?? null, failed: shownRead !== null && shownRead.chart === null, readNow };
}
