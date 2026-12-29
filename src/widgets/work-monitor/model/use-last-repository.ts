import { useEffect, useState } from 'react';

import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';

/** The repository of the work started last, asked for once and only while `isNeeded`. `undefined` until that is known, `null` where no work was started. */
export function useLastRepository(isNeeded: boolean): string | null | undefined {
  const [repository, setRepository] = useState<string | null>();
  useEffect(() => {
    if (!isNeeded) return;
    let isCurrent = true;
    const tell = (last: string | null) => { if (isCurrent) setRepository(last); };
    startedWorkLink.list().then((works) => {
      const last = works.is === 'done' ? works.value.reduce<(typeof works.value)[number] | null>((latest, work) => (latest === null || work.startedAt > latest.startedAt ? work : latest), null) : null;
      tell(last?.repository ?? null);
    }, () => tell(null));
    return () => { isCurrent = false; };
  }, [isNeeded]);
  return isNeeded ? repository : null;
}
