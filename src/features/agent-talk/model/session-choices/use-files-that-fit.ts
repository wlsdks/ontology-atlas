import { useEffect, useState } from 'react';

import { pageTalkWire } from '../talk/page-talk-wire';

interface FilesThatFit {
  /** The best first. While others are looked for, and once none fits, those that stood last. */
  names: readonly string[];
  /** `goes`: nothing is typed, or nothing fits. `looks`: the names are those of what was typed before. */
  stands: 'goes' | 'looks' | 'fits';
}

const NOTHING_TOLD = { of: '', typed: null as string | null, names: [] as readonly string[], fits: false };

/** The names that Rust finds for what is typed behind an `@`; `null` while nothing is. */
export function useFilesThatFit(folder: string | null, fix: string | null, typed: string | null): FilesThatFit {
  const [told, setTold] = useState(NOTHING_TOLD);
  const of = JSON.stringify([folder, fix]);
  // Begun again, a list shows nothing of the one before.
  if (told.fits && (typed === null || told.of !== of)) setTold({ ...told, typed: null, fits: false });
  useEffect(() => {
    if (typed === null || folder === null) return;
    let isLeft = false;
    void pageTalkWire.files({ folder, fix }, typed).then((names) => {
      if (!isLeft) setTold((last) => ({ of, typed, names: names.length > 0 ? names : last.names, fits: names.length > 0 }));
    });
    return () => { isLeft = true; };
  }, [folder, fix, of, typed]);
  return { names: told.names, stands: !told.fits ? 'goes' : told.typed === typed ? 'fits' : 'looks' };
}
